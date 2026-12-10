import { app } from 'electron'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  WHISPER_MODELS,
  getWhisperModel,
  type DownloadProgress,
  type InstalledWhisperModel,
  type TranscriptionDevice,
  type VulkanDeviceInfo,
  type WhisperRuntimeStatus
} from '../shared/types'
import { extractZip, findFile, moveDirectoryContents } from './archive'
import { downloadFile, fileExists, sha256File } from './download'
import { Errors, UserFacingError } from './errors'
import type { AppPaths } from './paths'
import { runProcess } from './process'

/**
 * Pinned whisper.cpp Windows builds. We pin known-good release assets and verify
 * their SHA-256. Replacing with a newer build requires updating these constants.
 */
export interface WhisperEngineBuild {
  id: string
  version: string
  label: string
  url: string
  sha256: string
  size: number
}

export const WHISPER_ENGINES: Record<TranscriptionDevice, WhisperEngineBuild> = {
  cpu: {
    id: 'b5907',
    version: '1.9.x',
    label: 'CPU',
    url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
    sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b',
    size: 9168428
  },
  gpu: {
    id: 'eviscerations-vulkan-v1.8.4',
    version: 'v1.8.4 (Vulkan)',
    label: 'GPU (Vulkan)',
    url: 'https://github.com/eviscerations/whisper-windows-mcp/releases/download/v1.4.0/whisper-vulkan-win-x64.zip',
    sha256: '8913366b0d97764767bacaf73b23e433563ab97dee6ce9550460a54215669ddb',
    size: 18134501
  }
}

const MODEL_BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'

export type InstallReporter = (event: {
  stage: 'engine' | 'model'
  message: string
  detail?: DownloadProgress
}) => void

export function getWhisperEngine(device: TranscriptionDevice): WhisperEngineBuild {
  return WHISPER_ENGINES[device] ?? WHISPER_ENGINES.cpu
}

export class WhisperEngine {
  constructor(private readonly paths: AppPaths) {}

  engineDir(device: TranscriptionDevice): string {
    return device === 'gpu' ? this.paths.whisperGpuDir : this.paths.whisperCpuDir
  }

  cliPath(device: TranscriptionDevice): string {
    const preferred = join(this.engineDir(device), 'whisper-cli.exe')
    if (device === 'cpu' && !existsSync(preferred)) {
      const legacy = join(this.paths.whisperDir, 'whisper-cli.exe')
      if (existsSync(legacy)) return legacy
    }
    return preferred
  }

  private bundledEngineDir(device: TranscriptionDevice): string | null {
    const rel = join('whisper', device)
    const candidates = app.isPackaged
      ? [join(process.resourcesPath, rel)]
      : [join(app.getAppPath(), 'buildResources', rel), join(process.cwd(), 'buildResources', rel)]
    for (const candidate of candidates) {
      if (existsSync(join(candidate, 'whisper-cli.exe'))) return candidate
    }
    return null
  }

  async listVulkanDevices(): Promise<VulkanDeviceInfo[]> {
    let cli = this.cliPath('gpu')
    let dir = this.engineDir('gpu')
    if (!existsSync(cli) || !existsSync(join(dir, 'ggml-vulkan.dll'))) {
      const bundled = this.bundledEngineDir('gpu')
      if (bundled && existsSync(join(bundled, 'whisper-cli.exe')) && existsSync(join(bundled, 'ggml-vulkan.dll'))) {
        cli = join(bundled, 'whisper-cli.exe')
        dir = bundled
      }
    }
    if (!existsSync(cli) || !existsSync(join(dir, 'ggml-vulkan.dll'))) return []
    const result = await runProcess(cli, ['-h'], { timeoutMs: 15_000 }).catch(() => null)
    if (!result) return []
    const output = `${result.stdout}\n${result.stderr}`
    const devices: VulkanDeviceInfo[] = []
    for (const line of output.split(/\r?\n/)) {
      const match = /ggml_vulkan:\s*(\d+)\s*=\s*(.+)$/.exec(line.trim())
      if (!match) continue
      const index = Number(match[1])
      const raw = match[2].trim()
      const name = raw.split('|')[0]?.trim() || raw
      devices.push({ index, name, label: name })
    }
    const unique = new Map<number, VulkanDeviceInfo>()
    for (const device of devices) unique.set(device.index, device)
    return [...unique.values()].sort((a, b) => a.index - b.index)
  }

  modelPath(modelId: string): string {
    return join(this.paths.modelsDir, getWhisperModel(modelId).fileName)
  }

  private engineMarkerPath(device: TranscriptionDevice): string {
    return join(this.engineDir(device), '.engine-build.json')
  }

  private async readEngineMarker(device: TranscriptionDevice): Promise<string | null> {
    try {
      const raw = JSON.parse(await readFile(this.engineMarkerPath(device), 'utf8')) as { id?: string }
      return typeof raw.id === 'string' ? raw.id : null
    } catch {
      return null
    }
  }

  private async isEngineInstalled(device: TranscriptionDevice): Promise<boolean> {
    const dir = this.engineDir(device)
    const cli = join(dir, 'whisper-cli.exe')
    const engine = getWhisperEngine(device)
    const marker = await this.readEngineMarker(device)
    if (!existsSync(cli)) {
      if (device === 'cpu') {
        const legacyCli = join(this.paths.whisperDir, 'whisper-cli.exe')
        if (!existsSync(legacyCli)) return false
        // Legacy CPU installs predate markers; accept once and let them keep working.
        return marker === null || marker === engine.id
      }
      return false
    }
    // GPU installs must match the expected Vulkan runtime (also replaces older incompatible GPU builds).
    if (device === 'gpu') return existsSync(join(dir, 'ggml-vulkan.dll')) && marker === engine.id
    // CPU installs from previous versions may not have a marker; accept them.
    return marker === null || marker === engine.id
  }

  async status(modelId: string, device: TranscriptionDevice = 'cpu'): Promise<WhisperRuntimeStatus> {
    const engine = getWhisperEngine(device)
    const engineOk = await this.isEngineInstalled(device)
    const model = getWhisperModel(modelId)
    let modelBytes = 0
    try {
      modelBytes = (await stat(this.modelPath(modelId))).size
    } catch {
      modelBytes = 0
    }
    const modelOk = modelBytes >= model.size * 0.98

    return {
      engine: engineOk ? 'present' : 'missing',
      engineVersion: engineOk ? engine.version : undefined,
      device,
      modelId,
      model: modelOk ? 'present' : 'missing',
      modelBytes: modelOk ? modelBytes : 0,
      modelSize: model.size
    }
  }

  /** Installs the whisper.cpp binary bundle for the selected device if needed. Uses a bundled engine when shipped. */
  async ensureEngine(report: InstallReporter, device: TranscriptionDevice = 'cpu', signal?: AbortSignal): Promise<void> {
    const engine = getWhisperEngine(device)
    const cliPath = this.cliPath(device)
    if (await this.isEngineInstalled(device)) return

    // Migrate legacy single-folder CPU install (pre-device support) to the CPU runtime dir.
    if (device === 'cpu') {
      const legacyCli = join(this.paths.whisperDir, 'whisper-cli.exe')
      if (legacyCli !== cliPath && existsSync(legacyCli)) {
        await rm(this.engineDir(device), { recursive: true, force: true }).catch(() => undefined)
        await mkdirSafe(this.engineDir(device))
        await moveLegacyCpuInstall(this.paths.whisperDir, this.engineDir(device))
        if (await this.isEngineInstalled(device)) return
      }
    }

    // If an incompatible GPU engine is present (e.g. previous non-Vulkan build), replace it.
    if (device === 'gpu' && existsSync(cliPath) && !(await this.isEngineInstalled(device))) {
      await rm(this.engineDir(device), { recursive: true, force: true }).catch(() => undefined)
    }

    // Prefer a bundled engine (shipped with the app) to avoid downloads.
    const bundled = this.bundledEngineDir(device)
    if (bundled) {
      report({ stage: 'engine', message: `Installing bundled ${engine.label} transcription engine...` })
      const targetDir = this.engineDir(device)
      await rm(targetDir, { recursive: true, force: true }).catch(() => undefined)
      await mkdirSafe(targetDir)
      await cp(bundled, targetDir, { recursive: true, force: true })
      await writeFile(
        this.engineMarkerPath(device),
        JSON.stringify({ id: engine.id, version: engine.version, url: engine.url, bundled: true }, null, 2),
        'utf8'
      )
      const result = await runProcess(cliPath, ['--help'], { timeoutMs: 30_000 })
      const looksAlive = /whisper|usage|--model/i.test(result.stdout + result.stderr)
      if (!existsSync(cliPath) || (result.code !== 0 && !looksAlive)) {
        const detail = result.stderr || result.stdout
        const hint =
          device === 'gpu'
            ? 'GPU mode requires a Vulkan-capable GPU and up-to-date graphics drivers (Vulkan runtime). Try CPU mode if this machine is not compatible.'
            : 'Check that your antivirus did not quarantine the runtime, then set it up again.'
        await rm(targetDir, { recursive: true, force: true }).catch(() => undefined)
        throw new UserFacingError('WHISPER_INSTALL_FAILED', 'The transcription engine failed to start.', { detail, hint })
      }
      report({ stage: 'engine', message: `${engine.label} transcription engine ready.` })
      return
    }

    report({ stage: 'engine', message: `Downloading the ${engine.label} transcription engine...` })
    const zipPath = join(this.paths.cacheDir, `whisper-${engine.id}.zip`)

    await downloadFile({
      url: engine.url,
      destination: zipPath,
      sha256: engine.sha256,
      expectedSize: engine.size,
      signal,
      onProgress: (detail) =>
        report({ stage: 'engine', message: `Downloading the ${engine.label} transcription engine...`, detail })
    })

    report({ stage: 'engine', message: `Installing the ${engine.label} transcription engine...` })
    const staging = join(this.paths.tempDir, `whisper-install-${Date.now()}`)
    const targetDir = this.engineDir(device)
    try {
      await extractZip(zipPath, staging)
      const cli = await findFile(staging, (name) => name.toLowerCase() === 'whisper-cli.exe')
      if (!cli) {
        throw new UserFacingError('WHISPER_INSTALL_FAILED', 'The transcription engine archive was not valid.', {
          detail: 'whisper-cli.exe was not found inside the downloaded archive.'
        })
      }
      const releaseDir = cli.slice(0, Math.max(cli.lastIndexOf('\\'), cli.lastIndexOf('/')))
      await rm(targetDir, { recursive: true, force: true })
      await moveDirectoryContents(releaseDir, targetDir)
      await writeFile(
        this.engineMarkerPath(device),
        JSON.stringify({ id: engine.id, version: engine.version, url: engine.url }, null, 2),
        'utf8'
      )
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined)
      await rm(zipPath, { force: true }).catch(() => undefined)
    }

    const result = await runProcess(cliPath, ['--help'], { timeoutMs: 30_000 })
    const looksAlive = /whisper|usage|--model/i.test(result.stdout + result.stderr)
    if (!existsSync(cliPath) || (result.code !== 0 && !looksAlive)) {
      const detail = result.stderr || result.stdout
      const hint =
        device === 'gpu'
          ? 'GPU mode requires a Vulkan-capable GPU and up-to-date graphics drivers (Vulkan runtime). Try CPU mode if this machine is not compatible.'
          : 'Check that your antivirus did not quarantine the runtime, then set it up again.'
      await rm(targetDir, { recursive: true, force: true }).catch(() => undefined)
      throw new UserFacingError('WHISPER_INSTALL_FAILED', 'The transcription engine failed to start.', {
        detail,
        hint
      })
    }
    report({ stage: 'engine', message: `${engine.label} transcription engine ready.` })
  }

  /** Downloads the chosen whisper model if it is not already on disk. */
  async ensureModel(modelId: string, report: InstallReporter, signal?: AbortSignal): Promise<string> {
    const model = getWhisperModel(modelId)
    const destination = this.modelPath(modelId)
    if (await fileExists(destination)) {
      const size = (await stat(destination)).size
      if (size >= model.size * 0.98) return destination
      await rm(destination, { force: true })
    }

    const friendlySize = `${(model.size / (1024 * 1024)).toFixed(0)} MB`
    report({ stage: 'model', message: `Downloading the ${model.label} model (${friendlySize})...` })

    await downloadFile({
      url: `${MODEL_BASE_URL}/${model.fileName}`,
      destination,
      sha256: model.sha256,
      expectedSize: model.size,
      signal,
      onProgress: (detail) =>
        report({ stage: 'model', message: `Downloading the ${model.label} model (${friendlySize})...`, detail })
    })
    // Integrity-checked by downloadFile, but guard against truncated files.
    if ((await sha256File(destination)) !== model.sha256) {
      await rm(destination, { force: true })
      throw Errors.modelDownloadFailed(model.label, 'Checksum mismatch after download.')
    }
    report({ stage: 'model', message: `${model.label} model ready.` })
    return destination
  }

  /** Lists model files currently present on disk, with their real sizes. */
  async listInstalledModels(): Promise<InstalledWhisperModel[]> {
    const installed: InstalledWhisperModel[] = []
    for (const model of WHISPER_MODELS) {
      const info = await stat(join(this.paths.modelsDir, model.fileName)).catch(() => null)
      if (!info?.isFile() || info.size <= 0) continue
      installed.push({ id: model.id, label: model.label, fileName: model.fileName, bytes: info.size })
    }
    return installed
  }

  /** Removes a single downloaded model file and returns the freed bytes. */
  async removeModel(modelId: string): Promise<number> {
    const model = WHISPER_MODELS.find((candidate) => candidate.id === modelId)
    if (!model) return 0
    const target = join(this.paths.modelsDir, model.fileName)
    const info = await stat(target).catch(() => null)
    await rm(target, { force: true }).catch(() => undefined)
    return info?.isFile() ? info.size : 0
  }

  /** Removes every downloaded model file, leaving the transcription engine in place. */
  async removeModels(): Promise<void> {
    const entries = await readdir(this.paths.modelsDir).catch(() => [] as string[])
    for (const entry of entries) {
      if (entry.startsWith('ggml-')) {
        await rm(join(this.paths.modelsDir, entry), { force: true }).catch(() => undefined)
      }
    }
  }

  /** Removes the engine and every downloaded model. */
  async removeAll(): Promise<void> {
    await rm(this.paths.whisperDir, { recursive: true, force: true }).catch(() => undefined)
    await this.removeModels()
  }
}

async function mkdirSafe(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
}

async function moveLegacyCpuInstall(fromDir: string, toDir: string): Promise<void> {
  // Move only top-level runtime files/folders except the new device subdirs.
  const entries = await readdir(fromDir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (entry.name === 'cpu' || entry.name === 'gpu') continue
    const source = join(fromDir, entry.name)
    const target = join(toDir, entry.name)
    await rm(target, { recursive: true, force: true }).catch(() => undefined)
    try {
      await rename(source, target)
    } catch {
      const { cp } = await import('node:fs/promises')
      await cp(source, target, { recursive: true })
      await rm(source, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
