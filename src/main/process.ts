import { spawn, type ChildProcessByStdio } from 'node:child_process'
import type { Readable } from 'node:stream'

export interface RunOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  /** Overall timeout in milliseconds (0 = no timeout) */
  timeoutMs?: number
  /** Abort signal to cancel the child process tree */
  signal?: AbortSignal
  onStdout?: (chunk: string) => void
  onStderr?: (chunk: string) => void
  /** Maximum characters of output kept in memory */
  maxBuffer?: number
}

export interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  cancelled: boolean
}

type PipedChild = ChildProcessByStdio<null, Readable, Readable>

interface ActiveProcess {
  child: PipedChild
  kill: () => void
}

/**
 * Runs an executable without a visible console window, capturing output.
 * Uses argv arrays only (never a shell) so user-controlled data can never be
 * interpreted as a command. Cancellation terminates the full process tree.
 */
export function runProcess(exe: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  const maxBuffer = options.maxBuffer ?? 4 * 1024 * 1024

  return new Promise<RunResult>((resolve, reject) => {
    if (options.signal?.aborted) {
      resolve({ code: null, stdout: '', stderr: '', timedOut: false, cancelled: true })
      return
    }

    let child: PipedChild
    try {
      child = spawn(exe, args, {
        cwd: options.cwd,
        env: options.env ?? process.env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      }) as PipedChild
    } catch (error) {
      reject(error)
      return
    }

    const active: ActiveProcess = { child, kill: () => terminateTree(child) }
    activeProcesses.add(active)

    let stdout = ''
    let stderr = ''
    let timedOut = false
    let cancelled = false

    const onAbort = (): void => {
      cancelled = true
      active.kill()
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })

    const timer =
      options.timeoutMs && options.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true
            active.kill()
          }, options.timeoutMs)
        : null

    const append = (target: 'stdout' | 'stderr', chunk: Buffer): void => {
      const text = chunk.toString('utf8')
      if (target === 'stdout') {
        options.onStdout?.(text)
        if (stdout.length < maxBuffer) {
          stdout += text.slice(0, maxBuffer - stdout.length)
        }
      } else {
        options.onStderr?.(text)
        if (stderr.length < maxBuffer) {
          stderr += text.slice(0, maxBuffer - stderr.length)
        }
      }
    }

    child.stdout.on('data', (chunk: Buffer) => append('stdout', chunk))
    child.stderr.on('data', (chunk: Buffer) => append('stderr', chunk))

    const cleanup = (): void => {
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      activeProcesses.delete(active)
    }

    child.on('error', (error) => {
      cleanup()
      reject(error)
    })

    child.on('close', (code) => {
      cleanup()
      resolve({ code, stdout, stderr, timedOut, cancelled })
    })
  })
}

const activeProcesses = new Set<ActiveProcess>()

/**
 * Kills a process and every descendant. On Windows, whisper/opencode spawn
 * helper processes; a plain kill() can leave them behind.
 */
export function terminateTree(child: PipedChild): void {
  if (child.exitCode !== null || child.killed) return
  if (process.platform === 'win32' && child.pid) {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      }).on('error', () => {
        try {
          child.kill('SIGKILL')
        } catch {
          /* already gone */
        }
      })
      return
    } catch {
      /* fall through */
    }
  }
  try {
    child.kill('SIGKILL')
  } catch {
    /* already gone */
  }
}

/** Terminate everything still running when the app quits. */
export function killAllProcesses(): void {
  for (const active of activeProcesses) {
    try {
      active.kill()
    } catch {
      /* ignore */
    }
  }
  activeProcesses.clear()
}
