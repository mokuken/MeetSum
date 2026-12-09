import { app, BrowserWindow, dialog, protocol, net, Menu, shell } from 'electron'
import { join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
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

/**
 * Data lives under %LOCALAPPDATA%/MeetingSummarizer so the portable exe behaves
 * consistently no matter where it is run from (USB drive, Downloads, …).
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

    protocol.handle('meetsum-media', (request) => {
      try {
        const url = new URL(request.url)
        const raw = decodeURIComponent(url.pathname)
        // `meetsum-media:///C:/path/to/video.mp4`
        const filePath = normalize(raw.replace(/^\/+/, ''))
        if (!/\.(mp4|mkv|mov|webm|avi|m4v|mpeg|mpg|wmv|flv|ts)$/i.test(filePath)) {
          return new Response('Unsupported media type', { status: 403 })
        }
        return net.fetch(pathToFileURL(filePath).toString(), {
          headers: request.headers,
          method: request.method,
          bypassCustomProtocolHandlers: true
        })
      } catch (error) {
        return new Response(`Bad media request: ${String(error)}`, { status: 400 })
      }
    })

    registerIpc(
      { paths, settings, whisper, opencode, transcription, summarizer, session },
      () => mainWindow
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
