import { useEffect, useMemo, useRef, useState } from 'react'
import type { Summary } from '@shared/types'
import { LoaderIcon, SearchIcon, SparklesIcon, StopIcon, XIcon } from './Icons'
import { Button } from './ui'
import { renderMarkdown } from '../lib/markdown'
import { escapeRegExp } from '../lib/format'

interface SummaryPanelProps {
  summary: Summary | null
  busy: boolean
  onGenerate(): void
  onCancel(): void
  canGenerate: boolean
  hasTranscript: boolean
}

function highlightHtml(html: string, query: string, activeIndex: number): { html: string; count: number } {
  const needle = query.trim()
  if (!needle) return { html, count: 0 }

  const doc = new DOMParser().parseFromString(html, 'text/html')
  const pattern = new RegExp(escapeRegExp(needle), 'gi')
  const textNodes: Text[] = []

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    if (node.nodeValue && pattern.test(node.nodeValue)) {
      textNodes.push(node as Text)
    }
    pattern.lastIndex = 0
    node = walker.nextNode()
  }

  let count = 0
  for (const textNode of textNodes) {
    const value = textNode.nodeValue ?? ''
    pattern.lastIndex = 0
    let match: RegExpExecArray | null
    let last = 0
    const frag = doc.createDocumentFragment()
    let replaced = false

    while ((match = pattern.exec(value)) !== null) {
      const start = match.index
      const end = start + match[0].length
      if (end === start) {
        pattern.lastIndex += 1
        continue
      }
      if (start > last) frag.appendChild(doc.createTextNode(value.slice(last, start)))
      const mark = doc.createElement('mark')
      mark.className = count === activeIndex ? 'search-hit search-hit-active' : 'search-hit'
      mark.setAttribute('data-hit', String(count))
      mark.textContent = value.slice(start, end)
      frag.appendChild(mark)
      count += 1
      last = end
      replaced = true
    }

    if (!replaced) continue
    if (last < value.length) frag.appendChild(doc.createTextNode(value.slice(last)))
    textNode.parentNode?.replaceChild(frag, textNode)
  }

  return { html: doc.body.innerHTML, count }
}

export function SummaryPanel({
  summary,
  busy,
  onGenerate,
  onCancel,
  canGenerate,
  hasTranscript
}: SummaryPanelProps) {
  const [query, setQuery] = useState('')
  const [activeMatch, setActiveMatch] = useState(0)
  const articleRef = useRef<HTMLDivElement | null>(null)

  const displayMarkdown = summary?.markdown ?? ''
  const renderedHtml = useMemo(() => (displayMarkdown ? renderMarkdown(displayMarkdown) : ''), [displayMarkdown])
  const highlighted = useMemo(
    () => highlightHtml(renderedHtml, query, activeMatch),
    [renderedHtml, query, activeMatch]
  )

  useEffect(() => {
    if (!query.trim()) return
    const root = articleRef.current
    if (!root) return
    const el = root.querySelector(`[data-hit="${activeMatch}"]`)
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [query, activeMatch, highlighted.html])

  const jump = (direction: 1 | -1): void => {
    if (highlighted.count === 0) return
    const next = (activeMatch + direction + highlighted.count) % highlighted.count
    setActiveMatch(next)
  }

  if (!hasTranscript) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-10 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-ink-700 bg-ink-850 text-ink-400">
          <SparklesIcon className="h-5 w-5" />
        </div>
        <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-100">AI summary</h3>
        <p className="mt-2 max-w-xs text-[11.5px] leading-relaxed text-ink-400">
          Transcribe the recording first, then let OpenCode turn the transcript into an organised summary with
          decisions, action items and next steps.
        </p>
      </div>
    )
  }

  if (!summary && !busy) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-10 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-accent-500/25 bg-accent-500/[0.07] text-accent-400">
          <SparklesIcon className="h-5 w-5" />
        </div>
        <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-100">Summarise transcript</h3>
        <p className="mt-2 max-w-sm text-[11.5px] leading-relaxed text-ink-400">
          OpenCode will read the transcript and produce Meeting Overview, Participants, Discussion Points, Decisions,
          Action Items, Concerns and Next Steps - without inventing anything that was not said.
        </p>
        <div className="mt-4 inline-flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={onGenerate}
            loading={busy}
            disabled={!canGenerate && !busy}
            icon={<SparklesIcon className="h-4 w-4" />}
          >
            Generate summary
          </Button>
          {busy && (
            <Button variant="danger" size="sm" onClick={onCancel} icon={<StopIcon className="h-3.5 w-3.5" />}>
              Cancel
            </Button>
          )}
        </div>
        {!canGenerate && (
          <p className="mt-2 text-[10px] text-amber-300/80">Set up the OpenCode runtime in Settings first.</p>
        )}
      </div>
    )
  }

  const matchCount = highlighted.count
  const safeActive = matchCount === 0 ? 0 : Math.min(activeMatch, matchCount - 1)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-ink-700/60 px-4 py-2.5">
        <div className="group relative inline-flex">
          <Button
            size="sm"
            variant="secondary"
            onClick={onGenerate}
            disabled={busy || !canGenerate}
            progressIndeterminate={busy}
          >
            <span className={busy ? 'inline-flex items-center gap-1.5 group-hover:invisible' : 'inline-flex items-center gap-1.5'}>
              {busy ? <LoaderIcon className="h-3.5 w-3.5 animate-spin" /> : <SparklesIcon className="h-3.5 w-3.5" />}
              <span>{busy ? 'Summarising...' : summary ? 'Regenerate' : 'Generate summary'}</span>
            </span>
          </Button>
          {busy && (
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

        <div className="relative ml-auto w-80 shrink-0">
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
              if (event.key === 'Escape') {
                setQuery('')
                setActiveMatch(0)
              }
            }}
            aria-label="Search summary"
            placeholder="Search summary..."
            className="h-8 w-full rounded-md border border-ink-650 bg-ink-850 pl-8 pr-16 text-[11.5px] text-ink-100 transition-colors duration-150 placeholder:text-ink-500 focus:border-accent-500/60 focus:outline-none focus:ring-2 focus:ring-accent-500/10"
          />
          {query && (
            <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
              <span className="mr-1 font-mono text-[9.5px] tabular-nums text-ink-400">
                {matchCount === 0 ? '0' : `${safeActive + 1}/${matchCount}`}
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
                onClick={() => {
                  setQuery('')
                  setActiveMatch(0)
                }}
                className="flex h-6 w-5 items-center justify-center rounded text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-100"
              >
                <XIcon className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-5 py-4">
        {displayMarkdown ? (
          <div ref={articleRef}>
            <article className="markdown" dangerouslySetInnerHTML={{ __html: highlighted.html }} />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="h-3 w-1/3 animate-pulse rounded bg-ink-850" />
            <div className="h-2.5 w-full animate-pulse rounded bg-ink-850/80" />
            <div className="h-2.5 w-11/12 animate-pulse rounded bg-ink-850/80" />
            <div className="h-2.5 w-4/5 animate-pulse rounded bg-ink-850/60" />
            <div className="h-3 w-1/4 animate-pulse rounded bg-ink-850" />
            <div className="h-2.5 w-full animate-pulse rounded bg-ink-850/70" />
            <div className="h-2.5 w-3/4 animate-pulse rounded bg-ink-850/60" />
          </div>
        )}
      </div>

      {summary && (
        <footer className="border-t border-ink-700/60 px-4 py-2 text-[10px] text-ink-500">
          <span className="text-ink-400">Generated locally via OpenCode. Verify important details against the transcript.</span>
        </footer>
      )}
    </div>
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
