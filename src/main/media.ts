import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, normalize } from 'node:path'
import { Readable } from 'node:stream'

const MEDIA_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
  '.wmv': 'video/x-ms-wmv',
  '.flv': 'video/x-flv',
  '.ts': 'video/mp2t'
}

const MEDIA_EXTENSIONS = /\.(mp4|mkv|mov|webm|avi|m4v|mpeg|mpg|wmv|flv|ts)$/i

/**
 * Serves a local video for the `meetsum-media` protocol.
 *
 * Chromium's media element needs HTTP byte-range support to seek; `net.fetch`
 * on a `file://` URL ignores `Range` and never advertises `Accept-Ranges`, which
 * makes the player non-seekable (slider and transcript timestamps snap to 0).
 * So we implement ranges ourselves and stream the requested slice from disk.
 */
export async function handleMediaRequest(
  request: Request,
  isAllowed: (filePath: string) => boolean = () => false
): Promise<Response> {
  try {
    const url = new URL(request.url)
    const raw = decodeURIComponent(url.pathname)
    // `meetsum-media://local/C:/path/to/video.mp4`
    const filePath = normalize(raw.replace(/^\/+/, ''))
    if (!MEDIA_EXTENSIONS.test(filePath)) {
      return new Response('Unsupported media type', { status: 403 })
    }
    if (!isAllowed(filePath)) {
      return new Response('Forbidden', { status: 403 })
    }

    const info = await stat(filePath).catch(() => null)
    if (!info || !info.isFile()) {
      return new Response('Media file not found', { status: 404 })
    }

    const size = info.size
    const type = MEDIA_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
    const range = parseRange(request.headers.get('range'), size)

    if (range === 'invalid') {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes' }
      })
    }

    const headers: Record<string, string> = {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    }

    if (!range) {
      headers['Content-Length'] = String(size)
      if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
      return new Response(streamSlice(filePath, 0, size - 1), { status: 200, headers })
    }

    const { start, end } = range
    headers['Content-Length'] = String(end - start + 1)
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    if (request.method === 'HEAD') return new Response(null, { status: 206, headers })
    return new Response(streamSlice(filePath, start, end), { status: 206, headers })
  } catch (error) {
    return new Response(`Bad media request: ${String(error)}`, { status: 400 })
  }
}

function streamSlice(path: string, start: number, end: number): ReadableStream<Uint8Array> {
  const stream = createReadStream(path, { start, end })
  return Readable.toWeb(stream) as ReadableStream<Uint8Array>
}

function parseRange(
  header: string | null,
  size: number
): { start: number; end: number } | null | 'invalid' {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return 'invalid'

  const [, startText, endText] = match
  if (startText === '' && endText === '') return 'invalid'

  let start: number
  let end: number

  if (startText === '') {
    // Suffix range: the final N bytes.
    const suffix = Number(endText)
    if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid'
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(startText)
    end = endText === '' ? size - 1 : Number(endText)
  }

  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'invalid'
  if (start > end || start >= size) return 'invalid'
  end = Math.min(end, size - 1)
  return { start, end }
}
