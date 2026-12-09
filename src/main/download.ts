import { createWriteStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { access, mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { DownloadProgress } from '../shared/types'
import { Errors, UserFacingError } from './errors'

export interface DownloadOptions {
  url: string
  destination: string
  /** Expected SHA-256 (lowercase hex) of the completed file */
  sha256?: string
  /** Expected size in bytes, used for progress reporting before/without headers */
  expectedSize?: number
  signal?: AbortSignal
  onProgress?: (progress: DownloadProgress) => void
  /** Retries for transient network errors */
  retries?: number
}

export async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  const { createReadStream } = await import('node:fs')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/**
 * Downloads a file with resume support and integrity verification.
 *
 * Partial downloads live next to the destination as `<file>.part`; on retry
 * (or after an interrupted run) the download continues via a Range request.
 * The final file only appears at `destination` once its SHA-256 matches, so a
 * crashed download can never be mistaken for a valid runtime.
 */
export async function downloadFile(options: DownloadOptions): Promise<void> {
  const { url, destination, sha256, expectedSize = 0, signal, onProgress } = options
  const retries = options.retries ?? 3
  const partPath = `${destination}.part`

  await mkdir(dirname(destination), { recursive: true })

  if (await fileExists(destination)) {
    if (!sha256 || (await sha256File(destination)) === sha256) return
    await rm(destination, { force: true })
  }

  let attempt = 0
  for (;;) {
    attempt += 1
    try {
      await downloadOnce({ url, partPath, expectedSize, signal, onProgress })
      if (!sha256) break
      onProgress?.({ received: expectedSize, total: expectedSize, percent: 99 })
      const actual = await sha256File(partPath)
      if (actual === sha256) break
      await rm(partPath, { force: true })
      throw new UserFacingError('CHECKSUM_MISMATCH', 'The downloaded file failed its integrity check.', {
        detail: `Expected ${sha256}, got ${actual}`
      })
    } catch (error) {
      if (signal?.aborted) throw Errors.cancelled('Download cancelled.')
      if (error instanceof UserFacingError) throw error
      if (attempt >= retries) {
        throw new UserFacingError('DOWNLOAD_FAILED', 'The download failed.', {
          detail: error instanceof Error ? error.message : String(error),
          hint: 'Check your internet connection, then retry. Partial downloads are resumed automatically.'
        })
      }
      await sleep(800 * attempt)
    }
  }

  await replaceFile(partPath, destination)
  if (onProgress) onProgress({ received: expectedSize, total: expectedSize, percent: 100 })
}

interface DownloadOnceOptions {
  url: string
  partPath: string
  expectedSize: number
  signal?: AbortSignal
  onProgress?: (progress: DownloadProgress) => void
}

async function downloadOnce({ url, partPath, expectedSize, signal, onProgress }: DownloadOnceOptions): Promise<void> {
  let startAt = 0
  try {
    startAt = (await stat(partPath)).size
  } catch {
    startAt = 0
  }

  const headers: Record<string, string> = { 'User-Agent': 'MeetingSummarizer/1.0 (+portable electron)' }
  if (startAt > 0) headers.Range = `bytes=${startAt}-`

  const response = await fetch(url, { headers, signal, redirect: 'follow' })
  if (!response.ok) {
    if (response.status === 416 && startAt > 0) return // already complete
    if (response.status === 403 || response.status === 404) {
      throw new UserFacingError('DOWNLOAD_UNAVAILABLE', 'The download server refused the request.', {
        detail: `HTTP ${response.status} for ${url}`,
        hint: 'The release may have moved. Update the app or configure the runtime manually.'
      })
    }
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }

  const resumed = response.status === 206
  if (startAt > 0 && !resumed) startAt = 0 // server ignored Range: start clean

  const contentLength = Number(response.headers.get('content-length') ?? 0)
  const total = contentLength > 0 ? startAt + contentLength : expectedSize
  let received = startAt

  const body = response.body
  if (!body) throw new Error('Empty response body')

  const stream = createWriteStream(partPath, { flags: resumed ? 'a' : 'w' })

  const report = (): void => {
    const percent = total > 0 ? Math.min(99, Math.floor((received / total) * 100)) : -1
    onProgress?.({ received, total, percent })
  }
  report()

  const source = Readable.fromWeb(body as import('node:stream/web').ReadableStream)
  source.on('data', (chunk: Buffer) => {
    received += chunk.length
    report()
  })

  try {
    await pipeline(source, stream, { signal })
  } catch (error) {
    // Make sure the file handle is released before a retry appends to it.
    stream.destroy()
    throw error
  }

  if (total > 0 && received < total) {
    throw new Error(`Incomplete download (${received}/${total} bytes)`)
  }
}

async function replaceFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to)
  } catch {
    // Antivirus scanners on Windows can temporarily lock freshly written files.
    await sleep(400)
    await rename(from, to)
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
