import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Recursively sums file sizes below a directory (0 when it does not exist). */
export async function directorySize(dir: string): Promise<number> {
  let total = 0
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      total += await directorySize(full)
    } else if (entry.isFile()) {
      total += (await stat(full).catch(() => ({ size: 0 }))).size
    }
  }
  return total
}

/** Removes every child of a directory but keeps the directory itself. */
export async function emptyDirectory(dir: string): Promise<void> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    await rm(join(dir, entry.name), { recursive: true, force: true }).catch(() => undefined)
  }
}
