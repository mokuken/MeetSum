import { readFile, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { cpus } from 'node:os'
import type { AppSettings, DownloadProgress, TranscribeProgress, Transcript, TranscriptSegment } from '../shared/types'
import { getWhisperModel } from '../shared/types'
import { Errors, UserFacingError } from './errors'
import { extractAudio } from './ffmpeg'
import type { AppPaths } from './paths'
import { runProcess } from './process'
import { getWhisperEngine, type WhisperEngine } from './whisper'

interface WhisperJson {
  result?: { language?: string }
  transcription?: {
    timestamps?: { from?: string; to?: string }
    offsets?: { from?: number; to?: number }
    text?: string
    speaker?: string
  }[]
}

export interface TranscriptionRequest {
  videoPath: string
  videoDurationMs: number
  settings: AppSettings
}

export interface TranscriptionResult {
  transcript: Transcript
  /** Diagnostics surfaced in the UI (for example "stereo separation unavailable") */
  notes: string[]
}

/**
 * Orchestrates the transcription pipeline:
 *   audio extraction (FFmpeg) -> whisper.cpp -> normalised transcript JSON.
 *
 * The original video is never modified. All intermediate files live in a
 * per-job scratch directory that is always removed afterwards.
 */
export class TranscriptionService {
  constructor(
    private readonly paths: AppPaths,
    private readonly whisper: WhisperEngine
  ) {}

  async run(
    request: TranscriptionRequest,
    onProgress: (progress: TranscribeProgress) => void,
    signal: AbortSignal
  ): Promise<TranscriptionResult> {
    const notes: string[] = []
    const model = getWhisperModel(request.settings.modelId)
    const device = request.settings.transcriptionDevice ?? 'cpu'
    const engine = getWhisperEngine(device)
    const jobDir = this.paths.newJobDir('transcribe')
    const audioPath = join(jobDir, 'audio.wav')
    const jsonBase = join(jobDir, 'transcript')
    const jsonPath = `${jsonBase}.json`

    const report = (stage: TranscribeProgress['stage'], percent: number, message: string, detail?: DownloadProgress): void => {
      onProgress({ stage, percent, message, detail })
    }

    try {
      report('preparing', 2, 'Preparing recording...')

      await this.whisper.ensureEngine((event) => {
        report('downloading-engine', event.detail?.percent ?? -1, event.message, event.detail)
      }, device, signal)

      await this.whisper.ensureModel(request.settings.modelId, (event) => {
        report('downloading-model', event.detail?.percent ?? -1, event.message, event.detail)
      }, signal)

      if (signal.aborted) throw Errors.cancelled('Transcription cancelled.')

      report('extracting', 0, 'Extracting audio...')
      const audio = await extractAudio({
        videoPath: request.videoPath,
        outputPath: audioPath,
        durationMs: request.videoDurationMs,
        signal,
        onProgress: (percent) => report('extracting', percent, 'Extracting audio...', undefined)
      })

      if (signal.aborted) throw Errors.cancelled('Transcription cancelled.')
      if (audio.durationMs <= 0 && request.videoDurationMs <= 0) {
        throw Errors.audioHasNoSound()
      }

      const useDiarization = request.settings.speakerDiarization && audio.channels >= 2
      if (request.settings.speakerDiarization && audio.channels < 2) {
        notes.push('This recording has a single audio channel, so speakers could not be separated.')
      }

      report('transcribing', 0, `Transcribing with ${model.label} (${engine.label})...`)

      let lastTranscribePercent = 0

      const args = [
        '-m', this.whisper.modelPath(request.settings.modelId),
        '-f', audioPath,
        '-oj',
        '-of', jsonBase,
        '-pp',
        '-np',
        '--language', normaliseLanguage(request.settings.language),
        '-t', String(recommendedThreads())
      ]
      if (useDiarization) args.push('-di')

      const env = { ...process.env }
      if (device === 'gpu' && request.settings.vulkanDevice && request.settings.vulkanDevice !== 'auto') {
        env.GGML_VK_VISIBLE_DEVICES = request.settings.vulkanDevice
      }

      const result = await runProcess(this.whisper.cliPath(device), args, {
        timeoutMs: 8 * 60 * 60 * 1000,
        signal,
        env,
        onStderr: (chunk) => {
          const match = /progress\s*=\s*(\d+)%/.exec(chunk)
          if (match) {
            const percent = Number(match[1])
            if (percent !== lastTranscribePercent) {
              lastTranscribePercent = percent
              report('transcribing', percent, `Transcribing with ${model.label} (${engine.label})...`)
            }
          }
        }
      })

      if (result.cancelled) throw Errors.cancelled('Transcription cancelled.')
      if (result.code !== 0 && !/progress\s*=\s*100%/.test(result.stderr)) {
        const combined = `${result.stderr}\n${result.stdout}`.trim()
        const detail = [`exit code: ${String(result.code)}`, combined].filter(Boolean).join('\n').slice(-2000)
        if (/failed to load model|model.*corrupt|invalid model/i.test(combined)) {
          await rm(this.whisper.modelPath(request.settings.modelId), { force: true }).catch(() => undefined)
          throw new UserFacingError('MODEL_CORRUPT', 'The transcription model file appears to be corrupted.', {
            detail,
            hint: 'It has been removed. Try transcribing again to download a fresh copy.'
          })
        }
        if (/out of memory|failed to allocate|bad_alloc/i.test(combined)) {
          throw Errors.insufficientResources(detail)
        }
        if (device === 'gpu') {
          throw new UserFacingError('TRANSCRIPTION_GPU_FAILED', 'GPU (Vulkan) transcription failed on this machine.', {
            detail,
            hint: 'Make sure a Vulkan-capable GPU and up-to-date graphics drivers are installed. On laptops with multiple GPUs, open Settings and pick the Vulkan device (e.g. 1 for the NVIDIA GPU), or switch Transcription device to CPU.'
          })
        }
        throw Errors.transcriptionFailed(detail)
      }

      report('processing', 99, 'Processing transcript...')

      const fileInfo = await stat(jsonPath).catch(() => null)
      if (!fileInfo || fileInfo.size === 0) {
        throw new UserFacingError('TRANSCRIPT_FILE_MISSING', 'The transcription engine did not produce a transcript file.', {
          detail: jsonPath,
          hint: 'Try again with a smaller model.'
        })
      }

      const raw = JSON.parse(await readFile(jsonPath, 'utf8')) as WhisperJson
      const segments = normaliseSegments(raw)
      if (segments.length === 0) throw Errors.transcriptionEmpty()

      const language = raw.result?.language || (request.settings.language === 'auto' ? 'unknown' : request.settings.language)

      if (useDiarization) {
        const speakers = new Set(segments.map((s) => s.speaker).filter(Boolean))
        notes.push(
          speakers.size > 1
            ? `Stereo separation detected ${speakers.size} speakers.`
            : 'Stereo channels were analysed but no distinct speakers were detected.'
        )
      }

      const transcript: Transcript = {
        segments,
        language,
        modelId: model.id,
        createdAt: new Date().toISOString()
      }

      report('done', 100, 'Transcription completed.')
      return { transcript, notes }
    } finally {
      // Always clean the scratch directory; the original video is untouched.
      await rm(jobDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

export function normaliseSegments(raw: WhisperJson): TranscriptSegment[] {
  const items = raw.transcription ?? []
  const segments: TranscriptSegment[] = []
  items.forEach((item, index) => {
    const text = (item.text ?? '').replace(/\s+/g, ' ').trim()
    if (!text) return
    const startMs = Math.max(0, item.offsets?.from ?? 0)
    const endMs = Math.max(startMs, item.offsets?.to ?? startMs)
    const speaker = normaliseSpeaker(item.speaker)
    segments.push({
      id: index + 1,
      startMs,
      endMs,
      text,
      speaker
    })
  })
  return segments
}

function normaliseSpeaker(speaker?: string): string | undefined {
  if (!speaker) return undefined
  const trimmed = speaker.trim()
  if (!trimmed) return undefined
  const match = /^(?:speaker|spk)[\s_-]*(\d+)$/i.exec(trimmed)
  if (match) return `Speaker ${Number(match[1]) + 1}`
  return trimmed
}

function normaliseLanguage(language: string): string {
  if (!language || language === 'auto') return 'auto'
  return language
}

export function recommendedThreads(): number {
  try {
    const logical = cpus().length
    return Math.max(2, Math.min(8, Math.floor(logical * 0.75)))
  } catch {
    return 4
  }
}

export function transcriptToPlainText(transcript: Transcript, options?: { includeSpeakers?: boolean }): string {
  return transcript.segments
    .map((segment) => {
      const stamp = formatTimestamp(segment.startMs)
      const speaker = options?.includeSpeakers !== false && segment.speaker ? ` ${segment.speaker}:` : ''
      return `[${stamp}]${speaker} ${segment.text}`
    })
    .join('\n')
}

export function formatTimestamp(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number): string => String(value).padStart(2, '0')
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

export function transcriptToSrt(transcript: Transcript): string {
  const pad = (value: number, size = 2): string => String(value).padStart(size, '0')
  const stamp = (ms: number): string => {
    const total = Math.max(0, Math.round(ms))
    const hours = Math.floor(total / 3_600_000)
    const minutes = Math.floor((total % 3_600_000) / 60_000)
    const seconds = Math.floor((total % 60_000) / 1000)
    const millis = total % 1000
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`
  }
  return transcript.segments
    .map((segment, index) => {
      const speaker = segment.speaker ? ` (${segment.speaker})` : ''
      return `${index + 1}\n${stamp(segment.startMs)} --> ${stamp(segment.endMs)}\n${segment.text}${speaker}\n`
    })
    .join('\n')
}

export function deriveTranscriptFileName(videoPath: string): string {
  const name = basename(videoPath)
  const dot = name.lastIndexOf('.')
  return (dot > 0 ? name.slice(0, dot) : name) + ' - transcript'
}
