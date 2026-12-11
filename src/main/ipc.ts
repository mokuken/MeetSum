import { ipcMain, dialog, shell, BrowserWindow, app } from 'electron'
import { stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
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

export function registerIpc(services: Services, getWindow: () => BrowserWindow | null): void {
  const { paths, settings, whisper, opencode, transcription, summarizer, session } = services

  /** Only videos explicitly chosen by the user may be opened by the renderer. */
  let chosenVideo: VideoInfo | null = null

  let transcribeController: AbortController | null = null
  let summarizeController: AbortController | null = null

  /* -------------------------------- window -------------------------------- */

  ipcMain.handle(IPC.windowMinimize, () => {
    getWindow()?.minimize()
  })

  ipcMain.handle(IPC.windowToggleMaximize, () => {
    const window = getWindow()
    if (!window) return
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })

  ipcMain.handle(IPC.windowClose, () => {
    getWindow()?.close()
  })

  ipcMain.handle(IPC.windowIsMaximized, () => {
    return getWindow()?.isMaximized() ?? false
  })

  /* ----------------------------- media / video ----------------------------- */

  ipcMain.handle(IPC.pickVideo, () =>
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
      return chosenVideo
    })
  )

  ipcMain.handle(IPC.acceptVideo, (_event, filePath: string) =>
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
      return chosenVideo
    })
  )

  ipcMain.handle(IPC.openPath, async (_event, target: string) => {
    if (typeof target !== 'string' || !target) return
    if (chosenVideo && target === chosenVideo.path) {
      await shell.openPath(target)
    }
  })

  ipcMain.handle(IPC.revealPath, async (_event, target: string) => {
    if (typeof target !== 'string' || !target) return
    if (chosenVideo && target === chosenVideo.path) {
      shell.showItemInFolder(target)
    } else if (target.startsWith(paths.baseDir)) {
      shell.showItemInFolder(target)
    }
  })

  /* -------------------------------- settings -------------------------------- */

  ipcMain.handle(IPC.getSettings, () => settings.load())
  ipcMain.handle(IPC.saveSettings, (_event, next: AppSettings) => settings.save(next))

  /* --------------------------------- runtimes -------------------------------- */

  ipcMain.handle(IPC.whisperStatus, async () => {
    const current = await settings.load()
    return whisper.status(current.modelId, current.transcriptionDevice)
  })

  ipcMain.handle(IPC.whisperDevices, () => guarded(() => whisper.listVulkanDevices()))

  ipcMain.handle(IPC.whisperInstall, () =>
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

  ipcMain.handle(IPC.opencodeStatus, () => opencode.status())

  ipcMain.handle(IPC.opencodeInstall, () =>
    guarded(async () => {
      const emit = channelFor(getWindow(), IPC.opencodeInstallProgress)
      await opencode.ensureInstalled((event) => emit(event))
      return opencode.status()
    })
  )

  ipcMain.handle(IPC.opencodeAuth, () => opencode.status())
  ipcMain.handle(IPC.opencodeModels, () => opencode.listFreeModels())
  ipcMain.handle(IPC.opencodeTerminal, () => guarded(async () => {
    await opencode.launchAuthSetup()
    return null
  }))
  ipcMain.handle(IPC.opencodeRuntimeDir, () => paths.opencodeDir)

  /* ------------------------------- transcription ------------------------------ */

  ipcMain.handle(IPC.transcribe, (_event, videoPath: string, durationMs: number) =>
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

  ipcMain.handle(IPC.transcribeCancel, () => {
    transcribeController?.abort()
  })

  /* -------------------------------- summarise ------------------------------- */

  ipcMain.handle(IPC.summarize, (_event, transcript: Transcript) =>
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
        await session.save({
          video: chosenVideo,
          transcript,
          notes: [],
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

  ipcMain.handle(IPC.summarizeCancel, () => {
    summarizeController?.abort()
  })

  ipcMain.handle(IPC.loadSession, async () => {
    const snapshot = await session.load()
    if (snapshot?.video) chosenVideo = snapshot.video
    return snapshot
  })
  ipcMain.handle(IPC.clearSession, () => session.clear())

  /* --------------------------------- exports -------------------------------- */

  ipcMain.handle(IPC.exportFile, (_event, request: ExportRequest) =>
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

  ipcMain.handle(IPC.storageInfo, async () => {
    const { directorySize } = await import('./storage')
    return {
      baseDir: paths.baseDir,
      tempBytes: await directorySize(paths.tempDir),
      modelsBytes: await directorySize(paths.modelsDir),
      models: await whisper.listInstalledModels()
    }
  })

  ipcMain.handle(IPC.cleanupTemp, () =>
    guarded(async () => {
      const { directorySize, emptyDirectory } = await import('./storage')
      const before = await directorySize(paths.tempDir)
      await emptyDirectory(paths.tempDir)
      const after = await directorySize(paths.tempDir)
      return { removedBytes: Math.max(0, before - after) }
    })
  )

  ipcMain.handle(IPC.deleteModel, (_event, modelId: string) =>
    guarded(async () => {
      if (typeof modelId !== 'string' || !modelId) {
        throw new UserFacingError('INVALID_MODEL', 'Choose a Whisper model to delete.')
      }
      const removedBytes = await whisper.removeModel(modelId)
      return { removedBytes }
    })
  )

  void session

  /* ------------------------------- exports util ----------------------------- */

  function sanitiseName(value: string): string {
    const base = basename(String(value || 'export')).replace(extname(String(value || '')), '')
    return (base || 'export').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120)
  }
}
