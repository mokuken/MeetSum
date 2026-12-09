import { existsSync } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { getWhisperModel, type DownloadProgress, type WhisperRuntimeStatus } from '../shared/types'
import { extractZip, findFile, moveDirectoryContents } from './archive'
import { downloadFile, fileExists, sha256File } from './download'
import { Errors, UserFacingError } from './errors'
import type { AppPaths } from './paths'
import { runProcess } from './process'

/**
 * Pinned whisper.cpp Windows build. Nightly "b###" artefacts are the only ones
 * that ship prebuilt Windows binaries, so we pin a known-good one and verify
 * its SHA-256. Replacing it with a newer build only requires updating these
 * constants.
 */
export const WHISPER_ENGINE = {
  id: 'b5907',
  version: '1.9.x',
  url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
  sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b',
  size: 9168428
}

const MODEL_BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'

export type InstallReporter = (event: {
  stage: 'engine' | 'model'
  message: string
  detail?: DownloadProgress
}) => void

export class WhisperEngine {
  constructor(private readonly paths: AppPaths) {}

  get cliPath(): string {
    return join(this.paths.whisperDir, 'whisper-cli.exe')
  }

  modelPath(modelId: string): string {
    return join(this.paths.modelsDir, getWhisperModel(modelId).fileName)
  }

  async status(modelId: string): Promise<WhisperRuntimeStatus> {
    const engineOk = existsSync(this.cliPath)
    const model = getWhisperModel(modelId)
    let modelBytes = 0
    try {
      modelBytes = (await stat(this.modelPath(modelId))).size
    } catch {
      modelBytes = 0
    }
    const modelOk = modelBytes >= model.size * 0.98

    let engineVersion: string | undefined
    if (engineOk) {
      engineVersion = WHISPER_ENGINE.version
    }

    return {
      engine: engineOk ? 'present' : 'missing',
      engineVersion,
      modelId,
      model: modelOk ? 'present' : 'missing',
      modelBytes: modelOk ? modelBytes : 0,
      modelSize: model.size
    }
  }

  /** Downloads and installs the whisper.cpp binary bundle if needed. */
  async ensureEngine(report: InstallReporter, signal?: AbortSignal): Promise<void> {
    if (existsSync(this.cliPath)) return

    report({ stage: 'engine', message: 'Downloading the transcription engine…' })
    const zipPath = join(this.paths.cacheDir, `whisper-${WHISPER_ENGINE.id}.zip`)

    await downloadFile({
      url: WHISPER_ENGINE.url,
      destination: zipPath,
      sha256: WHISPER_ENGINE.sha256,
      expectedSize: WHISPER_ENGINE.size,
      signal,
      onProgress: (detail) => report({ stage: 'engine', message: 'Downloading the transcription engine…', detail })
    })

    report({ stage: 'engine', message: 'Installing the transcription engine…' })
    const staging = join(this.paths.tempDir, `whisper-install-${Date.now()}`)
    try {
      await extractZip(zipPath, staging)
      const cli = await findFile(staging, (name) => name.toLowerCase() === 'whisper-cli.exe')
      if (!cli) {
        throw new UserFacingError('WHISPER_INSTALL_FAILED', 'The transcription engine archive was not valid.', {
          detail: 'whisper-cli.exe was not found inside the downloaded archive.'
        })
      }
      const releaseDir = cli.slice(0, cli.lastIndexOf('\\'))
      await rm(this.paths.whisperDir, { recursive: true, force: true })
      await moveDirectoryContents(releaseDir, this.paths.whisperDir)
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined)
      await rm(zipPath, { force: true }).catch(() => undefined)
    }

    const result = await runProcess(this.cliPath, ['--version'], { timeoutMs: 30_000 })
    const looksAlive = /whisper|1\.\d+/i.test(result.stdout + result.stderr)
    if (!existsSync(this.cliPath) || (result.code !== 0 && !looksAlive)) {
      throw new UserFacingError('WHISPER_INSTALL_FAILED', 'The transcription engine failed to start.', {
        detail: result.stderr || result.stdout,
        hint: 'Check that your antivirus did not quarantine the runtime, then set it up again.'
      })
    }
    report({ stage: 'engine', message: 'Transcription engine ready.' })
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
