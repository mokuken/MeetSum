import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Transcript, TranscriptSegment } from '@shared/types'
import { CheckIcon, CopyIcon, DownloadIcon, LoaderIcon, SearchIcon, StopIcon, WaveIcon, XIcon } from './Icons'
import { Button } from './ui'
import { escapeRegExp, formatTime } from '../lib/format'

interface TranscriptPanelProps {
  transcript: Transcript | null
  notes: string[]
  currentMs: number
  playing: boolean
  followToken: number
  onSeek(ms: number): void
  onCopy(): Promise<void>
  onExport(kind: 'txt' | 'srt'): void
  copied: boolean
  onTranscribe(): void
  onCancel(): void
  transcribing: boolean
  canTranscribe: boolean
  progressPercent: number
}

function highlight(text: string, query: string, active: boolean): ReactNode {
  if (!query) return text
  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, 'gi'))
  return parts.map((part, index) =>
    part.toLowerCase() === query.toLowerCase() ? (
      <mark key={index} className={active ? 'search-hit search-hit-active' : 'search-hit'}>
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    )
  )
}

export function TranscriptPanel({
  transcript,
  notes,
  currentMs,
  playing,
  followToken,
  onSeek,
  onCopy,
  onExport,
  copied,
  onTranscribe,
  onCancel,
  transcribing,
  canTranscribe,
  progressPercent
}: TranscriptPanelProps) {
  const [query, setQuery] = useState('')
  const [activeMatch, setActiveMatch] = useState(0)
  const [exportOpen, setExportOpen] = useState(false)
  const [autoFollow, setAutoFollow] = useState(true)
  const listRef = useRef<HTMLDivElement | null>(null)
  const programmaticScrollRef = useRef(false)
  const programmaticScrollTimerRef = useRef<number | null>(null)

  const matches = useMemo(() => {
    if (!transcript || !query.trim()) return []
    const needle = query.trim().toLowerCase()
    return transcript.segments.filter((segment) => segment.text.toLowerCase().includes(needle)).map((s) => s.id)
  }, [transcript, query])

  const activeSegment = useMemo(() => {
    if (!transcript || transcript.segments.length === 0) return null

    const exact = transcript.segments.find((s) => currentMs >= s.startMs && currentMs < s.endMs)
    if (exact) return exact.id

    const first = transcript.segments[0]
    if (currentMs < first.startMs) return first.id

    const last = transcript.segments[transcript.segments.length - 1]
    if (currentMs >= last.endMs) return last.id

    // In a gap between segments, keep the most recent segment that started.
    for (let i = transcript.segments.length - 1; i >= 0; i--) {
      if (currentMs >= transcript.segments[i].startMs) return transcript.segments[i].id
    }

    return last.id
  }, [transcript, currentMs])

  useEffect(() => {
    return () => {
      if (programmaticScrollTimerRef.current) window.clearTimeout(programmaticScrollTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const container = listRef.current
    if (!container) return
    const clearProgrammaticScroll = (): void => {
      if (programmaticScrollTimerRef.current) {
        window.clearTimeout(programmaticScrollTimerRef.current)
        programmaticScrollTimerRef.current = null
      }
      programmaticScrollRef.current = false
    }
    const onUserScrollIntent = (): void => {
      if (!programmaticScrollRef.current) return
      clearProgrammaticScroll()
      setAutoFollow(false)
    }
    container.addEventListener('scrollend', clearProgrammaticScroll)
    container.addEventListener('wheel', onUserScrollIntent, { passive: true })
    container.addEventListener('touchstart', onUserScrollIntent, { passive: true })
    return () => {
      container.removeEventListener('scrollend', clearProgrammaticScroll)
      container.removeEventListener('wheel', onUserScrollIntent)
      container.removeEventListener('touchstart', onUserScrollIntent)
    }
  }, [transcript])

  const markProgrammaticScroll = (behavior: ScrollBehavior): void => {
    programmaticScrollRef.current = true
    if (programmaticScrollTimerRef.current) window.clearTimeout(programmaticScrollTimerRef.current)
    // Fallback in case scrollend doesn't fire; smooth scrolling can exceed 120ms.
    const fallbackMs = behavior === 'smooth' ? 800 : 150
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      programmaticScrollRef.current = false
      programmaticScrollTimerRef.current = null
    }, fallbackMs)
  }

  const scrollSegmentIntoView = (id: string | number, behavior: ScrollBehavior): void => {
    const el = document.getElementById(`segment-${id}`)
    if (!el) return
    markProgrammaticScroll(behavior)
    el.scrollIntoView({ block: 'center', behavior })
  }

  const doScrollToActive = (behavior: ScrollBehavior): void => {
    if (!activeSegment) return
    scrollSegmentIntoView(activeSegment, behavior)
  }

  // Resume playback or explicit seek/click: re-enable follow and snap to current timestamp.
  useEffect(() => {
    if (followToken === 0) return
    setAutoFollow(true)
  }, [followToken])

  useEffect(() => {
    if (!playing) return
    setAutoFollow(true)
  }, [playing])

  // Snap to current timestamp on explicit actions (seek/resume).
  useEffect(() => {
    if (followToken === 0 || !listRef.current) return
    // Defer to let activeSegment update from currentMs first.
    const id = window.requestAnimationFrame(() => {
      doScrollToActive('smooth')
    })
    return () => window.cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followToken])

  // Realtime follow during playback only.
  useEffect(() => {
    if (!playing || !autoFollow || !listRef.current) return
    doScrollToActive('smooth')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSegment, autoFollow, playing])

  if (!transcript && !transcribing) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-10 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-ink-700 bg-ink-850 text-ink-400">
          <WaveIcon className="h-5 w-5" />
        </div>
        <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-100">No transcript yet</h3>
        <p className="mt-2 max-w-xs text-[11.5px] leading-relaxed text-ink-400">
          Upload a recording, then transcribe it. Audio is processed entirely on this computer with Whisper - no upload required.
        </p>
        <Button
          className="mt-4"
          variant="primary"
          size="md"
          onClick={onTranscribe}
          disabled={!canTranscribe}
          icon={<WaveIcon className="h-4 w-4" />}
        >
          Transcribe audio
        </Button>
        {!canTranscribe && (
          <p className="mt-2 text-[10px] text-ink-500">Upload a recording first.</p>
        )}
      </div>
    )
  }

  if (!transcript) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-ink-700/60 px-4 py-2.5">
          <div className="group relative inline-flex">
            <Button
              size="sm"
              variant="secondary"
              onClick={onTranscribe}
              disabled={transcribing}
              progress={Math.max(0, progressPercent)}
              progressIndeterminate={progressPercent < 0}
            >
              <span className="inline-flex items-center gap-1.5 group-hover:invisible">
                <LoaderIcon className="h-3.5 w-3.5 animate-spin" />
                <span>{`Transcribing${progressPercent >= 0 ? ` ${progressPercent}%` : '...'}`}</span>
              </span>
            </Button>
            <button
              type="button"
              onClick={onCancel}
              className="absolute inset-0 z-10 inline-flex items-center justify-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 text-[11.5px] font-medium text-red-300 opacity-0 transition-opacity duration-150 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 group-hover:opacity-100"
            >
              <StopIcon className="h-3 w-3" />
              Cancel
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-3 py-2">
          <div className="space-y-0.5">
            {Array.from({ length: 8 }).map((_, index) => (
              <div
                key={index}
                className="flex items-start gap-3 rounded-md border-l-2 border-transparent px-3 py-2"
              >
                <div className="mt-[3px] h-2.5 w-10 shrink-0 animate-pulse rounded bg-ink-800/80" />
                <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                  <div
                    className="h-2.5 animate-pulse rounded bg-ink-850/80"
                    style={{ width: `${88 - (index % 3) * 14}%` }}
                  />
                  {index % 2 === 0 && (
                    <div
                      className="h-2.5 animate-pulse rounded bg-ink-850/60"
                      style={{ width: `${58 - (index % 3) * 10}%` }}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  const scrollToSegment = (id: string | number, behavior: ScrollBehavior = 'smooth'): void => {
    scrollSegmentIntoView(id, behavior)
  }

  const jump = (direction: 1 | -1): void => {
    if (matches.length === 0) return
    const next = (activeMatch + direction + matches.length) % matches.length
    setActiveMatch(next)
    const id = matches[next]
    scrollToSegment(id)
  }

  const handleListScroll = (): void => {
    if (programmaticScrollRef.current) return
    setAutoFollow(false)
  }

  const visibleMatches = matches.length > 0 ? new Set(matches) : null
  const activeMatchId = matches.length > 0 ? matches[Math.min(activeMatch, matches.length - 1)] : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-700/60 px-4 py-2.5">
        <div className="group relative inline-flex">
          <Button
            size="sm"
            variant="secondary"
            onClick={onTranscribe}
            disabled={transcribing || !canTranscribe}
            progress={transcribing ? Math.max(0, progressPercent) : undefined}
            progressIndeterminate={transcribing && progressPercent < 0}
          >
            <span className={transcribing ? 'inline-flex items-center gap-1.5 group-hover:invisible' : 'inline-flex items-center gap-1.5'}>
              {transcribing ? <LoaderIcon className="h-3.5 w-3.5 animate-spin" /> : <WaveIcon className="h-3.5 w-3.5" />}
              <span>{transcribing ? `Transcribing${progressPercent >= 0 ? ` ${progressPercent}%` : '...'}` : 'Re-transcribe'}</span>
            </span>
          </Button>
          {transcribing && (
            <button
              type="button"
              onClick={onCancel}
              className="absolute inset-0 z-10 inline-flex items-center justify-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 text-[11.5px] font-medium text-red-300 opacity-0 transition-opacity duration-150 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 group-hover:opacity-100"
            >
              <StopIcon className="h-3 w-3" />
              Cancel
            </button>
          )}
        </div>

        <div className="relative min-w-[150px] flex-1">
          <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-500" />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveMatch(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                jump(event.shiftKey ? -1 : 1)
              }
              if (event.key === 'Escape') setQuery('')
            }}
            placeholder="Search transcript..."
            className="h-8 w-full rounded-md border border-ink-650 bg-ink-850 pl-8 pr-16 text-[11.5px] text-ink-100 transition-colors duration-150 placeholder:text-ink-500 focus:border-accent-500/60 focus:outline-none focus:ring-2 focus:ring-accent-500/10"
          />
          {query && (
            <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
              <span className="mr-1 font-mono text-[9.5px] tabular-nums text-ink-400">
                {matches.length === 0 ? '0' : `${activeMatch + 1}/${matches.length}`}
              </span>
              <button
                type="button"
                aria-label="Previous match"
                onClick={() => jump(-1)}
                className="flex h-6 w-5 items-center justify-center rounded text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-100"
              >
                <ChevronUp />
              </button>
              <button
                type="button"
                aria-label="Next match"
                onClick={() => jump(1)}
                className="flex h-6 w-5 items-center justify-center rounded text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-100"
              >
                <ChevronDown />
              </button>
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="flex h-6 w-5 items-center justify-center rounded text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-100"
              >
                <XIcon className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void onCopy()}
            icon={copied ? <CheckIcon className="h-3.5 w-3.5 text-emerald-400" /> : <CopyIcon className="h-3.5 w-3.5" />}
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <div className="relative">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setExportOpen((open) => !open)}
              icon={<DownloadIcon className="h-3.5 w-3.5" />}
            >
              Export
            </Button>
            {exportOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setExportOpen(false)} />
                <div className="absolute right-0 top-9 z-40 w-44 overflow-hidden rounded-lg border border-ink-600 bg-ink-850 py-1 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]">
                  <MenuItem
                    label="Plain text (.txt)"
                    onClick={() => {
                      setExportOpen(false)
                      onExport('txt')
                    }}
                  />
                  <MenuItem
                    label="Subtitles (.srt)"
                    onClick={() => {
                      setExportOpen(false)
                      onExport('srt')
                    }}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div ref={listRef} onScroll={handleListScroll} className="min-h-0 flex-1 overflow-y-auto scroll-thin px-3 py-2">
        {notes.length > 0 && (
          <div className="mb-2 rounded-md border border-ink-700/70 border-l-2 border-l-accent-500/50 bg-ink-850/40 px-3 py-2 text-[10.5px] leading-relaxed text-ink-400">
            {notes.map((note, index) => (
              <p key={index}>{note}</p>
            ))}
          </div>
        )}

        {visibleMatches && matches.length === 0 ? (
          <div className="px-4 py-10 text-center text-[11.5px] text-ink-400">
            No segments match "{query.trim()}".
          </div>
        ) : (
          <ul className="space-y-0.5">
            {transcript.segments.map((segment) => (
              <SegmentRow
                key={segment.id}
                segment={segment}
                isActive={segment.id === activeSegment}
                isSearchMatch={visibleMatches?.has(segment.id) ?? false}
                isSearchActive={segment.id === activeMatchId}
                query={query.trim()}
                onSeek={onSeek}
              />
            ))}
          </ul>
        )}
      </div>

      <footer className="flex items-center justify-between border-t border-ink-700/60 px-4 py-2 text-[10px] text-ink-500">
        <span>
          {transcript.segments.length} segments · {transcript.language.toUpperCase()} · {transcript.modelId}
        </span>
        <span>Click a line to jump to that moment</span>
      </footer>
    </div>
  )
}

interface SegmentRowProps {
  segment: TranscriptSegment
  isActive: boolean
  isSearchMatch: boolean
  isSearchActive: boolean
  query: string
  onSeek(ms: number): void
}

const SegmentRow = memo(function SegmentRow({
  segment,
  isActive,
  isSearchMatch,
  isSearchActive,
  query,
  onSeek
}: SegmentRowProps) {
  return (
    <li id={`segment-${segment.id}`}>
      <button
        type="button"
        onClick={() => onSeek(segment.startMs)}
        className={`group flex w-full items-start gap-3 rounded-md border-l-2 px-3 py-2 text-left transition-colors duration-150 ${
          isActive
            ? 'border-accent-500 bg-accent-500/[0.06]'
            : isSearchActive
              ? 'border-amber-400 bg-amber-500/[0.08]'
              : isSearchMatch
                ? 'border-amber-500/50 bg-amber-500/[0.035] hover:bg-ink-850/70'
                : 'border-transparent hover:border-ink-600 hover:bg-ink-850/60'
        }`}
      >
        <span
          className={`mt-[3px] w-10 shrink-0 text-right font-mono text-[10px] tabular-nums ${
            isActive ? 'text-accent-400' : isSearchActive ? 'text-amber-300' : 'text-ink-500'
          }`}
        >
          {formatTime(segment.startMs)}
        </span>
        <span className="min-w-0 flex-1">
          {segment.speaker && (
            <span
              className={`mb-0.5 block text-[10px] font-medium ${
                isActive ? 'text-accent-400' : 'text-ink-400'
              }`}
            >
              {segment.speaker}
            </span>
          )}
          <span className={`text-[12.5px] leading-[1.65] ${isActive ? 'text-ink-100' : 'text-ink-200'}`}>
            {highlight(segment.text, query, isSearchActive)}
          </span>
        </span>
      </button>
    </li>
  )
})

function MenuItem({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full px-3 py-2 text-left text-[11.5px] text-ink-200 transition-colors duration-150 hover:bg-ink-800 hover:text-ink-100"
    >
      {label}
    </button>
  )
}

function ChevronUp() {
  return (
    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="m6 15 6-6 6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ChevronDown() {
  return (
    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
