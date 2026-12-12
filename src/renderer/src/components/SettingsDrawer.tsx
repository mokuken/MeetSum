import { useEffect, useState } from 'react'
import {
  SUMMARY_LANGUAGES,
  SUPPORTED_LANGUAGES,
  WHISPER_MODELS,
  type AppSettings,
  type InstalledWhisperModel,
  type OpenCodeModelInfo,
  type OpenCodeRuntimeStatus,
  type RuntimeInstallProgress,
  type TranscriptionDevice,
  type VulkanDeviceInfo,
  type WhisperRuntimeStatus
} from '@shared/types'
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  InfoIcon,
  LoaderIcon,
  SparklesIcon,
  WaveIcon,
  XIcon
} from './Icons'
import { Badge, Button, ProgressBar, SectionLabel, Toggle } from './ui'
import { formatBytes } from '../lib/format'

interface StorageInfo {
  baseDir: string
  tempBytes: number
  modelsBytes: number
  models: InstalledWhisperModel[]
}

interface SettingsDrawerProps {
  open: boolean
  onClose(): void
  settings: AppSettings
  onChange(patch: Partial<AppSettings>): void
  whisper: WhisperRuntimeStatus | null
  vulkanDevices: VulkanDeviceInfo[]
  opencode: OpenCodeRuntimeStatus | null
  opencodeModels: OpenCodeModelInfo[]
  loadingOpenCodeModels: boolean
  onRefreshOpenCodeModels(): void
  storage: StorageInfo | null
  installingWhisper: boolean
  whisperInstallMessage: string
  whisperInstallProgress?: RuntimeInstallProgress | null
  installingOpenCode: boolean
  opencodeInstallMessage: string
  opencodeInstallProgress?: RuntimeInstallProgress | null
  checkingProvider: boolean
  appVersion: string
  onInstallWhisper(): void
  onCancelWhisperInstall(): void
  onInstallOpenCode(): void
  onConfigureProvider(): void
  onRecheckProvider(): void
  onCleanup(): void
  onDeleteModel(modelId: string): void
  onRefreshStorage(): void
  cleaning: boolean
  deletingModelId: string | null
  notice?: string | null
}

export function SettingsDrawer(props: SettingsDrawerProps) {
  const {
    open,
    onClose,
    settings,
    onChange,
    whisper,
    vulkanDevices,
    opencode,
    opencodeModels,
    loadingOpenCodeModels,
    onRefreshOpenCodeModels,
    storage,
    installingWhisper,
    whisperInstallMessage,
    whisperInstallProgress,
    installingOpenCode,
    opencodeInstallMessage,
    opencodeInstallProgress,
    checkingProvider,
    appVersion,
    onInstallWhisper,
    onCancelWhisperInstall,
    onInstallOpenCode,
    onConfigureProvider,
    onRecheckProvider,
    onCleanup,
    onDeleteModel,
    onRefreshStorage,
    cleaning,
    deletingModelId,
    notice
  } = props

  const [tab, setTab] = useState<'transcription' | 'ai' | 'storage' | 'about'>('transcription')

  useEffect(() => {
    if (open) onRefreshStorage()
  }, [open, onRefreshStorage])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const selectedModel = WHISPER_MODELS.find((model) => model.id === settings.modelId)
  const statusReady = Boolean(whisper && whisper.device === settings.transcriptionDevice && whisper.modelId === settings.modelId)
  const statusLoading = !statusReady && !installingWhisper
  const modelReady = statusReady && whisper?.model === 'present'
  const engineReady = statusReady && whisper?.engine === 'present'
  const device = settings.transcriptionDevice

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div className="absolute inset-0 bg-ink-950/70 backdrop-blur-[2px]" aria-hidden="true" onClick={onClose} />
      <aside className="relative flex h-full w-[520px] max-w-[92vw] flex-col border-l border-ink-700 bg-ink-900 shadow-[-24px_0_60px_-30px_rgba(0,0,0,0.85)]">
        <header className="flex items-center justify-between border-b border-ink-700/60 px-5 py-4">
          <div>
            <h2 id="settings-title" className="text-[13px] font-semibold tracking-[-0.01em] text-ink-100">Settings</h2>
            <p className="mt-0.5 text-[10.5px] text-ink-400">Everything runs locally on this computer</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-400 transition-colors duration-150 hover:bg-ink-800 hover:text-ink-100"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </header>

        <nav className="flex gap-1 border-b border-ink-700/60 px-3 py-2">
          {(
            [
              ['transcription', 'Transcription'],
              ['ai', 'AI Summary'],
              ['storage', 'Storage'],
              ['about', 'About']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-md px-3 py-1.5 text-[11.5px] font-medium transition-colors duration-150 ${
                tab === id
                  ? 'bg-ink-750/80 text-ink-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
                  : 'text-ink-400 hover:bg-ink-850 hover:text-ink-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {notice && (
          <div className="mx-5 mt-3 rounded-md border border-emerald-500/25 bg-emerald-500/[0.07] px-3 py-2 text-[10.5px] leading-relaxed text-emerald-200">
            {notice}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-5 py-4">
          {tab === 'transcription' && (
            <div className="space-y-5">
              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <WaveIcon className="h-4 w-4 text-accent-400" />
                    <p className="text-[12px] font-semibold tracking-[-0.005em] text-ink-100">Whisper engine</p>
                  </div>
                </div>
                <p className="mt-1.5 text-[11.5px] leading-[1.65] text-ink-400">
                  CPU and GPU (Vulkan) engines are bundled with the app and installed locally automatically on first launch (or on demand from Settings). GPU mode uses Vulkan and requires a compatible GPU/driver.
                </p>

                <div className="mt-3">
                  <SectionLabel>Transcription device</SectionLabel>
                  <div className="relative mt-1.5">
                    <select
                      value={settings.transcriptionDevice}
                      onChange={(event) => onChange({ transcriptionDevice: event.target.value as TranscriptionDevice })}
                      className="h-9 w-full appearance-none rounded-md border border-ink-650 bg-ink-850 px-3 pr-8 text-[11.5px] text-ink-100 transition-colors duration-150 focus:border-accent-500/60 focus:outline-none focus:ring-2 focus:ring-accent-500/10"
                    >
                      <option value="cpu">CPU (recommended)</option>
                      <option value="gpu">GPU (Vulkan)</option>
                    </select>
                    <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                  </div>
                  <p className="mt-1.5 text-[10.5px] leading-[1.6] text-ink-500">
                    {device === 'gpu'
                      ? 'GPU can be faster on supported systems, but compatibility depends on your GPU and Vulkan drivers.'
                      : 'CPU works on most systems and is the safest default.'}
                  </p>
                </div>

                {device === 'gpu' && (
                  <div className="mt-3">
                    <SectionLabel>Vulkan GPU</SectionLabel>
                    <div className="relative mt-1.5">
                      <select
                        value={settings.vulkanDevice}
                        onChange={(event) => onChange({ vulkanDevice: event.target.value })}
                        className="h-9 w-full appearance-none rounded-md border border-ink-650 bg-ink-850 px-3 pr-8 text-[11.5px] text-ink-100 transition-colors duration-150 focus:border-accent-500/60 focus:outline-none focus:ring-2 focus:ring-accent-500/10"
                      >
                        <option value="auto">Auto (default)</option>
                        {vulkanDevices.length > 0 ? (
                          vulkanDevices.map((d) => (
                            <option key={d.index} value={String(d.index)}>
                              {d.name}
                            </option>
                          ))
                        ) : (
                          <>
                            <option value="0">GPU 0</option>
                            <option value="1">GPU 1</option>
                            <option value="2">GPU 2</option>
                            <option value="3">GPU 3</option>
                          </>
                        )}
                      </select>
                      <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                    </div>
                    <p className="mt-1.5 text-[10.5px] leading-[1.6] text-ink-500">
                      {vulkanDevices.length > 0
                        ? 'Detected Vulkan GPUs are listed by name. If Auto picks the wrong GPU, choose the one you want.'
                        : 'GPU names appear after the GPU engine is installed. On multi-GPU laptops, try a different GPU if Auto fails.'}
                    </p>
                  </div>
                )}

                {statusReady && !engineReady && !installingWhisper && (
                  <Button className="mt-3" size="sm" variant="primary" onClick={onInstallWhisper}>
                    Set up engine (bundled)
                  </Button>
                )}
              </section>

              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <SectionLabel>Model</SectionLabel>
                <div className="relative mt-1.5">
                  <select
                    value={settings.modelId}
                    onChange={(event) => onChange({ modelId: event.target.value })}
                    className="h-9 w-full appearance-none rounded-md border border-ink-650 bg-ink-850 px-3 pr-8 text-[11.5px] text-ink-100 transition-colors duration-150 focus:border-accent-500/60 focus:outline-none focus:ring-2 focus:ring-accent-500/10"
                  >
                    {WHISPER_MODELS.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label} - {formatBytes(model.size)}
                        {model.englishOnly ? '' : ' - multilingual'}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                </div>
                {selectedModel && (
                  <p className="mt-1.5 text-[11.5px] leading-[1.65] text-ink-400">{selectedModel.description}</p>
                )}
                <div className="mt-2 flex items-center gap-2">
                  {statusLoading ? (
                    <Badge tone="neutral">
                      <LoaderIcon className="h-3 w-3 animate-spin" /> Checking
                    </Badge>
                  ) : modelReady ? (
                    <Badge tone="success">
                      <CheckIcon className="h-3 w-3" /> Model ready
                    </Badge>
                  ) : null}
                  {statusReady && selectedModel && !modelReady && !installingWhisper && (
                    <Button size="sm" variant="secondary" onClick={onInstallWhisper}>
                      Download {formatBytes(selectedModel.size)}
                    </Button>
                  )}
                </div>
                {installingWhisper && whisperInstallMessage && (
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 flex-1 text-[10.5px] leading-[1.6] text-accent-400">{whisperInstallMessage}</p>
                      <button
                        type="button"
                        onClick={onCancelWhisperInstall}
                        className="shrink-0 text-[10.5px] font-medium text-ink-400 transition-colors duration-150 hover:text-ink-100"
                      >
                        Cancel
                      </button>
                    </div>
                    {whisperInstallProgress?.detail && (
                      <>
                        <ProgressBar percent={Math.max(0, whisperInstallProgress.detail.percent)} />
                        <p className="text-[10px] tabular-nums text-ink-500">
                          {whisperInstallProgress.detail.total > 0
                            ? `${formatBytes(whisperInstallProgress.detail.received)} / ${formatBytes(whisperInstallProgress.detail.total)} (${whisperInstallProgress.detail.percent}%)`
                            : `${formatBytes(whisperInstallProgress.detail.received)} downloaded`}
                        </p>
                      </>
                    )}
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <SectionLabel>Spoken language</SectionLabel>
                    <p className="mt-1 text-[11px] text-ink-400">English-only models ignore this setting.</p>
                  </div>
                </div>
                <div className="relative mt-2">
                  <select
                    value={settings.language}
                    onChange={(event) => onChange({ language: event.target.value })}
                    disabled={selectedModel?.englishOnly}
                    className="h-9 w-full appearance-none rounded-md border border-ink-650 bg-ink-850 px-3 pr-8 text-[11.5px] text-ink-100 transition-colors duration-150 focus:border-accent-500/60 focus:outline-none focus:ring-2 focus:ring-accent-500/10 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {SUPPORTED_LANGUAGES.map((language) => (
                      <option key={language.id} value={language.id}>
                        {language.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                </div>

                <div className="mt-4 flex items-start justify-between gap-4">
                  <div>
                    <p id="speaker-separation-label" className="text-[12px] font-medium tracking-[-0.003em] text-ink-100">Speaker separation</p>
                    <p className="mt-1 text-[11.5px] leading-[1.65] text-ink-400">
                      Uses stereo channels when a recording has them. Single-channel audio is labelled "Speaker
                      unknown" instead of guessing.
                    </p>
                  </div>
                  <Toggle
                    label="Speaker separation"
                    labelId="speaker-separation-label"
                    checked={settings.speakerDiarization}
                    onChange={(next) => onChange({ speakerDiarization: next })}
                  />
                </div>
              </section>
            </div>
          )}

          {tab === 'ai' && (
            <div className="space-y-5">
              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SparklesIcon className="h-4 w-4 text-accent-400" />
                    <p className="text-[12px] font-semibold tracking-[-0.005em] text-ink-100">OpenCode runtime</p>
                  </div>
                  {installingOpenCode ? (
                    <Badge tone="accent">
                      <LoaderIcon className="h-3 w-3 animate-spin" /> Installing
                    </Badge>
                  ) : opencode?.state === 'present' ? (
                    <Badge tone="success">
                      <CheckIcon className="h-3 w-3" /> v{opencode.version}
                    </Badge>
                  ) : (
                    <Badge tone="warning">
                      <AlertIcon className="h-3 w-3" /> Not installed
                    </Badge>
                  )}
                </div>
                <p className="mt-1.5 text-[11.5px] leading-[1.65] text-ink-400">
                  The official OpenCode CLI is kept inside the app-managed runtime folder. It never touches your global
                  PATH or system installation.
                </p>
                {installingOpenCode && opencodeInstallMessage && (
                  <div className="mt-2 space-y-1.5">
                    <p className="text-[10.5px] leading-[1.6] text-accent-400">{opencodeInstallMessage}</p>
                    {opencodeInstallProgress?.detail && (
                      <>
                        <ProgressBar percent={Math.max(0, opencodeInstallProgress.detail.percent)} />
                        <p className="text-[10px] tabular-nums text-ink-500">
                          {opencodeInstallProgress.detail.total > 0
                            ? `${formatBytes(opencodeInstallProgress.detail.received)} / ${formatBytes(opencodeInstallProgress.detail.total)} (${opencodeInstallProgress.detail.percent}%)`
                            : `${formatBytes(opencodeInstallProgress.detail.received)} downloaded`}
                        </p>
                      </>
                    )}
                  </div>
                )}
                {opencode?.state !== 'present' && !installingOpenCode && (
                  <Button className="mt-3" size="sm" variant="primary" onClick={onInstallOpenCode}>
                    Set up OpenCode (~135 MB)
                  </Button>
                )}
                {opencode?.path && (
                  <p className="mt-2 truncate font-mono text-[10px] text-ink-500" title={opencode.path}>
                    {opencode.path}
                  </p>
                )}
              </section>

              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <SectionLabel>Summary language</SectionLabel>
                <p className="mt-1.5 text-[11.5px] leading-[1.65] text-ink-400">
                  Choose the language of the AI summary. It can differ from the transcript language - the summary is
                  translated for you.
                </p>
                <div className="relative mt-2">
                  <select
                    value={settings.summaryLanguage}
                    onChange={(event) => onChange({ summaryLanguage: event.target.value })}
                    className="h-9 w-full appearance-none rounded-md border border-ink-650 bg-ink-850 px-3 pr-8 text-[11.5px] text-ink-100 transition-colors duration-150 focus:border-accent-500/60 focus:outline-none focus:ring-2 focus:ring-accent-500/10"
                  >
                    {SUMMARY_LANGUAGES.map((language) => (
                      <option key={language.id} value={language.id}>
                        {language.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                </div>
              </section>

              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <div className="flex items-center justify-between gap-3">
                  <SectionLabel>Summary model</SectionLabel>
                  <button
                    type="button"
                    onClick={onRefreshOpenCodeModels}
                    disabled={loadingOpenCodeModels || opencode?.state !== 'present'}
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium text-accent-400 transition-colors duration-150 hover:text-accent-300 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {loadingOpenCodeModels && <LoaderIcon className="h-3 w-3 animate-spin" />}
                    Refresh
                  </button>
                </div>
                <p className="mt-1.5 text-[11.5px] leading-[1.65] text-ink-400">
                  Pick one of the free models included with OpenCode. Automatic lets OpenCode choose one for you.
                </p>
                <div className="relative mt-2">
                  <select
                    value={settings.opencodeModel}
                    onChange={(event) => onChange({ opencodeModel: event.target.value })}
                    className="h-9 w-full appearance-none rounded-md border border-ink-650 bg-ink-850 px-3 pr-8 text-[11.5px] text-ink-100 transition-colors duration-150 focus:border-accent-500/60 focus:outline-none focus:ring-2 focus:ring-accent-500/10 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <option value="">Automatic (OpenCode default)</option>
                    {settings.opencodeModel &&
                      !opencodeModels.some((model) => model.id === settings.opencodeModel) && (
                        <option value={settings.opencodeModel}>{settings.opencodeModel} (unlisted)</option>
                      )}
                    {opencodeModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                </div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-500">
                  {opencode?.state !== 'present'
                    ? 'You can choose a model now; it will be used once the OpenCode runtime is set up.'
                    : loadingOpenCodeModels
                      ? 'Looking up the free models available in OpenCode...'
                      : `${opencodeModels.length} free model${opencodeModels.length === 1 ? '' : 's'} available.`}
                </p>
              </section>

              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-semibold tracking-[-0.005em] text-ink-100">AI provider (optional)</p>
                  {checkingProvider ? (
                    <Badge tone="accent">
                      <LoaderIcon className="h-3 w-3 animate-spin" /> Checking
                    </Badge>
                  ) : opencode?.configured ? (
                    <Badge tone="success">
                      <CheckIcon className="h-3 w-3" /> Connected
                    </Badge>
                  ) : (
                    <Badge tone="neutral">
                      <SparklesIcon className="h-3 w-3" /> Free models
                    </Badge>
                  )}
                </div>
                <p className="mt-1.5 text-[11.5px] leading-[1.65] text-ink-400">
                  {opencode?.configured
                    ? opencode.message
                    : 'OpenCode can write summaries without signing in using its built-in free models. Connect an account only if you want to use your own provider (Google, OpenRouter, OpenAI, Anthropic, ...) and its models.'}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={opencode?.configured ? 'secondary' : 'primary'}
                    onClick={onConfigureProvider}
                    disabled={opencode?.state !== 'present' || installingOpenCode}
                  >
                    {opencode?.configured ? 'Manage provider' : 'Connect provider'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={onRecheckProvider}
                    disabled={checkingProvider || opencode?.state !== 'present'}
                  >
                    Recheck
                  </Button>
                </div>
                <p className="mt-2.5 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-ink-500">
                  <InfoIcon className="mt-0.5 h-3 w-3 shrink-0" />
                  Connecting a provider is optional: it opens a console window running{' '}
                  <code className="text-ink-300">opencode auth login</code>. Credentials are stored by OpenCode, not by
                  Meeting Summarizer.
                </p>
              </section>
            </div>
          )}

          {tab === 'storage' && (
            <div className="space-y-5">
              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <SectionLabel>Application data folder</SectionLabel>
                <p className="mt-1.5 break-all font-mono text-[10.5px] leading-relaxed text-ink-300">
                  {storage?.baseDir ?? '...'}
                </p>
                <p className="mt-2 text-[11.5px] leading-[1.65] text-ink-400">
                  Runtime files, models and temporary audio live here. Your original recordings are never moved or
                  deleted.
                </p>
              </section>

              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <SectionLabel>Temporary audio</SectionLabel>
                    <p className="mt-1 font-mono text-[15px] font-medium tabular-nums tracking-[-0.01em] text-ink-100">
                      {formatBytes(storage?.tempBytes ?? 0)}
                    </p>
                  </div>
                  <div>
                    <SectionLabel>Whisper models</SectionLabel>
                    <p className="mt-1 font-mono text-[15px] font-medium tabular-nums tracking-[-0.01em] text-ink-100">
                      {formatBytes(storage?.modelsBytes ?? 0)}
                    </p>
                  </div>
                </div>
                <Button
                  className="mt-3"
                  size="sm"
                  variant="secondary"
                  loading={cleaning}
                  onClick={onCleanup}
                  disabled={(storage?.tempBytes ?? 0) === 0}
                >
                  Clean temporary files
                </Button>
                <p className="mt-2 text-[10.5px] leading-[1.6] text-ink-500">
                  Temporary audio is also removed automatically after every transcription.
                </p>
              </section>

              <section className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <SectionLabel>Downloaded models</SectionLabel>
                {storage && storage.models.length > 0 ? (
                  <ul className="mt-2 divide-y divide-ink-700/60 overflow-hidden rounded-md border border-ink-700/60">
                    {storage.models.map((model) => {
                      const inUse = model.id === settings.modelId
                      return (
                        <li key={model.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="truncate text-[11.5px] text-ink-100">{model.label}</p>
                              {inUse && <Badge tone="accent">In use</Badge>}
                            </div>
                            <p className="truncate font-mono text-[10px] tabular-nums text-ink-500">
                              {model.fileName} - {formatBytes(model.bytes)}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="danger"
                            loading={deletingModelId === model.id}
                            disabled={deletingModelId !== null}
                            onClick={() => onDeleteModel(model.id)}
                          >
                            Delete
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11.5px] leading-[1.6] text-ink-400">
                    No Whisper models are downloaded. Choose a model in the Transcription tab to download one.
                  </p>
                )}
                <p className="mt-2 text-[10.5px] leading-[1.6] text-ink-500">
                  Deleting a model frees its disk space. You will need to download it again before transcribing with it.
                </p>
              </section>
            </div>
          )}

          {tab === 'about' && (
            <div className="space-y-4 text-[11.5px] leading-[1.7] text-ink-400">
              <div className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <p className="text-[12px] font-semibold tracking-[-0.005em] text-ink-100">Meetsum v{appVersion}</p>
                <p className="mt-2">
                  A local meeting transcription and summarisation tool. Audio is extracted with FFmpeg, transcribed
                  by whisper.cpp and summarised by the OpenCode CLI - all orchestrated locally by this app.
                </p>
              </div>
              <div className="rounded-lg border border-ink-700/70 bg-ink-850/40 p-4">
                <p className="text-[12px] font-semibold tracking-[-0.005em] text-ink-100">Privacy</p>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  <li>Recordings never leave your computer unless you export them.</li>
                  <li>Speech-to-text runs fully offline after the model download.</li>
                  <li>
                    Only the transcript text is sent to your configured AI provider through OpenCode when you generate
                    a summary.
                  </li>
                  <li>No accounts, no cloud sync, no telemetry.</li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}


