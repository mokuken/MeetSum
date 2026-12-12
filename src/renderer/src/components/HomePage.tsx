import type { MeetingRecord } from '@shared/types'
import { ClockIcon, FileTextIcon, PlusIcon, SparklesIcon, TrashIcon, VideoIcon } from './Icons'
import { Button } from './ui'
import { formatRelativeDate, formatTime } from '../lib/format'

interface HomePageProps {
  meetings: MeetingRecord[]
  onNew(): void
  onOpen(id: string): void
  onDelete(id: string): void
}

function statusOf(meeting: MeetingRecord): { label: string; tone: string } {
  if (meeting.summary) return { label: 'Summarized', tone: 'bg-accent-500/15 text-accent-300 border-accent-500/25' }
  if (meeting.transcript) return { label: 'Transcribed', tone: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25' }
  return { label: 'Draft', tone: 'bg-ink-800 text-ink-300 border-ink-700' }
}

export function HomePage({ meetings, onNew, onOpen, onDelete }: HomePageProps) {
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 pb-6 pt-5">
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-[10.5px] font-medium tracking-[0.06em] text-ink-500 uppercase">Your meetings</p>
          <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.02em] text-ink-100">Meeting history</h1>
          <p className="mt-1 text-[12px] text-ink-400">
            Open a past meeting to review its transcript and AI summary.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={onNew} icon={<PlusIcon className="h-4 w-4" />}>
          New meeting
        </Button>
      </div>

      {meetings.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-ink-700/80 bg-ink-900/40 px-8 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-xl border border-ink-700 bg-ink-850 text-ink-400">
            <FileTextIcon className="h-6 w-6" />
          </div>
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-100">No meetings yet</h2>
          <p className="mt-2 max-w-sm text-[11.5px] leading-relaxed text-ink-400">
            Upload a recording, transcribe it, and generate a summary. Your meetings will appear here so you can come
            back to them anytime.
          </p>
          <Button variant="primary" size="md" className="mt-5" onClick={onNew} icon={<PlusIcon className="h-4 w-4" />}>
            Create your first meeting
          </Button>
        </div>
      ) : (
        <div className="scroll-thin min-h-0 flex-1 overflow-auto pr-1">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {meetings.map((meeting) => {
              const status = statusOf(meeting)
              return (
                <article
                  key={meeting.id}
                  className="group relative flex min-h-[190px] flex-col rounded-xl border border-ink-700/70 bg-ink-900 p-4 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.025)] transition-colors duration-150 hover:border-ink-600 hover:bg-ink-850"
                >
                  <button
                    type="button"
                    onClick={() => onOpen(meeting.id)}
                    className="absolute inset-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-400"
                    aria-label={`Open ${meeting.name}`}
                  />
                  <div className="pointer-events-none relative flex items-start justify-between gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-ink-700 bg-ink-850 text-accent-400">
                      {meeting.summary ? <SparklesIcon className="h-4 w-4" /> : <VideoIcon className="h-4 w-4" />}
                    </div>
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-medium ${status.tone}`}>
                      {status.label}
                    </span>
                  </div>

                  <div className="pointer-events-none relative mt-3 min-w-0 flex-1">
                    <h3 className="truncate text-[13px] font-semibold tracking-[-0.008em] text-ink-100" title={meeting.name}>
                      {meeting.name}
                    </h3>
                    <p className="mt-1.5 line-clamp-3 text-[11px] leading-[1.65] text-ink-400">
                      {meeting.description || 'No description available.'}
                    </p>
                  </div>

                  <div className="pointer-events-none relative mt-4 flex items-center gap-3 text-[10px] text-ink-500">
                    <span className="inline-flex items-center gap-1.5">
                      <ClockIcon className="h-3 w-3" />
                      {formatRelativeDate(meeting.savedAt)}
                    </span>
                    {meeting.video?.durationMs ? (
                      <span className="truncate font-mono tabular-nums text-ink-500">{formatTime(meeting.video.durationMs)}</span>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    aria-label={`Delete ${meeting.name}`}
                    title="Delete meeting"
                    onClick={(e) => {
                      e.stopPropagation()
                      onDelete(meeting.id)
                    }}
                    className="absolute right-3 bottom-3 z-10 inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-500 opacity-0 transition-all duration-150 hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                </article>
              )
            })}
          </div>
        </div>
      )}
    </main>
  )
}
