import { useEffect, useState } from 'react'
import type { OpenCodeRuntimeStatus, WhisperRuntimeStatus } from '@shared/types'
import { MaximizeIcon, MinimizeIcon, RestoreIcon, SettingsIcon, WaveIcon, XIcon } from './Icons'
import { IconButton } from './ui'

interface HeaderProps {
  whisper: WhisperRuntimeStatus | null
  opencode: OpenCodeRuntimeStatus | null
  onOpenSettings(): void
}

function RuntimeChip({
  ok,
  label,
  detail,
  onClick
}: {
  ok: boolean
  label: string
  detail: string
  onClick(): void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={detail}
      className="inline-flex h-8 items-center gap-2 rounded-md px-2.5 text-[11px] font-medium text-ink-300 transition-colors duration-150 hover:bg-ink-850 hover:text-ink-100"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
      {label}
    </button>
  )
}

function WindowControl({
  label,
  onClick,
  children,
  danger = false
}: {
  label: string
  onClick(): void
  children: React.ReactNode
  danger?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`no-drag inline-flex h-8 w-10 items-center justify-center transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-400 ${
        danger
          ? 'text-ink-300 hover:bg-red-500/85 hover:text-white'
          : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100'
      }`}
    >
      {children}
    </button>
  )
}

export function Header({ whisper, opencode, onOpenSettings }: HeaderProps) {
  const whisperReady = whisper?.engine === 'present' && whisper?.model === 'present'
  const opencodeReady = opencode?.state === 'present' && opencode?.configured
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    void window.meetsum?.windowIsMaximized().then(setMaximized)
    return window.meetsum?.onWindowMaximized(setMaximized)
  }, [])

  return (
    <header
      className="flex h-14 shrink-0 items-center justify-between border-b border-ink-700/60 pl-5 pr-1.5"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-md border border-ink-700 bg-ink-850">
          <WaveIcon className="h-4 w-4 text-accent-400" />
        </div>
        <div className="leading-tight">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold tracking-[-0.012em] text-ink-100">Meetsum</span>
            <span className="rounded-[4px] border border-ink-700 bg-ink-850 px-1.5 py-px text-[9.5px] font-medium text-ink-400">
              Local
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-ink-500">Recordings {'->'} transcript {'->'} clear meeting summary</p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 no-drag">
        <RuntimeChip
          ok={Boolean(whisperReady)}
          label={whisperReady ? 'Whisper ready' : 'Whisper not set up'}
          detail={whisperReady ? 'Transcription engine and model are installed' : 'Open settings to download the engine'}
          onClick={onOpenSettings}
        />
        <RuntimeChip
          ok={Boolean(opencodeReady)}
          label={
            opencode?.state !== 'present'
              ? 'OpenCode not set up'
              : opencode.configured
                ? `OpenCode v${opencode.version}`
                : 'OpenCode needs a provider'
          }
          detail={opencode?.message ?? ''}
          onClick={onOpenSettings}
        />
        <div className="mx-1.5 h-4 w-px bg-ink-700/80" />
        <IconButton label="Settings" onClick={onOpenSettings} className="no-drag">
          <SettingsIcon className="h-4 w-4" />
        </IconButton>
        <div className="mx-1.5 h-4 w-px bg-ink-700/80" />
        <div className="ml-1 flex items-center">
          <WindowControl label="Minimize" onClick={() => void window.meetsum.windowMinimize()}>
            <MinimizeIcon className="h-4 w-4" />
          </WindowControl>
          <WindowControl
            label={maximized ? 'Restore' : 'Maximize'}
            onClick={() => void window.meetsum.windowToggleMaximize()}
          >
            {maximized ? <RestoreIcon className="h-3.5 w-3.5" /> : <MaximizeIcon className="h-3.5 w-3.5" />}
          </WindowControl>
          <WindowControl label="Close" onClick={() => void window.meetsum.windowClose()} danger>
            <XIcon className="h-4 w-4" />
          </WindowControl>
        </div>
      </div>
    </header>
  )
}
