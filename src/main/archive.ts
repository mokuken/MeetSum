import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { runProcess } from './process'
import { UserFacingError } from './errors'

/**
 * Extracts a `.zip` archive using PowerShell's built-in Expand-Archive.
 * Windows 10/11 ship PowerShell 5.1, so this works on a clean installation
 * without bundling an extraction library or external tools.
 */
export async function extractZip(zipPath: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true })

  const script = [
    '$ErrorActionPreference = "Stop"',
    `Expand-Archive -LiteralPath '${escapePowerShell(zipPath)}' -DestinationPath '${escapePowerShell(destination)}' -Force`
  ].join('; ')

  const result = await runProcess(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { timeoutMs: 10 * 60 * 1000 }
  )

  if (result.code !== 0) {
    throw new UserFacingError('EXTRACTION_FAILED', 'Could not extract the downloaded archive.', {
      detail: result.stderr || result.stdout,
      hint: 'Verify the download completed, then retry. You can also delete the runtime from Settings and set it up again.'
    })
  }
}

function escapePowerShell(value: string): string {
  return value.replace(/'/g, "''")
}

/**
 * Moves the contents of a directory into another directory. Used to lift the
 * `Release/` folder out of whisper.cpp's Windows zip into a flat runtime dir.
 */
export async function moveDirectoryContents(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true })
  const entries = await readdir(from, { withFileTypes: true })
  for (const entry of entries) {
    const source = join(from, entry.name)
    const target = join(to, entry.name)
    await rm(target, { recursive: true, force: true }).catch(() => undefined)
    try {
      await rename(source, target)
    } catch {
      const { cp } = await import('node:fs/promises')
      await cp(source, target, { recursive: true })
    }
  }
}

/** Finds the first file matching a predicate below `dir` (breadth-limited). */
export async function findFile(
  dir: string,
  predicate: (name: string) => boolean,
  maxDepth = 3
): Promise<string | null> {
  const queue: { path: string; depth: number }[] = [{ path: dir, depth: 0 }]
  while (queue.length > 0) {
    const current = queue.shift()!
    let entries
    try {
      entries = await readdir(current.path, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = join(current.path, entry.name)
      if (entry.isFile() && predicate(entry.name)) return full
      if (entry.isDirectory() && current.depth < maxDepth) {
        queue.push({ path: full, depth: current.depth + 1 })
      }
    }
  }
  return null
}

export { basename }
