import { useMemo, useState } from 'react'
import type { Summary } from '@shared/types'
import { CheckIcon, CopyIcon, DownloadIcon, LoaderIcon, SparklesIcon, StopIcon } from './Icons'
import { Button } from './ui'
import { renderMarkdown } from '../lib/markdown'

interface SummaryPanelProps {
  summary: Summary | null
  busy: boolean
  copied: boolean
  onCopy(): Promise<void>
  onExport(kind: 'md' | 'txt'): void
  onGenerate(): void
  onCancel(): void
  canGenerate: boolean
  hasTranscript: boolean
}

export function SummaryPanel({
  summary,
  busy,
  copied,
  onCopy,
  onExport,
  onGenerate,
  onCancel,
  canGenerate,
  hasTranscript
}: SummaryPanelProps) {
  const [exportOpen, setExportOpen] = useState(false)

  const displayMarkdown = summary?.markdown ?? ''
  const html = useMemo(() => (displayMarkdown ? renderMarkdown(displayMarkdown) : ''), [displayMarkdown])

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
          <Button variant="primary" size="sm" onClick={onGenerate} loading={busy} disabled={!canGenerate && !busy} icon={<SparklesIcon className="h-4 w-4" />}>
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


        <div className="ml-auto flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            disabled={!summary}
            onClick={() => void onCopy()}
            icon={copied ? <CheckIcon className="h-3.5 w-3.5 text-emerald-400" /> : <CopyIcon className="h-3.5 w-3.5" />}
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <div className="relative">
            <Button
              size="sm"
              variant="ghost"
              disabled={!summary}
              onClick={() => setExportOpen((open) => !open)}
              icon={<DownloadIcon className="h-3.5 w-3.5" />}
            >
              Export
            </Button>
            {exportOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setExportOpen(false)} />
                <div className="absolute right-0 top-9 z-40 w-48 overflow-hidden rounded-lg border border-ink-600 bg-ink-850 py-1 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]">
                  <button
                    type="button"
                    onClick={() => {
                      setExportOpen(false)
                      onExport('md')
                    }}
                    className="block w-full px-3 py-2 text-left text-[11.5px] text-ink-200 transition-colors duration-150 hover:bg-ink-800 hover:text-ink-100"
                  >
                    Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportOpen(false)
                      onExport('txt')
                    }}
                    className="block w-full px-3 py-2 text-left text-[11.5px] text-ink-200 transition-colors duration-150 hover:bg-ink-800 hover:text-ink-100"
                  >
                    Plain text (.txt)
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>



      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-5 py-4">
        {displayMarkdown ? (
          <article className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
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
          <span>Generated locally via OpenCode · verify important details against the transcript</span>
        </footer>
      )}
    </div>
  )
}
