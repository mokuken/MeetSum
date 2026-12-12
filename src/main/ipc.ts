import { ipcMain, dialog, shell, BrowserWindow, app } from 'electron'
import { stat } from 'node:fs/promises'
import { basename, extname, join, normalize, resolve } from 'node:path'
import {
  IPC,
  getWhisperModel,
  type AppSettings,
  type ExportRequest,
  type Result,
  type Summary,
  type SummarizeProgress,
  type TranscribeProgress,
  type TranscriptionOutcome,
  type Transcript,
  type VideoInfo
} from '../shared/types'
import { getWhisperEngine } from './whisper'
import { getExtension, isSupportedVideo } from './ffmpeg'
import { Errors, UserFacingError, toAppError } from './errors'
import type { AppPaths } from './paths'
import type { SettingsStore } from './settings'
import type { WhisperEngine } from './whisper'
import type { OpenCodeRuntime } from './opencode-runtime'
import type { TranscriptionService } from './transcription'
import type { Summarizer } from './summarizer'
import type { SessionStore } from './session-store'

interface Services {
  paths: AppPaths
  settings: SettingsStore
  whisper: WhisperEngine
  opencode: OpenCodeRuntime
  transcription: TranscriptionService
  summarizer: Summarizer
  session: SessionStore
}

const VIDEO_FILTERS = [
  { name: 'Video recordings', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v', 'mpeg', 'mpg', 'wmv', 'flv', 'ts'] },
  { name: 'All files', extensions: ['*'] }
]

function channelFor(window: BrowserWindow | null, channel: string) {
  return (payload: unknown): void => {
    if (window && !window.isDestroyed()) {
      window.webContents.send(channel, payload)
    }
  }
}

async function guarded<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    return { ok: false, error: toAppError(error) }
  }
}

export function registerIpc(
  services: Services,
  getWindow: () => BrowserWindow | null
): { isAllowedMediaPath(filePath: string): boolean } {
  const { paths, settings, whisper, opencode, transcription, summarizer, session } = services

  /** Only videos explicitly chosen by the user may be opened by the renderer. */
  let chosenVideo: VideoInfo | null = null
  const allowedMediaPaths = new Set<string>()

  function rememberAllowedVideo(filePath: string): void {
    allowedMediaPaths.clear()
    allowedMediaPaths.add(normalize(resolve(filePath)))
  }

  function isAllowedMediaPath(filePath: string): boolean {
    const normalized = normalize(resolve(filePath))
    if (chosenVideo && normalize(resolve(chosenVideo.path)) === normalized) return true
    return allowedMediaPaths.has(normalized)
  }

  function isWithinDir(target: string, dir: string): boolean {
    const resolvedTarget = normalize(resolve(target)).toLowerCase()
    const resolvedDir = normalize(resolve(dir)).toLowerCase()
    return resolvedTarget === resolvedDir || resolvedTarget.startsWith(`${resolvedDir}\\`)
  }

  /** Only the app's own main frame may invoke privileged IPC handlers. */
  function isTrustedSender(event: Electron.IpcMainInvokeEvent): boolean {
    const window = getWindow()
    if (!window || window.isDestroyed()) return false
    return event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type IpcHandler = (event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown
  const register = ipcMain.handle.bind(ipcMain)
  const handle = (channel: string, handler: IpcHandler): void => {
    register(channel, (event, ...args) => {
      if (!isTrustedSender(event)) {
        throw new UserFacingError(
          'UNTRUSTED_SENDER',
          'The request was blocked because it did not come from the app window.'
        )
      }
      return handler(event, ...args)
    })
  }

  let transcribeController: AbortController | null = null
  let summarizeController: AbortController | null = null

  /* -------------------------------- window -------------------------------- */

  handle(IPC.windowMinimize, () => {
    getWindow()?.minimize()
  })

  handle(IPC.windowToggleMaximize, () => {
    const window = getWindow()
    if (!window) return
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })

  handle(IPC.windowClose, () => {
    getWindow()?.close()
  })

  handle(IPC.windowIsMaximized, () => {
    return getWindow()?.isMaximized() ?? false
  })

  /* ----------------------------- media / video ----------------------------- */

  handle(IPC.pickVideo, () =>
    guarded(async () => {
      const options: Electron.OpenDialogOptions = {
        title: 'Choose a meeting recording',
        properties: ['openFile'],
        filters: VIDEO_FILTERS
      }
      const window = getWindow()
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || result.filePaths.length === 0) return null
      const filePath = result.filePaths[0]
      if (!isSupportedVideo(filePath)) throw Errors.unsupportedVideo(getExtension(filePath))
      const info = await stat(filePath).catch(() => null)
      if (!info || !info.isFile()) throw Errors.videoMissing(filePath)
      if (info.size < 1024) throw Errors.corruptedVideo('The file is suspiciously small.')

      chosenVideo = {
        path: filePath,
        name: basename(filePath),
        size: info.size,
        durationMs: 0,
        extension: getExtension(filePath)
      }
      rememberAllowedVideo(filePath)
      return chosenVideo
    })
  )

  handle(IPC.acceptVideo, (_event, filePath: string) =>
    guarded(async () => {
      if (typeof filePath !== 'string' || !filePath) {
        throw Errors.videoMissing(String(filePath))
      }
      if (!isSupportedVideo(filePath)) throw Errors.unsupportedVideo(getExtension(filePath))
      const info = await stat(filePath).catch(() => null)
      if (!info || !info.isFile()) throw Errors.videoMissing(filePath)
      if (info.size < 1024) throw Errors.corruptedVideo('The file is suspiciously small.')
      chosenVideo = {
        path: filePath,
        name: basename(filePath),
        size: info.size,
        durationMs: 0,
        extension: getExtension(filePath)
      }
      rememberAllowedVideo(filePath)
      return chosenVideo
    })
  )

  handle(IPC.openPath, async (_event, target: string) => {
    if (typeof target !== 'string' || !target) return
    if (chosenVideo && normalize(resolve(target)) === normalize(resolve(chosenVideo.path))) {
      await shell.openPath(target)
    }
  })

  handle(IPC.revealPath, async (_event, target: string) => {
    if (typeof target !== 'string' || !target) return
    if (chosenVideo && normalize(resolve(target)) === normalize(resolve(chosenVideo.path))) {
      shell.showItemInFolder(target)
    } else if (isWithinDir(target, paths.baseDir)) {
      shell.showItemInFolder(target)
    }
  })

  /* -------------------------------- settings -------------------------------- */

  handle(IPC.getSettings, () => settings.load())
  handle(IPC.saveSettings, (_event, next: AppSettings) => settings.save(next))

  /* --------------------------------- runtimes -------------------------------- */

  handle(IPC.whisperStatus, async () => {
    const current = await settings.load()
    return whisper.status(current.modelId, current.transcriptionDevice)
  })

  handle(IPC.whisperDevices, () => guarded(() => whisper.listVulkanDevices()))

  handle(IPC.whisperInstall, () =>
    guarded(async () => {
      const current = await settings.load()
      const controller = new AbortController()
      transcribeController?.abort()
      transcribeController = controller
      const emit = channelFor(getWindow(), IPC.whisperInstallProgress)
      try {
        await whisper.ensureEngine((event) => emit(event), current.transcriptionDevice, controller.signal)
        await whisper.ensureModel(current.modelId, (event) => emit(event), controller.signal)
      } finally {
        transcribeController = null
      }
      return whisper.status(current.modelId, current.transcriptionDevice)
    })
  )

  handle(IPC.opencodeStatus, () => opencode.status())

  handle(IPC.opencodeInstall, () =>
    guarded(async () => {
      const emit = channelFor(getWindow(), IPC.opencodeInstallProgress)
      await opencode.ensureInstalled((event) => emit(event))
      return opencode.status()
    })
  )

  handle(IPC.opencodeAuth, () => opencode.status())
  handle(IPC.opencodeModels, () => opencode.listFreeModels())
  handle(IPC.opencodeTerminal, () => guarded(async () => {
    await opencode.launchAuthSetup()
    return null
  }))
  handle(IPC.opencodeRuntimeDir, () => paths.opencodeDir)

  /* ------------------------------- transcription ------------------------------ */

  handle(IPC.transcribe, (_event, videoPath: string, durationMs: number) =>
    guarded(async (): Promise<TranscriptionOutcome> => {
      if (!chosenVideo || chosenVideo.path !== videoPath) {
        throw new UserFacingError('VIDEO_NOT_SELECTED', 'Choose a recording before transcribing.')
      }
      const current = await settings.load()
      const model = getWhisperModel(current.modelId)
      const engine = getWhisperEngine(current.transcriptionDevice)
      const runtime = await whisper.status(current.modelId, current.transcriptionDevice)
      if (runtime.engine !== 'present' || runtime.model !== 'present') {
        const engineHint =
          runtime.engine !== 'present'
            ? `Open Settings to set up the bundled ${engine.label} engine.`
            : `Open Settings to download the ${model.label} model (about ${(model.size / (1024 * 1024)).toFixed(0)} MB).`
        throw new UserFacingError(
          'TRANSCRIPTION_SETUP_REQUIRED',
          'The transcription engine or model is not installed yet.',
          {
            hint: `${engineHint} Then transcribe again.`
          }
        )
      }

      transcribeController?.abort()
      const controller = new AbortController()
      transcribeController = controller

      const emit = channelFor(getWindow(), IPC.transcribeProgress)
      try {
        const result = await transcription.run(
          { videoPath, videoDurationMs: Math.max(0, durationMs || 0), settings: current },
          (progress: TranscribeProgress) => emit(progress),
          controller.signal
        )
        chosenVideo = { ...chosenVideo, durationMs: Math.max(0, durationMs || 0) }
        await session.save({
          video: chosenVideo,
          transcript: result.transcript,
          notes: result.notes,
          summary: null
        })
        return result
      } catch (error) {
        if (controller.signal.aborted) {
          emit({ stage: 'cancelled', percent: -1, message: 'Transcription cancelled.' } satisfies TranscribeProgress)
          throw Errors.cancelled('Transcription cancelled.')
        }
        emit({ stage: 'error', percent: -1, message: toAppError(error).message })
        throw error
      } finally {
        if (transcribeController === controller) transcribeController = null
      }
    })
  )

  handle(IPC.transcribeCancel, () => {
    transcribeController?.abort()
  })

  /* -------------------------------- summarise ------------------------------- */

  handle(IPC.summarize, (_event, transcript: Transcript) =>
    guarded(async (): Promise<Summary> => {
      if (!transcript || !Array.isArray(transcript.segments) || transcript.segments.length === 0) {
        throw new UserFacingError('TRANSCRIPT_MISSING', 'There is no transcript to summarise yet.', {
          hint: 'Transcribe the recording first.'
        })
      }
      const current = await settings.load()

      summarizeController?.abort()
      const controller = new AbortController()
      summarizeController = controller

      const emit = channelFor(getWindow(), IPC.summarizeProgress)
      try {
        const summary = await summarizer.run(
          transcript,
          current,
          (progress: SummarizeProgress) => emit(progress),
          controller.signal
        )
        const existing = await session.load()
        await session.save({
          video: chosenVideo ?? existing?.video ?? null,
          transcript,
          notes: existing?.notes ?? [],
          summary
        })
        return summary
      } catch (error) {
        if (controller.signal.aborted) {
          emit({ stage: 'cancelled', message: 'Summarisation cancelled.' } satisfies SummarizeProgress)
          throw Errors.cancelled('Summarisation cancelled.')
        }
        emit({ stage: 'error', message: toAppError(error).message })
        throw error
      } finally {
        if (summarizeController === controller) summarizeController = null
      }
    })
  )

  handle(IPC.summarizeCancel, () => {
    summarizeController?.abort()
  })

  handle(IPC.loadSession, async () => {
    const snapshot = await session.load()
    if (snapshot?.video) {
      chosenVideo = snapshot.video
      rememberAllowedVideo(snapshot.video.path)
    }
    return snapshot
  })

  handle(IPC.clearSession, async () => {
    chosenVideo = null
    allowedMediaPaths.clear()
    await session.clear()
  })

  handle(IPC.listSessions, async () => {
    return session.list()
  })

  handle(IPC.openSession, async (_event, id: string) => {
    if (typeof id !== 'string' || !id) return null
    const record = await session.setCurrent(id)
    if (record?.video) {
      chosenVideo = record.video
      rememberAllowedVideo(record.video.path)
    } else {
      chosenVideo = null
    }
    return record
  })

  handle(IPC.deleteSession, async (_event, id: string) => {
    if (typeof id !== 'string' || !id) return
    await session.delete(id)
  })

  /* --------------------------------- exports -------------------------------- */

  handle(IPC.exportFile, (_event, request: ExportRequest) =>
    guarded(async () => {
      if (!request || typeof request.content !== 'string' || !request.kind) {
        throw new UserFacingError('EXPORT_INVALID', 'There is nothing to export.')
      }
      const filters =
        request.kind === 'summary-md'
          ? [{ name: 'Markdown', extensions: ['md'] }]
          : request.kind === 'transcript-srt'
            ? [{ name: 'SubRip subtitles', extensions: ['srt'] }]
            : [{ name: 'Text', extensions: ['txt'] }]

      const extension = request.kind === 'summary-md' ? 'md' : request.kind === 'transcript-srt' ? 'srt' : 'txt'
      const suggested = `${sanitiseName(request.suggestedName)}.${extension}`

      const window = getWindow()
      const saveOptions: Electron.SaveDialogOptions = {
        title: 'Export',
        defaultPath: join(app.getPath('documents'), suggested),
        filters
      }
      const result = window ? await dialog.showSaveDialog(window, saveOptions) : await dialog.showSaveDialog(saveOptions)
      if (result.canceled || !result.filePath) return { saved: false }

      const target = result.filePath.toLowerCase().endsWith(`.${extension}`)
        ? result.filePath
        : `${result.filePath}.${extension}`
      const { writeFile } = await import('node:fs/promises')
      await writeFile(target, request.content, 'utf8')
      return { saved: true, path: target }
    })
  )

  /* --------------------------------- storage -------------------------------- */

  handle(IPC.appVersion, () => app.getVersion())

  handle(IPC.storageInfo, async () => {
    const { directorySize } = await import('./storage')
    return {
      baseDir: paths.baseDir,
      tempBytes: await directorySize(paths.tempDir),
      modelsBytes: await directorySize(paths.modelsDir),
      models: await whisper.listInstalledModels()
    }
  })

  handle(IPC.cleanupTemp, () =>
    guarded(async () => {
      if (transcribeController || summarizeController) {
        throw new UserFacingError(
          'JOB_RUNNING',
          'Cannot clean temporary files while transcription or summarization is running.',
          { hint: 'Wait for the current job to finish, or cancel it first.' }
        )
      }
      const { directorySize, emptyDirectory } = await import('./storage')
      const before = await directorySize(paths.tempDir)
      await emptyDirectory(paths.tempDir)
      const after = await directorySize(paths.tempDir)
      return { removedBytes: Math.max(0, before - after) }
    })
  )

  handle(IPC.deleteModel, (_event, modelId: string) =>
    guarded(async () => {
      if (typeof modelId !== 'string' || !modelId) {
        throw new UserFacingError('INVALID_MODEL', 'Choose a Whisper model to delete.')
      }
      if (transcribeController || summarizeController) {
        throw new UserFacingError(
          'JOB_RUNNING',
          'Cannot delete a Whisper model while transcription or summarization is running.',
          { hint: 'Wait for the current job to finish, or cancel it first.' }
        )
      }
      const removedBytes = await whisper.removeModel(modelId)
      return { removedBytes }
    })
  )

  /* ------------------------------- exports util ----------------------------- */

  function sanitiseName(value: string): string {
    const base = basename(String(value || 'export')).replace(extname(String(value || '')), '')
    return (base || 'export').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120)
  }

  return { isAllowedMediaPath }
}
