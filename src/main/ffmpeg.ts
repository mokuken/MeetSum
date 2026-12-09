import { app } from 'electron'
import { existsSync } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { join } from 'node:path'
import ffmpegStatic from 'ffmpeg-static'
import { Errors, UserFacingError } from './errors'
import { runProcess } from './process'

const VIDEO_EXTENSIONS = new Set(['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v', 'mpeg', 'mpg', 'wmv', 'flv', 'ts'])

export function isSupportedVideo(path: string): boolean {
  const ext = getExtension(path)
  return VIDEO_EXTENSIONS.has(ext)
}

export function getExtension(path: string): string {
  const dot = path.lastIndexOf('.')
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return dot > slash ? path.slice(dot + 1).toLowerCase() : ''
}

/**
 * Locates the FFmpeg binary.
 *
 * Production: copied to `resources/ffmpeg/ffmpeg.exe` at build time so the
 * portable exe carries it (no global FFmpeg required).
 * Development: the binary downloaded into node_modules by ffmpeg-static.
 */
export function resolveFfmpegPath(): string {
  const candidates: string[] = []
  if (app.isPackaged) {
    candidates.push(join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe'))
    candidates.push(join(process.resourcesPath, 'ffmpeg', 'ffmpeg'))
  } else {
    const staticPath = typeof ffmpegStatic === 'string' ? ffmpegStatic : ''
    if (staticPath) candidates.push(staticPath)
  }
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  throw new UserFacingError('FFMPEG_MISSING', 'FFmpeg is not available in this build.', {
    hint: 'Reinstall the application. FFmpeg is bundled with the portable build.'
  })
}

export interface AudioInfo {
  path: string
  channels: number
  sampleRate: number
  /** Duration reported by the extracted audio, ms */
  durationMs: number
}

export interface ExtractOptions {
  videoPath: string
  outputPath: string
  /** Duration of the source video in ms, used for progress estimation */
  durationMs: number
  signal?: AbortSignal
  onProgress?: (percent: number) => void
}

/**
 * Extracts a 16 kHz PCM WAV track. Whisper requires 16 kHz audio; we keep the
 * original channel count so whisper.cpp's stereo diarization can be used.
 */
export async function extractAudio(options: ExtractOptions): Promise<AudioInfo> {
  const ffmpeg = resolveFfmpegPath()
  const durationMs = Math.max(options.durationMs, 0)

  const args = [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-i', options.videoPath,
    '-vn', '-sn', '-dn',
    '-map', '0:a:0?',
    '-acodec', 'pcm_s16le',
    '-ar', '16000',
    '-progress', 'pipe:1',
    '-nostats',
    options.outputPath
  ]

  let lastPercent = 0
  const result = await runProcess(ffmpeg, args, {
    timeoutMs: 3 * 60 * 60 * 1000,
    signal: options.signal,
    onStdout: (chunk) => {
      const match = /out_time_ms=(\d+)/.exec(chunk)
      if (match && durationMs > 0) {
        const seconds = Number(match[1]) / 1_000_000
        const percent = Math.max(0, Math.min(99, Math.floor((seconds * 1000 * 100) / durationMs)))
        if (percent > lastPercent) {
          lastPercent = percent
          options.onProgress?.(percent)
        }
      }
    }
  })

  if (result.cancelled) throw Errors.cancelled('Audio extraction cancelled.')
  if (result.code !== 0) {
    const stderr = result.stderr
    if (/does not contain any stream|Stream map .* matches no streams|Output file .* does not contain any stream/i.test(stderr)) {
      throw Errors.audioHasNoSound()
    }
    if (/Invalid data found|moov atom not found|could not find codec/i.test(stderr)) {
      throw Errors.corruptedVideo(stderr.split('\n').slice(-8).join('\n'))
    }
    throw Errors.audioExtractionFailed(stderr.split('\n').slice(-12).join('\n'))
  }

  const info = await stat(options.outputPath).catch(() => null)
  if (!info || info.size === 0) throw Errors.audioHasNoSound()

  const header = await readWavHeader(options.outputPath)
  options.onProgress?.(100)
  return { path: options.outputPath, ...header }
}

/**
 * Reads the WAV `fmt ` chunk to learn channels/sample rate and estimates the
 * duration from the data chunk size. Avoids shipping a separate ffprobe.
 */
async function readWavHeader(path: string): Promise<{ channels: number; sampleRate: number; durationMs: number }> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(64 * 1024)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    const chunk = buffer.subarray(0, bytesRead)
    if (chunk.toString('ascii', 0, 4) !== 'RIFF' || chunk.toString('ascii', 8, 12) !== 'WAVE') {
      return { channels: 1, sampleRate: 16000, durationMs: 0 }
    }
    let offset = 12
    let channels = 1
    let sampleRate = 16000
    let bitsPerSample = 16
    let dataBytes = 0
    while (offset + 8 <= chunk.length) {
      const id = chunk.toString('ascii', offset, offset + 4)
      const size = chunk.readUInt32LE(offset + 4)
      const body = offset + 8
      if (id === 'fmt ') {
        channels = chunk.readUInt16LE(body + 2) || 1
        sampleRate = chunk.readUInt32LE(body + 4) || 16000
        bitsPerSample = chunk.readUInt16LE(body + 14) || 16
      } else if (id === 'data') {
        dataBytes = size
        break
      }
      offset = body + size + (size % 2)
    }
    const bytesPerSample = (bitsPerSample / 8) * channels
    const durationMs = bytesPerSample > 0 ? Math.round((dataBytes / (sampleRate * bytesPerSample)) * 1000) : 0
    return { channels, sampleRate, durationMs }
  } finally {
    await handle.close()
  }
}
