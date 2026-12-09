import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Centralised, application-managed storage locations.
 *
 * Prefer LOCALAPPDATA (so the portable exe behaves the same everywhere and we
 * never require admin rights). When that is unavailable, fall back to
 * Electron's userData directory which is already per-user and writable.
 *
 *   %LOCALAPPDATA%/MeetingSummarizer/
 *     runtime/opencode/opencode.exe
 *     runtime/whisper/{whisper-cli.exe, *.dll}
 *     models/
 *     cache/
 *     temp/
 *     logs/
 *     workspace/
 *     settings.json
 */
export class AppPaths {
  readonly baseDir: string
  readonly runtimeDir: string
  readonly opencodeDir: string
  readonly whisperDir: string
  readonly whisperCpuDir: string
  readonly whisperGpuDir: string
  readonly modelsDir: string
  readonly cacheDir: string
  readonly tempDir: string
  readonly logsDir: string
  readonly workspaceDir: string
  readonly settingsFile: string

  constructor(baseDir?: string) {
    this.baseDir = baseDir ?? resolveBaseDir()
    this.runtimeDir = join(this.baseDir, 'runtime')
    this.opencodeDir = join(this.runtimeDir, 'opencode')
    this.whisperDir = join(this.runtimeDir, 'whisper')
    this.whisperCpuDir = join(this.whisperDir, 'cpu')
    this.whisperGpuDir = join(this.whisperDir, 'gpu')
    this.modelsDir = join(this.baseDir, 'models')
    this.cacheDir = join(this.baseDir, 'cache')
    this.tempDir = join(this.baseDir, 'temp')
    this.logsDir = join(this.baseDir, 'logs')
    this.workspaceDir = join(this.baseDir, 'workspace')
    this.settingsFile = join(this.baseDir, 'settings.json')
  }

  /** Creates every directory the app needs. Safe to call repeatedly. */
  ensure(): void {
    for (const dir of [
      this.baseDir,
      this.runtimeDir,
      this.opencodeDir,
      this.whisperDir,
      this.whisperCpuDir,
      this.whisperGpuDir,
      this.modelsDir,
      this.cacheDir,
      this.tempDir,
      this.logsDir,
      this.workspaceDir
    ]) {
      mkdirSync(dir, { recursive: true })
    }
  }

  /** A fresh, isolated scratch directory for a single media job. */
  newJobDir(prefix: string): string {
    const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'job'
    const dir = join(this.tempDir, `${safePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    mkdirSync(dir, { recursive: true })
    return dir
  }
}

function resolveBaseDir(): string {
  const localAppData = process.env.LOCALAPPDATA
  const appFolder = process.env.MEETSUM_DATA_DIR
  if (appFolder) return appFolder
  if (process.platform === 'win32' && localAppData) {
    return join(localAppData, 'MeetingSummarizer')
  }
  return join(app.getPath('appData'), 'MeetingSummarizer')
}
