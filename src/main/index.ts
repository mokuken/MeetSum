import { app, BrowserWindow, dialog, protocol, Menu, shell, session as electronSession } from 'electron'
import { join } from 'node:path'
import { AppPaths } from './paths'
import { SettingsStore } from './settings'
import { WhisperEngine } from './whisper'
import { OpenCodeRuntime } from './opencode-runtime'
import { TranscriptionService } from './transcription'
import { Summarizer } from './summarizer'
import { SessionStore } from './session-store'
import { registerIpc } from './ipc'
import { killAllProcesses } from './process'
import { toAppError } from './errors'
import { handleMediaRequest } from './media'

/**
 * User data lives under %LOCALAPPDATA%/MeetingSummarizer so the installed app
 * never needs admin rights and upgrades/uninstalls leave recordings intact.
 */
const paths = new AppPaths()
process.env.MEETSUM_DATA_DIR = paths.baseDir

// A stable per-user app identity keeps userData/cache paths predictable.
app.setPath('userData', join(paths.baseDir, 'electron'))
Menu.setApplicationMenu(null)

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'meetsum-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: false }
  }
])

const settings = new SettingsStore(paths)
const whisper = new WhisperEngine(paths)
const opencode = new OpenCodeRuntime(paths)
const transcription = new TranscriptionService(paths, whisper)
const summarizer = new Summarizer(paths, opencode)
const session = new SessionStore(paths)

let mainWindow: BrowserWindow | null = null

const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    paths.ensure()

    // The app only needs clipboard writes (Copy buttons). Deny everything else
    // so the renderer can never request camera, mic, geolocation, etc.
    const allowedPermissions = new Set(['clipboard-sanitized-write'])
    electronSession.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) =>
      callback(allowedPermissions.has(permission))
    )
    electronSession.defaultSession.setPermissionCheckHandler((_webContents, permission) =>
      allowedPermissions.has(permission)
    )

    // Auto-install bundled Whisper engines (CPU/GPU) so both are ready without manual setup.
    void (async () => {
      for (const device of ['cpu', 'gpu'] as const) {
        try {
          await whisper.ensureEngine(() => {}, device)
        } catch (error) {
          console.warn(`[whisper] Auto-setup failed for ${device} engine:`, toAppError(error))
        }
      }
    })()

    const mediaGuard = registerIpc(
      { paths, settings, whisper, opencode, transcription, summarizer, session },
      () => mainWindow
    )

    protocol.handle('meetsum-media', (request) =>
      handleMediaRequest(request, (filePath) => mediaGuard.isAllowedMediaPath(filePath))
    )

    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    backgroundColor: '#0a0b0d',
    title: 'Meetsum',
    autoHideMenuBar: true,
    frame: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized', true)
  })

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized', false)
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow?.webContents.getURL()
    if (current && url !== current) event.preventDefault()
  })

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    showFatal(
      'The interface stopped unexpectedly.',
      `Reason: ${details.reason}. Please restart the application.`
    )
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    // Surface renderer errors in the terminal during development.
    mainWindow.webContents.on('console-message', (event) => {
      const detail = event as unknown as { level: string; message: string; lineNumber: number; sourceId: string }
      console.log(`[renderer:${detail.level}] ${detail.message} (${detail.sourceId}:${detail.lineNumber})`)
    })
    mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
      console.error(`[preload] failed to load ${preloadPath}:`, error)
    })
    mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
      console.error(`[renderer] failed to load (${errorCode}): ${errorDescription}`)
    })
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function showFatal(message: string, detail: string): void {
  if (mainWindow) {
    void dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: 'Meetsum',
      message,
      detail
    })
  }
}

process.on('uncaughtException', (error) => {
  const appError = toAppError(error)
  console.error('[main] uncaught exception', appError)
})

process.on('unhandledRejection', (reason) => {
  console.error('[main] unhandled rejection', toAppError(reason))
})

app.on('window-all-closed', () => {
  killAllProcesses()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  killAllProcesses()
})
