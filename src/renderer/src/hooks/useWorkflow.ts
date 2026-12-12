import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AppError,
  AppSettings,
  InstalledWhisperModel,
  MeetingRecord,
  OpenCodeModelInfo,
  OpenCodeRuntimeStatus,
  RuntimeInstallProgress,
  SummarizeProgress,
  Summary,
  TranscribeProgress,
  Transcript,
  VideoInfo,
  VulkanDeviceInfo,
  WhisperRuntimeStatus
} from '@shared/types'
import { DEFAULT_SETTINGS, getWhisperModel, OPENCODE_FREE_MODELS } from '@shared/types'
import { transcriptToPlainText, transcriptToSrt } from '@shared/format'
import { copyToClipboard, formatBytes } from '../lib/format'
import { toMediaUrl } from '../lib/media'

export type Tab = 'transcript' | 'summary'
export type View = 'home' | 'workspace'

interface StorageInfo {
  baseDir: string
  tempBytes: number
  modelsBytes: number
  models: InstalledWhisperModel[]
}

interface Toast {
  id: number
  tone: 'info' | 'success' | 'error'
  message: string
}

/** Strips the most common Markdown syntax for the plain-text summary export. */
function summaryPlainText(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '- ')
    .replace(/^\s*\|(.+)\|\s*$/gm, (line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim())
        .join(' · ')
    )
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, '')
    .trim()
}

export function useWorkflow() {
  const api = window.meetsum

  const [video, setVideo] = useState<VideoInfo | null>(null)
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [notes, setNotes] = useState<string[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [sessions, setSessions] = useState<MeetingRecord[]>([])
  const [view, setView] = useState<View>('home')
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [whisper, setWhisper] = useState<WhisperRuntimeStatus | null>(null)
  const [vulkanDevices, setVulkanDevices] = useState<VulkanDeviceInfo[]>([])
  const [opencode, setOpencode] = useState<OpenCodeRuntimeStatus | null>(null)
  const [opencodeModels, setOpencodeModels] = useState<OpenCodeModelInfo[]>(OPENCODE_FREE_MODELS)
  const [loadingOpenCodeModels, setLoadingOpenCodeModels] = useState(false)
  const [storage, setStorage] = useState<StorageInfo | null>(null)
  const [tab, setTab] = useState<Tab>('transcript')
  const [settingsOpen, setSettingsOpen] = useState(false)

  const [transcribeProgress, setTranscribeProgress] = useState<TranscribeProgress | null>(null)
  const [summarizeProgress, setSummarizeProgress] = useState<SummarizeProgress | null>(null)
  const [transcribing, setTranscribing] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [installingWhisper, setInstallingWhisper] = useState(false)
  const [whisperInstallMessage, setWhisperInstallMessage] = useState('')
  const [whisperInstallProgress, setWhisperInstallProgress] = useState<RuntimeInstallProgress | null>(null)
  const [installingOpenCode, setInstallingOpenCode] = useState(false)
  const [opencodeInstallMessage, setOpencodeInstallMessage] = useState('')
  const [opencodeInstallProgress, setOpencodeInstallProgress] = useState<RuntimeInstallProgress | null>(null)
  const [checkingProvider, setCheckingProvider] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [deletingModelId, setDeletingModelId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const toastId = useRef(0)
  const timers = useRef<Set<number>>(new Set())
  const currentVideoRef = useRef<VideoInfo | null>(null)
  currentVideoRef.current = video

  const pushToast = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = ++toastId.current
    setToasts((current) => [...current, { id, tone, message }])
    const timer = window.setTimeout(() => {
      timers.current.delete(timer)
      setToasts((current) => current.filter((toast) => toast.id !== id))
    }, 4200) as unknown as number
    timers.current.add(timer)
  }, [])

  const refreshWhisper = useCallback(async () => {
    const status = await api.getWhisperStatus()
    setWhisper(status)
    return status
  }, [api])

  const refreshVulkanDevices = useCallback(async () => {
    const result = await api.listVulkanDevices()
    if (result.ok) {
      setVulkanDevices(result.value)
      return result.value
    }
    setVulkanDevices([])
    return []
  }, [api])

  const refreshOpenCodeModels = useCallback(async () => {
    if (typeof api.listOpenCodeModels !== 'function') return
    setLoadingOpenCodeModels(true)
    try {
      const models = await api.listOpenCodeModels()
      if (models && models.length > 0) setOpencodeModels(models)
    } catch {
      // Keep the built-in list when the runtime cannot enumerate models.
    } finally {
      setLoadingOpenCodeModels(false)
    }
  }, [api])

  useEffect(() => {
    if (opencode?.state === 'present') {
      void refreshOpenCodeModels()
    }
  }, [opencode?.state, refreshOpenCodeModels])

  const refreshStorage = useCallback(async () => {
    const info = await api.getStorageInfo()
    setStorage(info)
  }, [api])

  const refreshSessions = useCallback(async () => {
    const list = await api.listSessions()
    setSessions(list ?? [])
  }, [api])

  // Subscribe to streaming progress from the main process.
  useEffect(() => {
    const offTranscribe = api.onTranscribeProgress((progress) => {
      setTranscribeProgress(progress)
      if (progress.stage === 'done' || progress.stage === 'cancelled' || progress.stage === 'error') {
        if (progress.stage !== 'error') setTranscribing(false)
      }
    })
    const offSummarize = api.onSummarizeProgress((progress) => {
      setSummarizeProgress(progress)
      if (progress.stage === 'done' || progress.stage === 'cancelled' || progress.stage === 'error') {
        if (progress.stage !== 'error') setSummarizing(false)
      }
    })
    const offWhisperInstall = api.onWhisperInstallProgress((progress) => {
      setWhisperInstallProgress(progress)
      setWhisperInstallMessage(progress.message)
    })
    const offOpenCodeInstall = api.onOpenCodeInstallProgress((progress) => {
      setOpencodeInstallProgress(progress)
      setOpencodeInstallMessage(progress.message)
    })
    return () => {
      offTranscribe()
      offSummarize()
      offWhisperInstall()
      offOpenCodeInstall()
    }
  }, [api])

  useEffect(() => {
    const activeTimers = timers.current
    return () => {
      activeTimers.forEach((timer) => window.clearTimeout(timer))
      activeTimers.clear()
    }
  }, [])

  // Initial load: settings, runtime status, and the last local session.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [loadedSettings, status, opencodeStatus, snapshot] = await Promise.all([
          api.getSettings(),
          api.getWhisperStatus(),
          api.getOpenCodeStatus(),
          api.loadSession()
        ])
        if (cancelled) return
        setSettings(loadedSettings)
        setWhisper(status)
        setOpencode(opencodeStatus)
        if (snapshot) {
          if (snapshot.video) setVideo(snapshot.video)
          if (snapshot.transcript) setTranscript(snapshot.transcript)
          if (snapshot.summary) {
            setSummary(snapshot.summary)
            setTab('summary')
          }
          if (snapshot.notes?.length) setNotes(snapshot.notes)
        }
        if (loadedSettings.transcriptionDevice === 'gpu') {
          void refreshVulkanDevices()
        } else {
          setVulkanDevices([])
        }
        void refreshStorage()
        void refreshSessions()
      } catch (error) {
        if (cancelled) return
        setError({
          code: 'INIT_FAILED',
          message: 'Could not load the app state.',
          detail: error instanceof Error ? error.message : String(error)
        })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [api, refreshStorage, refreshVulkanDevices])

  // Recheck the provider when the user returns from the auth console.
  useEffect(() => {
    const onFocus = (): void => {
      if (!opencode || opencode.state !== 'present') return
      void api.checkOpenCodeAuth().then((status) => setOpencode(status))
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [api, opencode])

  const mediaUrl = useMemo(() => (video ? toMediaUrl(video.path) : null), [video])

  const onDuration = useCallback((ms: number) => {
    setVideo((current) => (current && current.durationMs !== ms ? { ...current, durationMs: ms } : current))
  }, [])

  const loadVideo = useCallback(
    (info: VideoInfo): void => {
      setVideo(info)
      setTab('transcript')
      setError(null)
      setSummary(null)
      setNotes([])
      setTranscribeProgress(null)
      setSummarizeProgress(null)
    },
    []
  )

  const resetWorkspace = useCallback(() => {
    setVideo(null)
    setTranscript(null)
    setNotes([])
    setSummary(null)
    setError(null)
    setTranscribeProgress(null)
    setSummarizeProgress(null)
    setTab('transcript')
  }, [])

  const startNewMeeting = useCallback(async () => {
    if (transcribing || summarizing) {
      pushToast('Wait for the current job to finish before starting a new meeting.', 'info')
      return
    }
    resetWorkspace()
    setView('workspace')
    try {
      await api.clearSession()
    } catch {
      // non-fatal
    }
    void refreshSessions()
  }, [api, refreshSessions, resetWorkspace, summarizing, transcribing, pushToast])

  const openMeeting = useCallback(
    async (id: string) => {
      setError(null)
      const record = await api.openSession(id)
      if (!record) {
        pushToast('Could not open that meeting.', 'error')
        return
      }
      setVideo(record.video)
      setTranscript(record.transcript)
      setNotes(record.notes ?? [])
      setSummary(record.summary)
      setTab(record.summary ? 'summary' : 'transcript')
      setTranscribeProgress(null)
      setSummarizeProgress(null)
      setView('workspace')
    },
    [api, pushToast]
  )

  const goHome = useCallback(() => {
    if (transcribing || summarizing) {
      pushToast('A job is still running. You can go home when it finishes.', 'info')
      return
    }
    void refreshSessions()
    setView('home')
  }, [refreshSessions, summarizing, transcribing, pushToast])

  const deleteMeeting = useCallback(
    async (id: string) => {
      if (!window.confirm('Delete this meeting from your history? This cannot be undone.')) return
      await api.deleteSession(id)
      void refreshSessions()
      pushToast('Meeting removed', 'success')
    },
    [api, pushToast, refreshSessions]
  )

  const pickVideo = useCallback(async () => {
    if (transcript && !window.confirm('Loading a new recording clears the current transcript and summary. Continue?')) {
      return
    }
    setError(null)
    const result = await api.pickVideo()
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (!result.value) return
    const info = result.value
    if (transcript) setTranscript(null)
    loadVideo(info)
    void refreshSessions()
    pushToast(`Loaded ${info.name}`, 'success')
  }, [api, transcript, loadVideo, pushToast, refreshSessions])

  const acceptDroppedVideo = useCallback(
    async (filePath: string) => {
      if (transcript && !window.confirm('Loading a new recording clears the current transcript and summary. Continue?')) {
        return
      }
      const result = await api.acceptVideo(filePath)
      if (!result.ok) {
        setError(result.error)
        return
      }
      if (transcript) setTranscript(null)
      loadVideo(result.value)
      void refreshSessions()
      pushToast(`Loaded ${result.value.name}`, 'success')
    },
    [api, transcript, loadVideo, pushToast, refreshSessions]
  )

  const ensureReadyForTranscription = useCallback(async (): Promise<boolean> => {
    const status = await refreshWhisper()
    const selected = getWhisperModel(settings.modelId)
    if (status.engine !== 'present' || status.model !== 'present') {
      setSettingsOpen(true)
      const deviceLabel = settings.transcriptionDevice === 'gpu' ? 'GPU (Vulkan)' : 'CPU'
      setNotice(
        `Set up the bundled ${deviceLabel} Whisper engine and download the ${selected.label} model (${formatBytes(selected.size)}) to start transcribing.`
      )
      pushToast('Set up the transcription engine first', 'info')
      return false
    }
    return true
  }, [refreshWhisper, settings.modelId, settings.transcriptionDevice, pushToast])

  const startTranscription = useCallback(async () => {
    const current = currentVideoRef.current
    if (!current) {
      pushToast('Upload a recording first', 'info')
      return
    }
    if (!(await ensureReadyForTranscription())) return

    setError(null)
    setTranscribing(true)
    setTab('transcript')
    setTranscribeProgress({ stage: 'preparing', percent: 0, message: 'Preparing recording...' })

    const result = await api.transcribe(current.path, current.durationMs)
    if (!result.ok) {
      setTranscribing(false)
      if (result.error.code === 'CANCELLED') {
        setTranscribeProgress({ stage: 'cancelled', percent: -1, message: 'Transcription cancelled.' })
        pushToast('Transcription cancelled', 'info')
      } else {
        setError(result.error)
      }
      return
    }
    const outcome = result.value
    if (!outcome) {
      setTranscribing(false)
      setError({ code: 'TRANSCRIPTION_EMPTY', message: 'No transcript was produced.' })
      return
    }
    setTranscript(outcome.transcript)
    setNotes(outcome.notes ?? [])
    setTranscribing(false)
    setTab('transcript')
    setSummary(null)
    pushToast('Transcription completed', 'success')
    void refreshStorage()
    void refreshSessions()
  }, [api, ensureReadyForTranscription, pushToast, refreshStorage, refreshSessions])

  const cancelTranscription = useCallback(async () => {
    await api.cancelTranscribe()
  }, [api])

  const canSummarize =
    !!transcript && !transcribing && !summarizing && opencode?.state === 'present'

  const startSummary = useCallback(async () => {
    if (!transcript) {
      pushToast('Transcribe the recording first', 'info')
      return
    }
    if (!opencode || opencode.state !== 'present') {
      setSettingsOpen(true)
      setNotice('Set up the OpenCode runtime first. It is downloaded once into the app-managed folder.')
      return
    }

    setError(null)
    setSummarizing(true)
    setTab('summary')
    setSummarizeProgress({ stage: 'preparing', message: 'Preparing prompt...' })

    const result = await api.summarize(transcript)
    if (!result.ok) {
      setSummarizing(false)
      if (result.error.code === 'CANCELLED') {
        setSummarizeProgress({ stage: 'cancelled', message: 'Summary cancelled.' })
        pushToast('Summary cancelled', 'info')
      } else {
        setError(result.error)
      }
      return
    }
    setSummary(result.value)
    setSummarizing(false)
    setSummarizeProgress({ stage: 'done', message: 'Summary ready.' })
    void refreshSessions()
    pushToast('Meeting summary ready', 'success')
  }, [api, transcript, opencode, pushToast, refreshSessions])

  const cancelSummary = useCallback(async () => {
    await api.cancelSummarize()
  }, [api])

  const copyTranscript = useCallback(async () => {
    if (!transcript) return
    const ok = await copyToClipboard(transcriptToPlainText(transcript))
    pushToast(ok ? 'Transcript copied to clipboard' : 'Could not copy transcript', ok ? 'success' : 'error')
  }, [transcript, pushToast])

  const copySummary = useCallback(async () => {
    if (!summary) return
    const ok = await copyToClipboard(summary.markdown)
    pushToast(ok ? 'Summary copied to clipboard' : 'Could not copy summary', ok ? 'success' : 'error')
  }, [summary, pushToast])

  const exportTranscript = useCallback(
    async (kind: 'txt' | 'srt') => {
      if (!transcript || !currentVideoRef.current) return
      const base = currentVideoRef.current.name.replace(/\.[^.]+$/, '')
      const result = await api.exportFile({
        kind: kind === 'txt' ? 'transcript-txt' : 'transcript-srt',
        suggestedName: `${base} - transcript`,
        content: kind === 'txt' ? transcriptToPlainText(transcript) : transcriptToSrt(transcript)
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      if (result.value.saved) pushToast(`Transcript exported to ${result.value.path}`, 'success')
    },
    [api, transcript, pushToast]
  )

  const exportSummary = useCallback(
    async (kind: 'md' | 'txt') => {
      if (!summary) return
      const base = currentVideoRef.current?.name.replace(/\.[^.]+$/, '') ?? 'meeting'
      const result = await api.exportFile({
        kind: kind === 'md' ? 'summary-md' : 'summary-txt',
        suggestedName: `${base} - summary`,
        content: kind === 'md' ? summary.markdown : summaryPlainText(summary.markdown)
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      if (result.value.saved) pushToast(`Summary exported to ${result.value.path}`, 'success')
    },
    [api, summary, pushToast]
  )

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = { ...settings, ...patch }
      setSettings(next)
      await api.saveSettings(next)
      const status = await refreshWhisper()
      // If device changed, status was refreshed from main for that device; keep UX clear.
      if (patch.transcriptionDevice && status.engine !== 'present') {
        const deviceLabel = next.transcriptionDevice === 'gpu' ? 'GPU (Vulkan)' : 'CPU'
        setNotice(next.transcriptionDevice === 'gpu' ? `Switch to ${deviceLabel} selected. Set up the bundled ${deviceLabel} engine to use it.` : `Switch to ${deviceLabel} selected. Download the ${deviceLabel} engine to use it.`)
      }
      if (next.transcriptionDevice === 'gpu') {
        void refreshVulkanDevices()
      } else {
        setVulkanDevices([])
      }
    },
    [api, settings, refreshWhisper, refreshVulkanDevices]
  )

  const installWhisper = useCallback(async () => {
    setInstallingWhisper(true)
    setWhisperInstallMessage('Starting setup...')
    setWhisperInstallProgress({ message: 'Starting setup...' })
    setNotice(null)
    const result = await api.installWhisper()
    setInstallingWhisper(false)
    setWhisperInstallMessage('')
    setWhisperInstallProgress(null)
    if (!result.ok) {
      if (result.error.code !== 'CANCELLED') setError(result.error)
      return
    }
    setWhisper(result.value)
    if (settings.transcriptionDevice === 'gpu') {
      void refreshVulkanDevices()
    }
    pushToast('Transcription engine ready', 'success')
    void refreshStorage()
  }, [api, pushToast, refreshStorage, refreshVulkanDevices, settings.transcriptionDevice])

  const cancelWhisperInstall = useCallback(async () => {
    await api.cancelTranscribe()
  }, [api])

  const installOpenCode = useCallback(async () => {
    setInstallingOpenCode(true)
    setOpencodeInstallMessage('Starting download...')
    setOpencodeInstallProgress({ message: 'Starting download...' })
    setNotice(null)
    const result = await api.installOpenCode()
    setInstallingOpenCode(false)
    setOpencodeInstallMessage('')
    setOpencodeInstallProgress(null)
    if (!result.ok) {
      setError(result.error)
      return
    }
    const opencodeStatus = result.value
    setOpencode(opencodeStatus)
    void refreshOpenCodeModels()
    pushToast(`OpenCode ${opencodeStatus.version ?? ''} installed`, 'success')
    if (!opencodeStatus.configured) {
      setNotice(
        'OpenCode is installed. It works with free models out of the box; connect an account in Settings if you want to use your own provider.'
      )
    }
  }, [api, pushToast, refreshOpenCodeModels])

  const configureProvider = useCallback(async () => {
    const result = await api.openOpenCodeTerminal()
    if (!result.ok) {
      setError(result.error)
      return
    }
    setNotice('Finish signing in to your provider in the console window, then return here and click Recheck.')
  }, [api])

  const recheckProvider = useCallback(async () => {
    setCheckingProvider(true)
    const status = await api.checkOpenCodeAuth()
    setOpencode(status)
    setCheckingProvider(false)
    void refreshOpenCodeModels()
    pushToast(
      status.configured ? `Provider connected: ${status.message}` : 'No account connected - free models are available',
      status.configured ? 'success' : 'info'
    )
  }, [api, pushToast, refreshOpenCodeModels])

  const cleanupTemp = useCallback(async () => {
    setCleaning(true)
    const result = await api.cleanupTemp()
    setCleaning(false)
    await refreshStorage()
    if (!result.ok) {
      setError(result.error)
      return
    }
    pushToast(
      result.value.removedBytes > 0
        ? `Removed ${formatBytes(result.value.removedBytes)} of temporary files`
        : 'No temporary files to remove',
      'success'
    )
  }, [api, pushToast, refreshStorage])

  const deleteModel = useCallback(async (modelId: string) => {
    const label = getWhisperModel(modelId).label
    setDeletingModelId(modelId)
    const result = await api.deleteModel(modelId)
    setDeletingModelId(null)
    await Promise.all([refreshStorage(), refreshWhisper()])
    if (!result.ok) {
      setError(result.error)
      return
    }
    pushToast(
      result.value.removedBytes > 0
        ? `Deleted ${label} (${formatBytes(result.value.removedBytes)})`
        : `${label} is not downloaded`,
      'success'
    )
  }, [api, pushToast, refreshStorage, refreshWhisper])

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  return {
    video,
    mediaUrl,
    transcript,
    notes,
    summary,
    sessions,
    view,
    setView,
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
    setNotice,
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
    refreshSessions,
    startNewMeeting,
    openMeeting,
    goHome,
    deleteMeeting
  }
}
