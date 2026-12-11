import type { Transcript } from './types'

/** Formats a byte count for display (B/KB/MB/GB). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** exponent
  return `${value.toFixed(value >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`
}

/** Formats a millisecond offset as `mm:ss`, or `hh:mm:ss` when over an hour. */
export function formatTimestamp(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number): string => String(value).padStart(2, '0')
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

/** Formats a transcript as timestamped plain text. */
export function transcriptToPlainText(
  transcript: Transcript,
  options?: { includeSpeakers?: boolean }
): string {
  return transcript.segments
    .map((segment) => {
      const stamp = formatTimestamp(segment.startMs)
      const speaker =
        options?.includeSpeakers !== false && segment.speaker ? ` ${segment.speaker}:` : ''
      return `[${stamp}]${speaker} ${segment.text}`
    })
    .join('\n')
}

/** Formats a transcript as SubRip subtitles. */
export function transcriptToSrt(transcript: Transcript): string {
  const pad = (value: number, size = 2): string => String(value).padStart(size, '0')
  const stamp = (ms: number): string => {
    const total = Math.max(0, Math.round(ms))
    const hours = Math.floor(total / 3_600_000)
    const minutes = Math.floor((total % 3_600_000) / 60_000)
    const seconds = Math.floor((total % 60_000) / 1000)
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(total % 1000, 3)}`
  }
  return transcript.segments
    .map((segment, index) => {
      const speaker = segment.speaker ? ` (${segment.speaker})` : ''
      return `${index + 1}\n${stamp(segment.startMs)} --> ${stamp(segment.endMs)}\n${segment.text}${speaker}\n`
    })
    .join('\n')
}
