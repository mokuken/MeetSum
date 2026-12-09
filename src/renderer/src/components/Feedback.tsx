import { useState } from 'react'
import type { AppError } from '@shared/types'
import { AlertIcon, CheckIcon, InfoIcon, XIcon } from './Icons'

export function ErrorBanner({ error, onDismiss }: { error: AppError; onDismiss(): void }) {
  const [showDetail, setShowDetail] = useState(false)
  return (
    <div className="mb-3 rounded-lg border border-red-500/25 bg-red-500/[0.05] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.02)]">
      <div className="flex items-start gap-3">
        <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
        <div className="min-w-0 flex-1">
          <p className="text-[11.5px] font-semibold tracking-[-0.003em] text-red-200">{error.message}</p>
          {error.hint && <p className="mt-1 text-[11px] leading-[1.6] text-red-200/70">{error.hint}</p>}
          {error.detail && (
            <div className="mt-1.5">
              <button
                type="button"
                onClick={() => setShowDetail((open) => !open)}
                className="text-[10px] font-medium text-red-300/80 underline decoration-red-500/40 decoration-dotted underline-offset-2 transition-colors hover:text-red-200"
              >
                {showDetail ? 'Hide technical details' : 'Show technical details'}
              </button>
              {showDetail && (
                <pre className="scroll-thin mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md border border-red-500/10 bg-black/25 p-2 font-mono text-[9.5px] leading-[1.6] text-red-200/60">
                  {error.detail}
                </pre>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="shrink-0 rounded p-1 text-red-300/70 transition-colors hover:bg-red-500/10 hover:text-red-200"
        >
          <XIcon className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

interface Toast {
  id: number
  tone: 'info' | 'success' | 'error'
  message: string
}

export function ToastStack({ toasts, onDismiss }: { toasts: Toast[]; onDismiss(id: number): void }) {
  if (toasts.length === 0) return null
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[340px] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] backdrop-blur ${
            toast.tone === 'success'
              ? 'border-emerald-500/25 bg-emerald-950/90 text-emerald-100'
              : toast.tone === 'error'
                ? 'border-red-500/25 bg-red-950/90 text-red-100'
                : 'border-ink-600 bg-ink-850/95 text-ink-100'
          }`}
        >
          <span className="mt-0.5 shrink-0">
            {toast.tone === 'success' ? (
              <CheckIcon className="h-3.5 w-3.5 text-emerald-400" />
            ) : toast.tone === 'error' ? (
              <AlertIcon className="h-3.5 w-3.5 text-red-400" />
            ) : (
              <InfoIcon className="h-3.5 w-3.5 text-ink-400" />
            )}
          </span>
          <p className="min-w-0 flex-1 break-words text-[11px] leading-[1.6]">{toast.message}</p>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => onDismiss(toast.id)}
            className="shrink-0 rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
          >
            <XIcon className="h-3 w-3" />
          </button>
        </div>
      ))}
    </div>
  )
}
