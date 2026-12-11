import { useCallback, useEffect, useRef, useState } from 'react'
import { getWhisperModel, type TranscribeProgress } from '@shared/types'
import { useWorkflow } from './hooks/useWorkflow'
import { Header } from './components/Header'
import { VideoPanel, type VideoHandle } from './components/VideoPanel'
import { TranscriptPanel } from './components/TranscriptPanel'
import { SummaryPanel } from './components/SummaryPanel'
import { SettingsDrawer } from './components/SettingsDrawer'
import { ErrorBanner, ToastStack } from './components/Feedback'
import { Button, ProgressBar } from './components/ui'
import { SparklesIcon, StopIcon, WaveIcon } from './components/Icons'
import { formatBytes } from './lib/format'

function stagePercent(progress: TranscribeProgress | null): number {
  if (!progress) return -1
  return progress.percent
}

export default function App() {
  const workflow = useWorkflow()
  const videoRef = useRef<VideoHandle | null>(null)
  const [currentMs, setCurrentMs] = useState(0)
  const lastTimeUiUpdateRef = useRef(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [followToken, setFollowToken] = useState(0)
  const [copiedTranscript, setCopiedTranscript] = useState(false)
  const [copiedSummary, setCopiedSummary] = useState(false)
  const [appVersion, setAppVersion] = useState(window.meetsum?.appVersion ?? '1.0.0')

  const {
    video,
    mediaUrl,
    transcript,
    notes,
    summary,
    settings,
    whisper,
    vulkanDevices,
    opencode,
    opencodeModels,
    loadingOpenCodeModels,
    refreshOpenCodeModels,
    storage,
    tab,
    setTab,
    settingsOpen,
    setSettingsOpen,
    transcribing,
    transcribeProgress,
    summarizing,
    summarizeProgress,
    error,
    setError,
    toasts,
    dismissToast,
    installingWhisper,
    whisperInstallMessage,
    whisperInstallProgress,
    installingOpenCode,
    opencodeInstallMessage,
    opencodeInstallProgress,
    checkingProvider,
    cleaning,
    deletingModelId,
    notice,
    pickVideo,
    acceptDroppedVideo,
    onDuration,
    startTranscription,
    cancelTranscription,
    canSummarize,
    startSummary,
    cancelSummary,
    copyTranscript,
    copySummary,
    exportTranscript,
    exportSummary,
    updateSettings,
    installWhisper,
    installOpenCode,
    configureProvider,
    recheckProvider,
    cleanupTemp,
    deleteModel,
    refreshStorage
  } = workflow

  if (typeof window.meetsum === 'undefined') {
    return (
      <div className="flex h-full items-center justify-center p-10 text-center">
        <div>
          <h1 className="text-sm font-semibold text-ink-100">The app bridge failed to load</h1>
          <p className="mt-2 text-xs text-ink-400">Restart Meeting Summarizer. If the problem persists, reinstall the app.</p>
        </div>
      </div>
    )
  }

  const model = getWhisperModel(settings.modelId)
  const whisperReady = whisper?.engine === 'present' && whisper?.model === 'present'
  const running = transcribing || summarizing

  const handleCopyTranscript = async (): Promise<void> => {
    await copyTranscript()
    setCopiedTranscript(true)
    window.setTimeout(() => setCopiedTranscript(false), 1800)
  }

  const handleCopySummary = async (): Promise<void> => {
    await copySummary()
    setCopiedSummary(true)
    window.setTimeout(() => setCopiedSummary(false), 1800)
  }

  const handleSeek = useCallback((ms: number) => {
    videoRef.current?.seek(ms)
    lastTimeUiUpdateRef.current = performance.now()
    setCurrentMs(ms)
    setFollowToken((n) => n + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.meetsum.getAppVersion().then((version) => {
      if (!cancelled && version) setAppVersion(version)
    }).catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null
      if (!el) return false
      if (el.isContentEditable) return true
      const tag = el.tagName?.toLowerCase()
      return tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button'
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' && event.key !== ' ') return
      if (event.repeat) return
      if (isEditableTarget(event.target)) return
      // Don't hijack space when a modal-like/settings interaction is focused.
      if (settingsOpen) return
      if (!videoRef.current) return
      event.preventDefault()
      videoRef.current.toggle()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settingsOpen])

  return (
    <div className="flex h-full flex-col">
      <Header whisper={whisper} opencode={opencode} onOpenSettings={() => setSettingsOpen(true)} />

      <main className="flex min-h-0 flex-1 flex-col px-5 pb-5 pt-4">
        {error && <ErrorBanner error={error} onDismiss={() => setError(null)} />}

        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
          <div className="flex min-h-0 flex-col gap-4">
            <VideoPanel
              ref={videoRef}
              video={video}
              mediaUrl={mediaUrl}
              onPick={() => void pickVideo()}
              onDuration={onDuration}
              onTime={(ms) => {
                const now = performance.now()
                // Throttle transcript-follow updates during playback to reduce full-app rerenders.
                if (now - lastTimeUiUpdateRef.current < 250) return
                lastTimeUiUpdateRef.current = now
                setCurrentMs(ms)
              }}
              onPlaybackChange={(playing) => {
                setIsPlaying(playing)
                if (playing) {
                  lastTimeUiUpdateRef.current = 0
                  setFollowToken((n) => n + 1)
                } else {
                  // Flush latest position when playback pauses/ends.
                  const ms = videoRef.current?.currentTimeMs() ?? 0
                  lastTimeUiUpdateRef.current = performance.now()
                  setCurrentMs(ms)
                }
              }}
              onUserSeek={(ms) => {
                lastTimeUiUpdateRef.current = performance.now()
                setCurrentMs(ms)
                setFollowToken((n) => n + 1)
              }}
              onDropPath={(path) => void acceptDroppedVideo(path)}
              disabled={transcribing}
            />

            <section className="rounded-xl border border-ink-700/70 bg-ink-900 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)]">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  size="lg"
                  variant="primary"
                  onClick={() => void startTranscription()}
                  loading={transcribing}
                  disabled={!video || running}
                  icon={!transcribing ? <WaveIcon className="h-4 w-4" /> : undefined}
                >
                  {transcribing ? 'Transcribing...' : transcript ? 'Re-transcribe' : 'Transcribe audio'}
                </Button>

                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => void startSummary()}
                  loading={summarizing}
                  disabled={!transcript || running}
                  icon={!summarizing ? <SparklesIcon className="h-4 w-4" /> : undefined}
                >
                  {summarizing ? 'Summarising...' : summary ? 'Regenerate summary' : 'Generate summary'}
                </Button>

                <div className="ml-auto flex items-center gap-2 text-[10.5px] text-ink-400">
                  {whisperReady ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      {model.label} model ready
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded text-accent-400 transition-colors hover:text-accent-300"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                      Set up {model.label} ({formatBytes(model.size)})
                    </button>
                  )}
                </div>
              </div>

              {running && (
                <div className="mt-3 rounded-lg border border-ink-700/60 bg-ink-850/40 px-3 py-2.5">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-400 opacity-50" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-accent-500" />
                      </span>
                      <p className="truncate text-[11px] text-ink-200">
                        {summarizing
                          ? (summarizeProgress?.message ?? 'Summarising...')
                          : (transcribeProgress?.message ?? 'Working...')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {transcribing && stagePercent(transcribeProgress) >= 0 && (
                        <span className="font-mono text-[10.5px] tabular-nums text-ink-400">
                          {stagePercent(transcribeProgress)}%
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void (summarizing ? cancelSummary() : cancelTranscription())}
                        className="inline-flex h-6 items-center gap-1 rounded-[5px] border border-ink-600 bg-ink-800 px-2 text-[10.5px] text-ink-300 transition-colors duration-150 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300"
                      >
                        <StopIcon className="h-2.5 w-2.5" />
                        Cancel
                      </button>
                    </div>
                  </div>
                  {summarizing ? (
                    <ProgressBar percent={-1} indeterminate />
                  ) : (
                    <ProgressBar percent={Math.max(0, stagePercent(transcribeProgress))} />
                  )}
                </div>
              )}

              {!running && !video && (
                <p className="mt-2 px-1 text-[10.5px] text-ink-500">
                  Upload a recording to enable transcription. Audio is extracted locally and never uploaded.
                </p>
              )}
              {!running && video && !transcript && (
                <p className="mt-2 px-1 text-[10.5px] text-ink-500">
                  Ready when you are - transcription starts only when you press the button.
                </p>
              )}
              {!running && transcript && !summary && (
                <p className="mt-2 px-1 text-[10.5px] text-ink-500">
                  Transcript is ready. Generate a structured summary with OpenCode.
                </p>
              )}
            </section>
          </div>

          <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-ink-700/70 bg-ink-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.025),0_24px_60px_-48px_rgba(0,0,0,0.9)]">
            <div className="flex shrink-0 items-center border-b border-ink-700/60 px-2">
              <TabButton
                active={tab === 'transcript'}
                onClick={() => setTab('transcript')}
                icon={<WaveIcon className="h-3.5 w-3.5" />}
                label="Transcript"
                badge={transcript ? String(transcript.segments.length) : undefined}
              />
              <TabButton
                active={tab === 'summary'}
                onClick={() => setTab('summary')}
                icon={<SparklesIcon className="h-3.5 w-3.5" />}
                label="AI Summary"
                accent={Boolean(summary)}
              />
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {tab === 'transcript' ? (
                <TranscriptPanel
                  transcript={transcript}
                  notes={notes}
                  busy={transcribing}
                  currentMs={currentMs}
                  playing={isPlaying}
                  followToken={followToken}
                  onSeek={handleSeek}
                  onCopy={handleCopyTranscript}
                  onExport={(kind) => void exportTranscript(kind)}
                  copied={copiedTranscript}
                />
              ) : (
                <SummaryPanel
                  summary={summary}
                  busy={summarizing}
                  progress={summarizeProgress}
                  copied={copiedSummary}
                  onCopy={handleCopySummary}
                  onExport={(kind) => void exportSummary(kind)}
                  onGenerate={() => void startSummary()}
                  canGenerate={canSummarize}
                  hasTranscript={Boolean(transcript)}
                />
              )}
            </div>
          </section>
        </div>
      </main>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={(patch) => void updateSettings(patch)}
        whisper={whisper}
        vulkanDevices={vulkanDevices}
        opencode={opencode}
        opencodeModels={opencodeModels}
        loadingOpenCodeModels={loadingOpenCodeModels}
        onRefreshOpenCodeModels={() => void refreshOpenCodeModels()}
        storage={storage}
        installingWhisper={installingWhisper}
        whisperInstallMessage={whisperInstallMessage}
        whisperInstallProgress={whisperInstallProgress}
        installingOpenCode={installingOpenCode}
        opencodeInstallMessage={opencodeInstallMessage}
        opencodeInstallProgress={opencodeInstallProgress}
        checkingProvider={checkingProvider}
        appVersion={appVersion}
        onInstallWhisper={() => void installWhisper()}
        onInstallOpenCode={() => void installOpenCode()}
        onConfigureProvider={() => void configureProvider()}
        onRecheckProvider={() => void recheckProvider()}
        onCleanup={() => void cleanupTemp()}
        onDeleteModel={(modelId) => void deleteModel(modelId)}
        onRefreshStorage={() => void refreshStorage()}
        cleaning={cleaning}
        deletingModelId={deletingModelId}
        notice={notice}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}

function TabButton({
  active,
  onClick,
  icon,
  label,
  badge,
  accent
}: {
  active: boolean
  onClick(): void
  icon: React.ReactNode
  label: string
  badge?: string
  accent?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex h-11 items-center gap-2 px-4 text-xs font-medium tracking-[-0.003em] transition-colors duration-150 ${
        active ? 'text-ink-100' : 'text-ink-400 hover:text-ink-200'
      }`}
    >
      {icon}
      {label}
      {badge && (
        <span className="rounded-[4px] bg-ink-800 px-1.5 py-px text-[9.5px] tabular-nums text-ink-400">{badge}</span>
      )}
      {accent && !active && <span className="h-1.5 w-1.5 rounded-full bg-accent-500" />}
      <span
        className={`absolute inset-x-3 -bottom-px h-[2px] rounded-full transition-colors duration-150 ${
          active ? 'bg-accent-500' : 'bg-transparent'
        }`}
      />
    </button>
  )
}
