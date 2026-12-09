import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  getWhisperModel,
  type DownloadProgress,
  type TranscriptionDevice,
  type WhisperRuntimeStatus
} from '../shared/types'
import { extractZip, findFile, moveDirectoryContents } from './archive'
import { downloadFile, fileExists, sha256File } from './download'
import { Errors, UserFacingError } from './errors'
import type { AppPaths } from './paths'
import { runProcess } from './process'

/**
 * Pinned whisper.cpp Windows builds. Nightly "b###" artefacts are the only ones
 * that ship prebuilt Windows binaries, so we pin known-good ones and verify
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
    id: 'b5907-cuda-12.4.0',
    version: '1.9.x (CUDA 12.4)',
    label: 'GPU (NVIDIA CUDA)',
    url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-win-cuda-12.4.0-x64.zip',
    sha256: '34f872ce724ca1ff0a4afca481853e5ee74250f8cb22153e499f953562846039',
    size: 735571214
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

  modelPath(modelId: string): string {
    return join(this.paths.modelsDir, getWhisperModel(modelId).fileName)
  }

  async status(modelId: string, device: TranscriptionDevice = 'cpu'): Promise<WhisperRuntimeStatus> {
    const engine = getWhisperEngine(device)
    const legacyCpuCli = join(this.paths.whisperDir, 'whisper-cli.exe')
    const engineOk =
      existsSync(this.cliPath(device)) || (device === 'cpu' && existsSync(legacyCpuCli))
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

  /** Downloads and installs the whisper.cpp binary bundle for the selected device if needed. */
  async ensureEngine(report: InstallReporter, device: TranscriptionDevice = 'cpu', signal?: AbortSignal): Promise<void> {
    const engine = getWhisperEngine(device)
    const cliPath = this.cliPath(device)
    if (existsSync(cliPath)) return

    // Migrate legacy single-folder CPU install (pre-device support) to the CPU runtime dir.
    if (device === 'cpu') {
      const legacyCli = join(this.paths.whisperDir, 'whisper-cli.exe')
      if (legacyCli !== cliPath && existsSync(legacyCli)) {
        await rm(this.engineDir(device), { recursive: true, force: true }).catch(() => undefined)
        await mkdirSafe(this.engineDir(device))
        await moveLegacyCpuInstall(this.paths.whisperDir, this.engineDir(device))
        if (existsSync(cliPath)) return
      }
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
        report({ stage: 'engine', message: `Downloading the ${engine.label} transcription engine…`, detail })
    })

    report({ stage: 'engine', message: `Installing the ${engine.label} transcription engine…` })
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
          ? 'GPU mode requires a compatible NVIDIA GPU and up-to-date graphics driver/CUDA runtime support. Try CPU mode if this machine is not compatible.'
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
    report({ stage: 'model', message: `Downloading the ${model.label} model (${friendlySize})…` })

    await downloadFile({
      url: `${MODEL_BASE_URL}/${model.fileName}`,
      destination,
      sha256: model.sha256,
      expectedSize: model.size,
      signal,
      onProgress: (detail) =>
        report({ stage: 'model', message: `Downloading the ${model.label} model (${friendlySize})…`, detail })
    })

    // Integrity-checked by downloadFile, but guard against truncated files.
    if ((await sha256File(destination)) !== model.sha256) {
      await rm(destination, { force: true })
      throw Errors.modelDownloadFailed(model.label, 'Checksum mismatch after download.')
    }
    report({ stage: 'model', message: `${model.label} model ready.` })
    return destination
  }

  /** Removes the engine and every downloaded model. */
  async removeAll(): Promise<void> {
    await rm(this.paths.whisperDir, { recursive: true, force: true }).catch(() => undefined)
    const entries = await readdir(this.paths.modelsDir).catch(() => [] as string[])
    for (const entry of entries) {
      if (entry.startsWith('ggml-')) {
        await rm(join(this.paths.modelsDir, entry), { force: true }).catch(() => undefined)
      }
    }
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
