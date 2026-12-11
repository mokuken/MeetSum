import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { VideoInfo } from '@shared/types'
import {
  FilmIcon,
  FullscreenIcon,
  MuteIcon,
  PauseIcon,
  PlayIcon,
  UploadIcon,
  VideoIcon,
  VolumeIcon
} from './Icons'
import { IconButton } from './ui'
import { formatBytes, formatTime } from '../lib/format'

export interface VideoHandle {
  seek(ms: number): void
  play(): void
  toggle(): void
  currentTimeMs(): number
}

interface VideoPanelProps {
  video: VideoInfo | null
  mediaUrl: string | null
  onPick(): void
  onDuration(ms: number): void
  onTime(ms: number): void
  onDropPath?(path: string): void
  onPlaybackChange?(playing: boolean): void
  onUserSeek?(ms: number): void
  disabled?: boolean
}

export const VideoPanel = forwardRef<VideoHandle, VideoPanelProps>(function VideoPanel(
  { video, mediaUrl, onPick, onDuration, onTime, onDropPath, onPlaybackChange, onUserSeek, disabled },
  ref
) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [currentMs, setCurrentMs] = useState(0)
  const [durationMs, setDurationMs] = useState(0)
  const [volume, setVolume] = useState(0.9)
  const [muted, setMuted] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [dragging, setDragging] = useState(false)

  useImperativeHandle(
    ref,
    () => ({
      seek(ms: number) {
        const el = videoRef.current
        if (!el) return
        el.currentTime = Math.max(0, ms / 1000)
        setCurrentMs(ms)
        onTime(ms)
        if (el.paused) {
          void el.play().then(() => setPlaying(true)).catch(() => undefined)
        }
      },
      play() {
        const el = videoRef.current
        if (el) void el.play().then(() => setPlaying(true)).catch(() => undefined)
      },
      toggle() {
        const el = videoRef.current
        if (!el) return
        if (el.paused) {
          void el.play().then(() => setPlaying(true)).catch(() => undefined)
        } else {
          el.pause()
          setPlaying(false)
        }
      },
      currentTimeMs() {
        return (videoRef.current?.currentTime ?? 0) * 1000
      }
    }),
    [onTime]
  )

  useEffect(() => {
    setLoadError(false)
    setCurrentMs(0)
    setDurationMs(0)
    setPlaying(false)
  }, [mediaUrl])

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    el.volume = volume
    el.muted = muted
  }, [mediaUrl, muted, volume])

  const togglePlay = useCallback(() => {
    const el = videoRef.current
    if (!el) return
    if (el.paused) {
      void el.play().then(() => setPlaying(true)).catch(() => undefined)
    } else {
      el.pause()
      setPlaying(false)
    }
  }, [])

  const handleTimeUpdate = (): void => {
    const el = videoRef.current
    if (!el) return
    const ms = el.currentTime * 1000
    setCurrentMs(ms)
    onTime(ms)
  }

  const handleLoadedMetadata = (): void => {
    const el = videoRef.current
    if (!el) return
    const ms = Number.isFinite(el.duration) ? el.duration * 1000 : 0
    setDurationMs(ms)
    onDuration(Math.round(ms))
  }

  const toggleFullscreen = (): void => {
    const target = containerRef.current
    if (!target) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void target.requestFullscreen().catch(() => undefined)
    }
  }

  const handleDrop = (event: React.DragEvent): void => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (!file || !onDropPath) return
    const path = window.meetsum.getPathForFile(file)
    if (path) onDropPath(path)
  }

  const progress = durationMs > 0 ? (currentMs / durationMs) * 100 : 0

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-xl border border-ink-700/70 bg-ink-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)]">
      <header className="flex items-center justify-between gap-3 border-b border-ink-700/60 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-ink-700 bg-ink-850 text-ink-400">
            <VideoIcon className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-medium tracking-[-0.005em] text-ink-100">
              {video ? video.name : 'Meeting recording'}
            </p>
            <p className="truncate text-[10.5px] text-ink-500">
              {video
                ? [video.extension.toUpperCase(), formatBytes(video.size), durationMs > 0 ? formatTime(durationMs) : null]
                    .filter(Boolean)
                    .join('  ·  ')
                : 'MP4, MKV, MOV, WebM and more'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onPick}
          disabled={disabled}
          className="no-drag inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-ink-600/90 bg-ink-800/60 px-3 text-[11.5px] font-medium text-ink-100 transition-colors duration-150 hover:border-ink-500 hover:bg-ink-750/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <UploadIcon className="h-3.5 w-3.5" />
          {video ? 'New upload' : 'Upload video'}
        </button>
      </header>

      <div className="min-h-0 flex-1 p-4">
        <div
          ref={containerRef}
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`relative flex h-full min-h-[260px] items-center justify-center overflow-hidden rounded-lg border bg-black bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.035)_1px,transparent_0)] [background-size:24px_24px] transition-colors duration-150 ${
            dragging ? 'border-accent-500' : 'border-ink-700/70'
          }`}
        >
          {!video && (
            <div className="flex max-w-md flex-col items-center px-8 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-lg border border-ink-700 bg-ink-850 text-ink-400">
                <FilmIcon className="h-6 w-6" />
              </div>
              <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink-100">Drop a meeting recording here</h2>
              <p className="mt-2 text-[11.5px] leading-relaxed text-ink-400">
                Your recording stays on this computer. We extract the audio locally, transcribe it with Whisper and
                summarise it with OpenCode.
              </p>
              <button
                type="button"
                onClick={onPick}
                className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-paper-100 px-4 text-[12px] font-medium text-ink-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_1px_2px_rgba(0,0,0,0.45)] transition-colors duration-150 hover:bg-paper-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-400"
              >
                <UploadIcon className="h-4 w-4" />
                Browse recordings
              </button>
              <p className="mt-2.5 text-[10px] text-ink-500">or drag a file from Explorer</p>
            </div>
          )}

          {video && mediaUrl && !loadError && (
            <video
              ref={videoRef}
              src={mediaUrl}
              className="h-full w-full bg-black object-contain"
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={handleLoadedMetadata}
              onPlay={() => {
                setPlaying(true)
                onPlaybackChange?.(true)
              }}
              onPause={() => {
                setPlaying(false)
                onPlaybackChange?.(false)
              }}
              onEnded={() => {
                setPlaying(false)
                onPlaybackChange?.(false)
              }}
              onError={() => {
                const error = videoRef.current?.error
                const dev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV)
                if (dev && error) {
                  console.warn(`Media error ${error.code}: ${error.message} (${mediaUrl})`)
                }
                setLoadError(true)
              }}
              onClick={togglePlay}
            />
          )}

          {video && loadError && (
            <div className="flex max-w-sm flex-col items-center px-8 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300">
                <FilmIcon className="h-5 w-5" />
              </div>
              <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-100">Preview not supported</h3>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-400">
                This file's video codec cannot be played by the built-in player. You can still transcribe it, because
                the audio is decoded by FFmpeg.
              </p>
              <button
                type="button"
                onClick={onPick}
                className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md border border-ink-600/90 bg-ink-800/60 px-3 text-[11.5px] text-ink-100 transition-colors duration-150 hover:border-ink-500 hover:bg-ink-750/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-400"
              >
                Choose another recording
              </button>
            </div>
          )}

          {dragging && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-ink-950/80">
              <p className="rounded-lg border border-accent-500/50 bg-ink-900 px-4 py-2 text-[11.5px] text-ink-100 shadow-[0_12px_30px_-12px_rgba(0,0,0,0.8)]">
                Drop to load this recording
              </p>
            </div>
          )}
        </div>
      </div>

      {video && (
        <div className="border-t border-ink-700/60 px-4 pb-3 pt-2.5">
          <input
            type="range"
            min={0}
            max={Math.max(1, durationMs)}
            step={100}
            value={Math.min(currentMs, Math.max(1, durationMs))}
            onChange={(event) => {
              const ms = Number(event.target.value)
              const el = videoRef.current
              if (el) el.currentTime = ms / 1000
              setCurrentMs(ms)
              onTime(ms)
              onUserSeek?.(ms)
            }}
            aria-label="Seek"
            className="h-1 w-full cursor-pointer appearance-none rounded-full outline-none [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-ink-950 [&::-webkit-slider-thumb]:bg-paper-50 [&::-webkit-slider-thumb]:shadow-[0_0_0_3px_rgba(214,164,92,0.16)]"
            style={{
              background: `linear-gradient(to right, var(--color-accent-500) ${progress}%, var(--color-ink-700) ${progress}%)`
            }}
          />
          <div className="mt-2 flex items-center gap-2">
            <IconButton label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
              {playing ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
            </IconButton>
            <span className="font-mono text-[10.5px] tabular-nums text-ink-300">
              {formatTime(currentMs)} <span className="text-ink-500">/</span> {formatTime(durationMs)}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <IconButton
                label={muted ? 'Unmute' : 'Mute'}
                onClick={() => {
                  const el = videoRef.current
                  if (!el) return
                  const next = !muted
                  el.muted = next
                  setMuted(next)
                }}
              >
                {muted ? <MuteIcon className="h-4 w-4" /> : <VolumeIcon className="h-4 w-4" />}
              </IconButton>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="Volume"
                onChange={(event) => {
                  const next = Number(event.target.value)
                  setVolume(next)
                  setMuted(next === 0)
                  const el = videoRef.current
                  if (el) {
                    el.volume = next
                    el.muted = next === 0
                  }
                }}
                className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-ink-700 [&::-webkit-slider-thumb]:h-2.5 [&::-webkit-slider-thumb]:w-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ink-300"
              />
              <IconButton label="Fullscreen" onClick={toggleFullscreen}>
                <FullscreenIcon className="h-4 w-4" />
              </IconButton>
            </div>
          </div>
        </div>
      )}
    </section>
  )
})
