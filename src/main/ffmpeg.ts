import { app } from 'electron'
import { existsSync } from 'node:fs'
import { open, rename, rm, stat } from 'node:fs/promises'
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
 * installed app carries it (no global FFmpeg required).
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
    hint: 'Reinstall the application. FFmpeg is bundled with the installer.'
  })
}

export interface AudioInfo {
  path: string
  channels: number
  sampleRate: number
  /** Duration reported by the extracted audio, ms */
  durationMs: number
  /**
   * Offset (ms) of the audio stream start relative to the container timeline.
   * Added to transcript timestamps so they line up with video playback when the
   * source audio stream does not start at time 0.
   */
  startOffsetMs: number
  /**
   * Leading silence skipped before transcription (ms). Whisper was started at
   * this offset to avoid hallucinations on silent intros; timestamps are shifted
   * by this amount as well.
   */
  leadingSilenceMs: number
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

  // Detect an audio-stream start offset (common when audio doesn't start at 0:00).
  // We keep this separate from extraction so a probe failure never blocks transcription.
  const startOffsetMs = await detectAudioStartOffsetMs(ffmpeg, options.videoPath)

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

  let header = await readWavHeader(options.outputPath)
  let leadingSilenceMs = await detectLeadingSilenceMs(ffmpeg, options.outputPath)
  if (leadingSilenceMs > 0) {
    const trimmed = await trimAudioStart(ffmpeg, options.outputPath, leadingSilenceMs)
    if (trimmed) {
      // Duration changed after trim; refresh header.
      header = await readWavHeader(options.outputPath)
    } else {
      // If trimming fails, don't lie about the offset.
      leadingSilenceMs = 0
    }
  }
  options.onProgress?.(100)
  return { path: options.outputPath, startOffsetMs, leadingSilenceMs, ...header }
}

/**
 * Detects the selected audio stream's start_time (seconds) relative to the
 * container timeline. When audio begins after video (common with meeting
 * recordings), whisper timestamps start at 0 for the extracted audio, so we
 * shift them by this offset to align with the video.
 *
 * Uses `ffmpeg -i` metadata (bundled) rather than ffprobe to avoid extra deps.
 */
async function detectAudioStartOffsetMs(ffmpeg: string, videoPath: string): Promise<number> {
  try {
    const result = await runProcess(ffmpeg, ['-hide_banner', '-i', videoPath], {
      timeoutMs: 30_000
    })
    const text = `${result.stdout}\n${result.stderr}`

    // Prefer the start_time on the first audio stream line.
    // Example: "Stream #0:1(und): Audio: aac (LC), 48000 Hz, stereo, fltp, start 20.020000, ..."
    const audioLine = text.match(/Stream\s+#\S+.*?Audio:.*$/mi)?.[0]
    const lineToScan = audioLine ?? text

    // "start 20.020000" or "start_time: 20.020000"
    const match = lineToScan.match(/\bstart(?:_time)?[=:\s]+(-?\d+(?:\.\d+)?)/i)
    if (!match) return 0
    const seconds = Number(match[1])
    if (!Number.isFinite(seconds) || seconds <= 0.05) return 0
    // Guard against bogus values (e.g. container weirdness) that would ruin sync.
    if (seconds > 12 * 60 * 60) return 0
    return Math.round(seconds * 1000)
  } catch {
    return 0
  }
}

/**
 * Detects a long leading silence in the extracted audio so we can skip it during
 * transcription. This prevents Whisper hallucinations on silent intros (a common
 * cause of "phantom" early transcript text and apparent timestamp drift).
 *
 * Conservative by design: only skips when silence is clearly long, and keeps
 * padding so we don't clip the first spoken word.
 */
async function detectLeadingSilenceMs(ffmpeg: string, audioPath: string): Promise<number> {
  try {
    const result = await runProcess(
      ffmpeg,
      [
        '-hide_banner',
        '-nostdin',
        '-i', audioPath,
        '-af', 'silencedetect=noise=-30dB:d=1',
        '-f', 'null',
        '-'
      ],
      { timeoutMs: 10 * 60 * 1000 }
    )
    const text = `${result.stdout}\n${result.stderr}`

    // We only care about silence that starts at (or essentially at) the beginning.
    const startMatch = text.match(/silence_start:\s*(-?\d+(?:\.\d+)?)/i)
    if (!startMatch) return 0
    const startSeconds = Number(startMatch[1])
    if (!Number.isFinite(startSeconds) || startSeconds > 1) return 0

    const endMatch = text.match(/silence_end:\s*(\d+(?:\.\d+)?)/i)
    if (!endMatch) return 0
    const endSeconds = Number(endMatch[1])
    if (!Number.isFinite(endSeconds) || endSeconds < 3) return 0

    // Keep a small safety margin before the detected end of silence.
    const skipSeconds = Math.max(0, endSeconds - 0.5)
    // Cap to avoid pathological skips.
    if (skipSeconds > 6 * 60 * 60) return 0
    return Math.round(skipSeconds * 1000)
  } catch {
    return 0
  }
}

/**
 * Trims leading audio so Whisper never "hears" long silent intros (which can
 * trigger hallucinated text like "Thank you."). The trimmed amount is added
 * back to transcript timestamps.
 */
async function trimAudioStart(ffmpeg: string, audioPath: string, skipMs: number): Promise<boolean> {
  if (!Number.isFinite(skipMs) || skipMs <= 0) return false
  const seconds = (skipMs / 1000).toFixed(3)
  const tmpPath = audioPath.replace(/\.wav$/i, '.trim.wav')
  try {
    const result = await runProcess(
      ffmpeg,
      [
        '-hide_banner',
        '-nostdin',
        '-y',
        '-ss', seconds,
        '-i', audioPath,
        '-acodec', 'pcm_s16le',
        '-ar', '16000',
        tmpPath
      ],
      { timeoutMs: 30 * 60 * 1000 }
    )
    if (result.cancelled || result.code !== 0) {
      await rmSafe(tmpPath)
      return false
    }
    const info = await stat(tmpPath).catch(() => null)
    if (!info || info.size === 0) {
      await rmSafe(tmpPath)
      return false
    }
    // Replace original with trimmed version.
    await rmSafe(audioPath)
    await rename(tmpPath, audioPath)
    return true
  } catch {
    await rmSafe(tmpPath)
    return false
  }
}

async function rmSafe(path: string): Promise<void> {
  try {
    await rm(path, { force: true })
  } catch {
    // ignore
  }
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
