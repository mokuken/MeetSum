import { readFile, writeFile, rename, rm } from 'node:fs/promises'
import {
  DEFAULT_SETTINGS,
  SUMMARY_LANGUAGES,
  type AppSettings,
  type OverwritePolicy,
  type TranscriptionDevice
} from '../shared/types'
import type { AppPaths } from './paths'

const LANGUAGES = new Set(['auto', 'en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'hi', 'ja', 'ko', 'zh', 'ru', 'ar', 'tr', 'pl', 'uk', 'sv', 'da', 'fi', 'no'])
const SUMMARY_LANGUAGE_IDS = new Set(SUMMARY_LANGUAGES.map((language) => language.id))

function sanitize(raw: unknown): AppSettings {
  const input = (raw ?? {}) as Partial<AppSettings>
  const overwrite: OverwritePolicy =
    input.overwritePolicy === 'overwrite' || input.overwritePolicy === 'timestamp' ? input.overwritePolicy : 'ask'
  const transcriptionDevice: TranscriptionDevice = input.transcriptionDevice === 'gpu' ? 'gpu' : 'cpu'
  const vulkanDevice =
    typeof input.vulkanDevice === 'string' && /^(auto|\d+)$/.test(input.vulkanDevice.trim())
      ? input.vulkanDevice.trim()
      : DEFAULT_SETTINGS.vulkanDevice
  return {
    modelId: typeof input.modelId === 'string' && input.modelId ? input.modelId : DEFAULT_SETTINGS.modelId,
    language: typeof input.language === 'string' && LANGUAGES.has(input.language) ? input.language : DEFAULT_SETTINGS.language,
    speakerDiarization:
      typeof input.speakerDiarization === 'boolean' ? input.speakerDiarization : DEFAULT_SETTINGS.speakerDiarization,
    transcriptionDevice,
    vulkanDevice,
    opencodeModel: typeof input.opencodeModel === 'string' ? input.opencodeModel.trim() : '',
    summaryLanguage:
      typeof input.summaryLanguage === 'string' && SUMMARY_LANGUAGE_IDS.has(input.summaryLanguage)
        ? input.summaryLanguage
        : DEFAULT_SETTINGS.summaryLanguage,
    overwritePolicy: overwrite
  }
}

export class SettingsStore {
  private cache: AppSettings | null = null

  constructor(private readonly paths: AppPaths) {}

  async load(): Promise<AppSettings> {
    if (this.cache) return this.cache
    try {
      const raw = JSON.parse(await readFile(this.paths.settingsFile, 'utf8'))
      this.cache = sanitize(raw)
    } catch {
      this.cache = { ...DEFAULT_SETTINGS }
    }
    return this.cache
  }

  async save(patch: Partial<AppSettings>): Promise<AppSettings> {
    const current = await this.load()
    const next = sanitize({ ...current, ...patch })
    this.cache = next
    const tmp = `${this.paths.settingsFile}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(next, null, 2), 'utf8')
    try {
      await rename(tmp, this.paths.settingsFile)
    } catch {
      // Windows can refuse an atomic rename while another handle is open.
      await writeFile(this.paths.settingsFile, JSON.stringify(next, null, 2), 'utf8')
      await rm(tmp, { force: true }).catch(() => undefined)
    }
    return next
  }
}
