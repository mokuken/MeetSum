import { useCallback, useEffect, useRef, useState } from 'react'
import type { TranscribeProgress } from '@shared/types'
import { useWorkflow } from './hooks/useWorkflow'
import { Header } from './components/Header'
import { HomePage } from './components/HomePage'
import { VideoPanel, type VideoHandle } from './components/VideoPanel'
import { TranscriptPanel } from './components/TranscriptPanel'
import { SummaryPanel } from './components/SummaryPanel'
import { SettingsDrawer } from './components/SettingsDrawer'
import { ErrorBanner, ToastStack } from './components/Feedback'
import { CheckIcon, CopyIcon, DownloadIcon, SparklesIcon, WaveIcon } from './components/Icons'
import { Button } from './components/ui'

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
  const [exportOpen, setExportOpen] = useState(false)
  const [appVersion, setAppVersion] = useState(window.meetsum?.appVersion ?? '1.0.0')

  const {
    video,
    mediaUrl,
    transcript,
    notes,
    summary,
    sessions,
    view,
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
    cancelWhisperInstall,
    installOpenCode,
    configureProvider,
    recheckProvider,
    cleanupTemp,
    deleteModel,
    refreshStorage,
    startNewMeeting,
    openMeeting,
    goHome,
    deleteMeeting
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
      if (view !== 'workspace') return
      if (!videoRef.current) return
      event.preventDefault()
      videoRef.current.toggle()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settingsOpen, view])

  const meetingTitle = video?.name?.replace(/\.[^.]+$/, '') || 'New meeting'

  return (
    <div className="flex h-full flex-col">
      <Header
        whisper={whisper}
        opencode={opencode}
        onOpenSettings={() => setSettingsOpen(true)}
        meetingTitle={view === 'workspace' ? meetingTitle : null}
        onGoHome={goHome}
      />

      {view === 'home' ? (
        <HomePage
          meetings={sessions}
          onNew={() => void startNewMeeting()}
          onOpen={(id) => void openMeeting(id)}
          onDelete={(id) => void deleteMeeting(id)}
        />
      ) : (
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
            </div>

            <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-ink-700/70 bg-ink-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.025),0_24px_60px_-48px_rgba(0,0,0,0.9)]">
              <div className="flex shrink-0 items-center border-b border-ink-700/60 px-2" role="tablist" aria-label="Meeting output">
                <TabButton
                  active={tab === 'transcript'}
                  controls="panel-transcript"
                  onClick={() => {
                    setTab('transcript')
                    setExportOpen(false)
                  }}
                  icon={<WaveIcon className="h-3.5 w-3.5" />}
                  label="Transcript"
                  badge={transcript ? String(transcript.segments.length) : undefined}
                />
                <TabButton
                  active={tab === 'summary'}
                  controls="panel-summary"
                  onClick={() => {
                    setTab('summary')
                    setExportOpen(false)
                  }}
                  icon={<SparklesIcon className="h-3.5 w-3.5" />}
                  label="AI Summary"
                  accent={Boolean(summary)}
                />

                <div className="ml-auto flex items-center gap-1 pr-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={tab === 'transcript' ? !transcript : !summary}
                    onClick={() => void (tab === 'transcript' ? handleCopyTranscript() : handleCopySummary())}
                    icon={
                      (tab === 'transcript' ? copiedTranscript : copiedSummary) ? (
                        <CheckIcon className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <CopyIcon className="h-3.5 w-3.5" />
                      )
                    }
                  >
                    {(tab === 'transcript' ? copiedTranscript : copiedSummary) ? 'Copied' : 'Copy'}
                  </Button>
                  <div className="relative">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-haspopup="menu"
                      aria-expanded={exportOpen}
                      disabled={tab === 'transcript' ? !transcript : !summary}
                      onClick={() => setExportOpen((open) => !open)}
                      icon={<DownloadIcon className="h-3.5 w-3.5" />}
                    >
                      Export
                    </Button>
                    {exportOpen && (
                      <>
                        <div className="fixed inset-0 z-30" aria-hidden="true" onClick={() => setExportOpen(false)} />
                        <div role="menu" aria-label="Export options" className="absolute right-0 top-9 z-40 w-48 overflow-hidden rounded-lg border border-ink-600 bg-ink-850 py-1 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]">
                          {tab === 'transcript' ? (
                            <>
                              <MenuItem
                                label="Plain text (.txt)"
                                onClick={() => {
                                  setExportOpen(false)
                                  void exportTranscript('txt')
                                }}
                              />
                              <MenuItem
                                label="Subtitles (.srt)"
                                onClick={() => {
                                  setExportOpen(false)
                                  void exportTranscript('srt')
                                }}
                              />
                            </>
                          ) : (
                            <>
                              <MenuItem
                                label="Markdown (.md)"
                                onClick={() => {
                                  setExportOpen(false)
                                  void exportSummary('md')
                                }}
                              />
                              <MenuItem
                                label="Plain text (.txt)"
                                onClick={() => {
                                  setExportOpen(false)
                                  void exportSummary('txt')
                                }}
                              />
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div
                  role="tabpanel"
                  id="panel-transcript"
                  aria-labelledby="tab-panel-transcript"
                  hidden={tab !== 'transcript'}
                  className={tab === 'transcript' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}
                >
                  {tab === 'transcript' && (
                    <TranscriptPanel
                      transcript={transcript}
                      notes={notes}
                      currentMs={currentMs}
                      playing={isPlaying}
                      followToken={followToken}
                      onSeek={handleSeek}
                      onTranscribe={() => void startTranscription()}
                      onCancel={() => void cancelTranscription()}
                      transcribing={transcribing}
                      canTranscribe={Boolean(video) && !running}
                      progressPercent={stagePercent(transcribeProgress)}
                    />
                  )}
                </div>
                <div
                  role="tabpanel"
                  id="panel-summary"
                  aria-labelledby="tab-panel-summary"
                  hidden={tab !== 'summary'}
                  className={tab === 'summary' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}
                >
                  {tab === 'summary' && (
                    <SummaryPanel
                      summary={summary}
                      busy={summarizing}
                      onGenerate={() => void startSummary()}
                      onCancel={() => void cancelSummary()}
                      canGenerate={canSummarize}
                      hasTranscript={Boolean(transcript)}
                    />
                  )}
                </div>
              </div>
            </section>
          </div>
        </main>
      )}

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
        onCancelWhisperInstall={() => void cancelWhisperInstall()}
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

function MenuItem({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="block w-full px-3 py-2 text-left text-[11.5px] text-ink-200 transition-colors duration-150 hover:bg-ink-800 hover:text-ink-100"
    >
      {label}
    </button>
  )
}

function TabButton({
  active,
  onClick,
  icon,
  label,
  badge,
  accent,
  controls
}: {
  active: boolean
  onClick(): void
  icon: React.ReactNode
  label: string
  badge?: string
  accent?: boolean
  controls: string
}) {
  return (
    <button
      type="button"
      role="tab"
      id={`tab-${controls}`}
      aria-selected={active}
      aria-controls={controls}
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
      {accent && !active && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent-500" />}
      <span
        aria-hidden="true"
        className={`absolute inset-x-3 -bottom-px h-[2px] rounded-full transition-colors duration-150 ${
          active ? 'bg-accent-500' : 'bg-transparent'
        }`}
      />
    </button>
  )
}
