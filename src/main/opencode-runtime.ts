import { existsSync } from 'node:fs'
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { OPENCODE_FREE_MODELS, type DownloadProgress, type OpenCodeModelInfo, type OpenCodeRuntimeStatus } from '../shared/types'
import { extractZip, findFile } from './archive'
import { downloadFile } from './download'
import { Errors, UserFacingError } from './errors'
import type { AppPaths } from './paths'
import { runProcess } from './process'

/**
 * Pinned OpenCode distribution.
 *
 * We fetch the official Windows x64 archive (a single self-contained
 * `opencode.exe`) and verify it against the release's published checksum, then
 * keep it in the per-user runtime directory. No global install or PATH changes
 * are required.
 */
export const OPENCODE_RELEASE = {
  version: 'v2.5.0',
  url: 'https://github.com/anomalyco/opencode/releases/download/v2.5.0/opencode-windows-x64.zip',
  sha256: 'fd11c8b03af5d443ffea1173b4e991e91aedafcc34005d2580cc51fbe1a35ed6',
  size: 135308214
}

export type RuntimeReporter = (event: { message: string; detail?: DownloadProgress }) => void

/**
 * Free models known to be offered by OpenCode's hosted provider. Used as a
 * fallback when the CLI cannot enumerate its own catalogue (for example when
 * offline). The runtime's own list always takes precedence.
 */
function freeModelLabel(modelId: string): string {
  return modelId
    .replace(/-free$/i, '')
    .split('-')
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ')
}

export class OpenCodeRuntime {
  constructor(private readonly paths: AppPaths) {}

  get executablePath(): string {
    return join(this.paths.opencodeDir, 'opencode.exe')
  }

  isInstalled(): boolean {
    return existsSync(this.executablePath)
  }

  /** Environment for every CLI invocation (stable config + telemetry off). */
  private environment(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      OPENCODE_DISABLE_AUTOUPDATE: '1',
      OPENCODE_DISABLE_TELEMETRY: '1',
      OPENCODE_DISABLE_TERMINAL_TITLE: '1'
    }
    // Do not leak Electron's own variables into the CLI runtime.
    delete env.ELECTRON_RUN_AS_NODE
    return env
  }

  async ensureInstalled(report: RuntimeReporter, signal?: AbortSignal): Promise<void> {
    if (this.isInstalled()) return

    report({ message: 'Downloading the OpenCode runtime...' })
    const zipPath = join(this.paths.cacheDir, `opencode-${OPENCODE_RELEASE.version}.zip`)

    await downloadFile({
      url: OPENCODE_RELEASE.url,
      destination: zipPath,
      sha256: OPENCODE_RELEASE.sha256,
      expectedSize: OPENCODE_RELEASE.size,
      signal,
      onProgress: (detail) => report({ message: 'Downloading the OpenCode runtime...', detail })
    })

    report({ message: 'Installing the OpenCode runtime...' })
    const staging = join(this.paths.tempDir, `opencode-install-${Date.now()}`)
    try {
      await extractZip(zipPath, staging)
      const exe = await findFile(staging, (name) => name.toLowerCase() === 'opencode.exe')
      if (!exe) {
        throw new UserFacingError('OPENCODE_INSTALL_FAILED', 'The OpenCode archive was not valid.', {
          detail: 'opencode.exe was not found in the downloaded archive.'
        })
      }
      await rm(this.paths.opencodeDir, { recursive: true, force: true })
      await mkdir(this.paths.opencodeDir, { recursive: true })
      await copyFile(exe, this.executablePath)
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined)
      await rm(zipPath, { force: true }).catch(() => undefined)
    }

    const version = await this.getVersion()
    if (!version) {
      await rm(this.executablePath, { force: true }).catch(() => undefined)
      throw Errors.opencodeInitFailed('opencode.exe did not report a version.')
    }
    report({ message: `OpenCode ${version} installed.` })
  }

  async getVersion(): Promise<string | null> {
    if (!this.isInstalled()) return null
    const result = await runProcess(this.executablePath, ['--version'], {
      env: this.environment(),
      timeoutMs: 45_000
    })
    if (result.code !== 0 && !result.stdout) return null
    const match = /(\d+\.\d+\.\d+)/.exec(`${result.stdout}\n${result.stderr}`)
    return match ? match[1] : result.stdout.trim() || null
  }

  async status(): Promise<OpenCodeRuntimeStatus> {
    if (!this.isInstalled()) {
      return {
        state: 'missing',
        configured: false,
        providerCount: 0,
        message: 'The managed OpenCode runtime is not installed.'
      }
    }
    const version = (await this.getVersion()) ?? undefined
    if (!version) {
      return {
        state: 'missing',
        configured: false,
        providerCount: 0,
        message: 'The OpenCode runtime is present but failed to start.',
        path: this.executablePath
      }
    }
    const auth = await this.checkAuth()
    return {
      state: 'present',
      version,
      path: this.executablePath,
      configured: auth.configured,
      providerCount: auth.providers.length,
      message: auth.configured
        ? `${auth.providers.length} AI provider${auth.providers.length === 1 ? '' : 's'} connected.`
        : "No account connected. OpenCode's built-in free models can still write summaries."
    }
  }

  /** Reads the provider list; environment-only setups are also detected via models. */
  async checkAuth(): Promise<{ configured: boolean; providers: string[] }> {
    if (!this.isInstalled()) return { configured: false, providers: [] }
    const providers: string[] = []

    const exportResult = await runProcess(this.executablePath, ['auth', 'export'], {
      env: this.environment(),
      timeoutMs: 45_000
    }).catch(() => null)

    if (exportResult && exportResult.code === 0) {
      try {
        const parsed = JSON.parse(exportResult.stdout) as unknown
        const list = Array.isArray(parsed) ? parsed : []
        for (const item of list) {
          const record = item as Record<string, unknown>
          const id = record.integrationID ?? record.providerID ?? record.id
          if (typeof id === 'string' && id && !providers.includes(id)) providers.push(id)
        }
      } catch {
        /* fall through to the textual check */
      }
    }

    if (providers.length === 0) {
      const listResult = await runProcess(this.executablePath, ['auth', 'list'], {
        env: this.environment(),
        timeoutMs: 45_000
      }).catch(() => null)
      if (listResult && listResult.code === 0) {
        for (const line of listResult.stdout.split(/\r?\n/)) {
          const trimmed = line.trim()
          if (!trimmed || /^DESCRIPTION|^USAGE|^FLAGS|^SUBCOMMANDS|^GLOBAL/i.test(trimmed)) continue
          const words = trimmed.split(/\s{2,}/)
          if (words.length >= 2) providers.push(words[0])
        }
      }
    }

    if (providers.length === 0) {
      // Environment variables can configure providers without stored credentials.
      const models = await runProcess(this.executablePath, ['models'], {
        env: this.environment(),
        timeoutMs: 60_000
      }).catch(() => null)
      if (models && models.code === 0 && /^[a-z0-9_.-]+\/.+/im.test(models.stdout)) {
        const found = new Set<string>()
        for (const line of models.stdout.split(/\r?\n/)) {
          const match = /^([a-z0-9_.-]+)\/./i.exec(line.trim())
          if (match) found.add(match[1])
        }
        providers.push(...found)
      }
    }

    return { configured: providers.length > 0, providers: [...new Set(providers)] }
  }

  /** Free models bundled with OpenCode's own provider, for the settings dropdown. */
  async listFreeModels(): Promise<OpenCodeModelInfo[]> {
    if (!this.isInstalled()) return []

    const result = await runProcess(this.executablePath, ['models'], {
      env: this.environment(),
      timeoutMs: 60_000
    }).catch(() => null)

    const ids = new Set<string>()
    if (result && result.code === 0) {
      for (const rawLine of result.stdout.split(/\r?\n/)) {
        const line = rawLine.replace(/\u001b\[[0-9;]*m/g, '').trim()
        const match = /^opencode\/([a-z0-9_.-]+)(?:\s|$)/i.exec(line)
        const modelId = match?.[1]
        if (!modelId) continue
        // OpenCode marks hosted free models with a "-free" suffix (plus Big Pickle).
        if (!(modelId === 'big-pickle' || modelId.endsWith('-free'))) continue
        // Jev is a decision model, not a text generator.
        if (/^jev(?:-|$)/i.test(modelId)) continue
        ids.add(modelId)
      }
    }

    if (ids.size === 0) {
      return OPENCODE_FREE_MODELS
    }

    return [...ids]
      .sort((a, b) => (a === 'big-pickle' ? -1 : b === 'big-pickle' ? 1 : a.localeCompare(b)))
      .map((id) => {
        const known = OPENCODE_FREE_MODELS.find((model) => model.id === `opencode/${id}`)
        return { id: `opencode/${id}`, label: known?.label ?? freeModelLabel(id) }
      })
  }

  /**
   * Writes and launches a small helper that opens a visible console running
   * `opencode auth login`, so the user can configure a provider interactively
   * without installing OpenCode globally.
   */
  async launchAuthSetup(): Promise<void> {
    if (!this.isInstalled()) throw Errors.opencodeMissing()
    const scriptPath = join(this.paths.baseDir, 'configure-opencode.cmd')
    const script = [
      '@echo off',
      'title OpenCode provider setup',
      'echo.',
      'echo   OpenCode provider setup',
      'echo   -----------------------',
      'echo   Follow the prompts to sign in to an AI provider.',
      'echo   When finished, close this window and return to Meeting Summarizer.',
      'echo.',
      `"${this.executablePath}" auth login`,
      'echo.',
      'pause'
    ].join('\r\n')
    await writeFile(scriptPath, script, 'utf8')
    const { shell } = await import('electron')
    await shell.openPath(scriptPath)
  }

  /** Removes the runtime binary and its cache artefacts. */
  async removeAll(): Promise<void> {
    await rm(this.paths.opencodeDir, { recursive: true, force: true }).catch(() => undefined)
    await rm(join(this.paths.cacheDir, `opencode-${OPENCODE_RELEASE.version}.zip`), { force: true }).catch(() => undefined)
  }
}
