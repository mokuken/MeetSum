/**
 * Shared types and contracts used by the Electron main process, the preload
 * bridge and the React renderer.
 */

export const APP_NAME = 'MeetingSummarizer'

/* ------------------------------------------------------------------ */
/* Transcript                                                          */
/* ------------------------------------------------------------------ */

export interface TranscriptSegment {
  id: number
  /** Start time in milliseconds */
  startMs: number
  /** End time in milliseconds */
  endMs: number
  text: string
  /** Speaker label when the transcription engine could determine one. */
  speaker?: string
}

export interface Transcript {
  segments: TranscriptSegment[]
  language: string
  modelId: string
  createdAt: string
}

/* ------------------------------------------------------------------ */
/* Video metadata                                                      */
/* ------------------------------------------------------------------ */

export interface VideoInfo {
  path: string
  name: string
  /** File size in bytes (0 when unknown) */
  size: number
  /** Duration in ms (0 when the renderer could not determine it) */
  durationMs: number
  /** Extension without the dot, lowercase */
  extension: string
}

/* ------------------------------------------------------------------ */
/* Whisper models                                                      */
/* ------------------------------------------------------------------ */

export interface WhisperModelInfo {
  id: string
  label: string
  /** Size in bytes */
  size: number
  sha256: string
  fileName: string
  /** English-only model */
  englishOnly: boolean
  description: string
}

/** A model that currently occupies disk space in the app-managed models folder. */
export interface InstalledWhisperModel {
  id: string
  label: string
  fileName: string
  bytes: number
}

export const WHISPER_MODELS: WhisperModelInfo[] = [
  {
    id: 'tiny.en',
    label: 'Tiny English',
    size: 77704715,
    sha256: '921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f',
    fileName: 'ggml-tiny.en.bin',
    englishOnly: true,
    description: 'Fastest. Best for short, clear recordings on slow machines.'
  },
  {
    id: 'base.en',
    label: 'Base English',
    size: 147964211,
    sha256: 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002',
    fileName: 'ggml-base.en.bin',
    englishOnly: true,
    description: 'Fast, lightweight. Good accuracy for clear speech.'
  },
  {
    id: 'small.en',
    label: 'Small English',
    size: 487614201,
    sha256: 'c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d',
    fileName: 'ggml-small.en.bin',
    englishOnly: true,
    description: 'Recommended. Strong accuracy for meetings and technical terms.'
  },
  {
    id: 'medium.en',
    label: 'Medium English',
    size: 1533774781,
    sha256: 'cc37e93478338ec7700281a7ac30a10128929eb8f427dda2e865faa8f6da4356',
    fileName: 'ggml-medium.en.bin',
    englishOnly: true,
    description: 'High accuracy. Needs a powerful CPU / more time.'
  },
  {
    id: 'base',
    label: 'Base Multilingual',
    size: 147951465,
    sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
    fileName: 'ggml-base.bin',
    englishOnly: false,
    description: 'Fast multilingual model for non-English meetings.'
  },
  {
    id: 'small',
    label: 'Small Multilingual',
    size: 487601967,
    sha256: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
    fileName: 'ggml-small.bin',
    englishOnly: false,
    description: 'Good multilingual accuracy for mixed-language meetings.'
  },
  {
    id: 'large-v3-turbo',
    label: 'Large v3 Turbo',
    size: 1624555275,
    sha256: '1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69',
    fileName: 'ggml-large-v3-turbo.bin',
    englishOnly: false,
    description: 'Best multilingual accuracy. Requires a powerful machine.'
  }
]

export const DEFAULT_MODEL_ID = 'small.en'

export function getWhisperModel(id: string): WhisperModelInfo {
  return WHISPER_MODELS.find((m) => m.id === id) ?? WHISPER_MODELS.find((m) => m.id === DEFAULT_MODEL_ID)!
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export type OverwritePolicy = 'ask' | 'overwrite' | 'timestamp'
export type TranscriptionDevice = 'cpu' | 'gpu'

export interface AppSettings {
  modelId: string
  /** BCP-47-ish code understood by whisper ("auto" = detect) */
  language: string
  /** Try stereo diarization when the recording has separate channels */
  speakerDiarization: boolean
  /** CPU (default) or GPU-accelerated transcription (Vulkan, when available). */
  transcriptionDevice: TranscriptionDevice
  /** Vulkan device to use when transcriptionDevice is "gpu" ("auto" = let whisper.cpp decide). */
  vulkanDevice: string
  /** Optional explicit OpenCode model ("provider/model"). Empty = OpenCode default */
  opencodeModel: string
  /** Language for the AI summary ("auto" = same language as the transcript). */
  summaryLanguage: string
  /** Ask every time, always overwrite, or always create a new file */
  overwritePolicy: OverwritePolicy
}

export const DEFAULT_SETTINGS: AppSettings = {
  modelId: DEFAULT_MODEL_ID,
  language: 'en',
  speakerDiarization: true,
  transcriptionDevice: 'cpu',
  vulkanDevice: 'auto',
  opencodeModel: '',
  summaryLanguage: 'auto',
  overwritePolicy: 'ask'
}

export const SUPPORTED_LANGUAGES: { id: string; label: string }[] = [
  { id: 'auto', label: 'Auto-detect' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'de', label: 'German' },
  { id: 'it', label: 'Italian' },
  { id: 'pt', label: 'Portuguese' },
  { id: 'nl', label: 'Dutch' },
  { id: 'hi', label: 'Hindi' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'zh', label: 'Chinese' },
  { id: 'ru', label: 'Russian' },
  { id: 'ar', label: 'Arabic' },
  { id: 'tr', label: 'Turkish' },
  { id: 'pl', label: 'Polish' },
  { id: 'uk', label: 'Ukrainian' },
  { id: 'sv', label: 'Swedish' },
  { id: 'da', label: 'Danish' },
  { id: 'fi', label: 'Finnish' },
  { id: 'no', label: 'Norwegian' }
]

/** Languages the AI summary can be written in. "auto" follows the transcript. */
export const SUMMARY_LANGUAGES: { id: string; label: string }[] = [
  { id: 'auto', label: 'Same as transcript' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'de', label: 'German' },
  { id: 'it', label: 'Italian' },
  { id: 'pt', label: 'Portuguese' },
  { id: 'nl', label: 'Dutch' },
  { id: 'hi', label: 'Hindi' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'zh', label: 'Chinese' },
  { id: 'ru', label: 'Russian' },
  { id: 'ar', label: 'Arabic' },
  { id: 'tr', label: 'Turkish' },
  { id: 'pl', label: 'Polish' },
  { id: 'uk', label: 'Ukrainian' },
  { id: 'sv', label: 'Swedish' },
  { id: 'da', label: 'Danish' },
  { id: 'fi', label: 'Finnish' },
  { id: 'no', label: 'Norwegian' },
  { id: 'cs', label: 'Czech' },
  { id: 'sk', label: 'Slovak' },
  { id: 'hu', label: 'Hungarian' },
  { id: 'ro', label: 'Romanian' },
  { id: 'bg', label: 'Bulgarian' },
  { id: 'el', label: 'Greek' },
  { id: 'he', label: 'Hebrew' },
  { id: 'fa', label: 'Persian' },
  { id: 'ur', label: 'Urdu' },
  { id: 'bn', label: 'Bengali' },
  { id: 'ta', label: 'Tamil' },
  { id: 'te', label: 'Telugu' },
  { id: 'mr', label: 'Marathi' },
  { id: 'gu', label: 'Gujarati' },
  { id: 'kn', label: 'Kannada' },
  { id: 'ml', label: 'Malayalam' },
  { id: 'pa', label: 'Punjabi' },
  { id: 'si', label: 'Sinhala' },
  { id: 'th', label: 'Thai' },
  { id: 'vi', label: 'Vietnamese' },
  { id: 'id', label: 'Indonesian' },
  { id: 'ms', label: 'Malay' },
  { id: 'tl', label: 'Filipino' },
  { id: 'sw', label: 'Swahili' },
  { id: 'am', label: 'Amharic' },
  { id: 'yo', label: 'Yoruba' },
  { id: 'ig', label: 'Igbo' },
  { id: 'ha', label: 'Hausa' },
  { id: 'zu', label: 'Zulu' },
  { id: 'af', label: 'Afrikaans' },
  { id: 'ca', label: 'Catalan' },
  { id: 'eu', label: 'Basque' },
  { id: 'gl', label: 'Galician' },
  { id: 'sr', label: 'Serbian' },
  { id: 'hr', label: 'Croatian' },
  { id: 'sl', label: 'Slovenian' },
  { id: 'lt', label: 'Lithuanian' },
  { id: 'lv', label: 'Latvian' },
  { id: 'et', label: 'Estonian' },
  { id: 'is', label: 'Icelandic' },
  { id: 'ga', label: 'Irish' },
  { id: 'cy', label: 'Welsh' },
  { id: 'sq', label: 'Albanian' },
  { id: 'mk', label: 'Macedonian' },
  { id: 'ka', label: 'Georgian' },
  { id: 'hy', label: 'Armenian' },
  { id: 'az', label: 'Azerbaijani' },
  { id: 'kk', label: 'Kazakh' },
  { id: 'uz', label: 'Uzbek' },
  { id: 'mn', label: 'Mongolian' },
  { id: 'ne', label: 'Nepali' },
  { id: 'km', label: 'Khmer' },
  { id: 'lo', label: 'Lao' },
  { id: 'my', label: 'Burmese' },
  { id: 'mt', label: 'Maltese' },
  { id: 'lb', label: 'Luxembourgish' }
]

/* ------------------------------------------------------------------ */
/* Runtime status                                                      */
/* ------------------------------------------------------------------ */

export interface DownloadProgress {
  /** Bytes already downloaded (including any previously cached bytes) */
  received: number
  /** Total bytes, or 0 when the server did not send a length */
  total: number
  /** Percentage 0-100 */
  percent: number
}

export interface RuntimeInstallProgress {
  stage?: 'engine' | 'model'
  message: string
  detail?: DownloadProgress
}

export type EngineState = 'unknown' | 'missing' | 'present'

export interface VulkanDeviceInfo {
  index: number
  name: string
  label: string
}

export interface WhisperRuntimeStatus {
  engine: EngineState
  engineVersion?: string
  device: TranscriptionDevice
  modelId: string
  model: EngineState
  modelBytes: number
  modelSize: number
}

export interface OpenCodeModelInfo {
  /** Model identifier as passed to `opencode run --model` (provider/model). */
  id: string
  /** Human readable label for the settings dropdown. */
  label: string
}

/**
 * Free models offered by OpenCode's hosted provider. Used as the default
 * dropdown list and as a fallback when the runtime cannot enumerate its own
 * catalogue.
 */
export const OPENCODE_FREE_MODELS: OpenCodeModelInfo[] = [
  { id: 'opencode/big-pickle', label: 'Big Pickle' },
  { id: 'opencode/deepseek-v4.1-flash-free', label: 'DeepSeek V4.1 Flash' },
  { id: 'opencode/flint-v1.1-free', label: 'Flint 1.1' },
  { id: 'opencode/hy4-flash-free', label: 'Hy4 Flash' },
  { id: 'opencode/iceman-free', label: 'Iceman' },
  { id: 'opencode/mimo-v2.6-flash-free', label: 'MiMo V2.6 Flash' },
  { id: 'opencode/muse-ember-1.1-free', label: 'Muse Ember 1.1' },
  { id: 'opencode/nemotron-3.5-lightning-free', label: 'Nemotron 3.5 Lightning' },
  { id: 'opencode/nemotron-3.5-super-vl-free', label: 'Nemotron 3.5 Super VL' },
  { id: 'opencode/seaglass-alpha-free', label: 'Seaglass Alpha' },
  { id: 'opencode/subq-savant-1.4-free', label: 'SubQ Savant 1.4' },
  { id: 'opencode/tidepool-alpha-free', label: 'Tidepool Alpha' }
]

export interface OpenCodeRuntimeStatus {
  state: EngineState
  version?: string
  /** Whether an AI provider account is connected (free models work without one). */
  configured: boolean
  providerCount: number
  /** Human readable summary for the settings panel */
  message: string
  path?: string
}

/* ------------------------------------------------------------------ */
/* Progress reports                                                    */
/* ------------------------------------------------------------------ */

export interface TranscribeProgress {
  stage:
    | 'preparing'
    | 'extracting'
    | 'downloading-engine'
    | 'downloading-model'
    | 'transcribing'
    | 'processing'
    | 'done'
    | 'cancelled'
    | 'error'
  /** 0-100 overall progress when known, otherwise -1 */
  percent: number
  message: string
  detail?: DownloadProgress
}

export interface SummarizeProgress {
  stage: 'preparing' | 'checking-runtime' | 'summarizing' | 'processing' | 'done' | 'cancelled' | 'error'
  message: string
}

export interface Summary {
  markdown: string
  model: string
  createdAt: string
}

export interface TranscriptionOutcome {
  transcript: Transcript
  notes: string[]
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

export type ExportKind = 'transcript-txt' | 'transcript-srt' | 'summary-md' | 'summary-txt'

export interface ExportRequest {
  kind: ExportKind
  /** Suggested base filename without a directory */
  suggestedName: string
  content: string
}

export interface ExportResult {
  saved: boolean
  path?: string
}

/* ------------------------------------------------------------------ */
/* Result wrappers                                                     */
/* ------------------------------------------------------------------ */

export interface SessionSnapshot {
  savedAt: string
  video: VideoInfo | null
  transcript: Transcript | null
  notes: string[]
  summary: Summary | null
}

export interface MeetingRecord {
  id: string
  savedAt: string
  name: string
  video: VideoInfo | null
  transcript: Transcript | null
  notes: string[]
  summary: Summary | null
  /** Short AI-generated description shown on the home page. */
  description: string
}

export type Ok<T> = { ok: true; value: T }
export type Err = { ok: false; error: AppError }
export type Result<T> = Ok<T> | Err

export interface AppError {
  code: string
  message: string
  detail?: string
  hint?: string
}

/* ------------------------------------------------------------------ */
/* IPC API exposed on window.meetsum                                   */
/* ------------------------------------------------------------------ */

export interface ElectronAPI {
  platform: string
  appVersion: string
  getAppVersion(): Promise<string>

  pickVideo(): Promise<Result<VideoInfo | null>>
  acceptVideo(filePath: string): Promise<Result<VideoInfo>>
  getPathForFile(file: File): string
  openPath(path: string): Promise<void>
  revealPath(path: string): Promise<void>

  getSettings(): Promise<AppSettings>
  saveSettings(settings: AppSettings): Promise<AppSettings>

  getWhisperStatus(): Promise<WhisperRuntimeStatus>
  listVulkanDevices(): Promise<Result<VulkanDeviceInfo[]>>
  installWhisper(): Promise<Result<WhisperRuntimeStatus>>
  getOpenCodeStatus(): Promise<OpenCodeRuntimeStatus>
  listOpenCodeModels(): Promise<OpenCodeModelInfo[]>
  installOpenCode(): Promise<Result<OpenCodeRuntimeStatus>>
  checkOpenCodeAuth(): Promise<OpenCodeRuntimeStatus>
  openOpenCodeTerminal(): Promise<Result<null>>

  transcribe(videoPath: string, durationMs: number): Promise<Result<TranscriptionOutcome | null>>
  cancelTranscribe(): Promise<void>

  summarize(transcript: Transcript): Promise<Result<Summary | null>>
  cancelSummarize(): Promise<void>
  loadSession(): Promise<SessionSnapshot | null>
  clearSession(): Promise<void>
  listSessions(): Promise<MeetingRecord[]>
  openSession(id: string): Promise<MeetingRecord | null>
  deleteSession(id: string): Promise<void>

  exportFile(request: ExportRequest): Promise<Result<ExportResult>>
  cleanupTemp(): Promise<Result<{ removedBytes: number }>>
  deleteModel(modelId: string): Promise<Result<{ removedBytes: number }>>
  getStorageInfo(): Promise<{
    baseDir: string
    tempBytes: number
    modelsBytes: number
    models: InstalledWhisperModel[]
  }>
  getOpenCodeRuntimeDir(): Promise<string>

  windowMinimize(): Promise<void>
  windowToggleMaximize(): Promise<void>
  windowClose(): Promise<void>
  windowIsMaximized(): Promise<boolean>
  onWindowMaximized(cb: (maximized: boolean) => void): () => void

  onTranscribeProgress(cb: (p: TranscribeProgress) => void): () => void
  onSummarizeProgress(cb: (p: SummarizeProgress) => void): () => void
  onWhisperInstallProgress(cb: (p: RuntimeInstallProgress) => void): () => void
  onOpenCodeInstallProgress(cb: (p: RuntimeInstallProgress) => void): () => void
}

export const IPC = {
  pickVideo: 'video:pick',
  acceptVideo: 'video:accept',
  openPath: 'shell:open',
  revealPath: 'shell:reveal',
  getSettings: 'settings:get',
  saveSettings: 'settings:save',
  whisperStatus: 'whisper:status',
  whisperDevices: 'whisper:devices',
  whisperInstall: 'whisper:install',
  opencodeStatus: 'opencode:status',
  opencodeInstall: 'opencode:install',
  opencodeAuth: 'opencode:auth-check',
  opencodeModels: 'opencode:models',
  opencodeTerminal: 'opencode:terminal',
  transcribe: 'media:transcribe',
  transcribeCancel: 'media:transcribe-cancel',
  transcribeProgress: 'media:transcribe-progress',
  summarize: 'ai:summarize',
  summarizeCancel: 'ai:summarize-cancel',
  summarizeProgress: 'ai:summarize-progress',
  whisperInstallProgress: 'whisper:install-progress',
  opencodeInstallProgress: 'opencode:install-progress',
  loadSession: 'session:load',
  clearSession: 'session:clear',
  listSessions: 'session:list',
  openSession: 'session:open',
  deleteSession: 'session:delete',
  exportFile: 'file:export',
  cleanupTemp: 'storage:cleanup',
  deleteModel: 'storage:delete-model',
  storageInfo: 'storage:info',
  opencodeRuntimeDir: 'opencode:runtime-dir',
  appVersion: 'app:version',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  windowMaximized: 'window:maximized'
} as const
