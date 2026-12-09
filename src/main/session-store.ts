import { readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Summary, Transcript, VideoInfo } from '../shared/types'
import type { AppPaths } from './paths'

export interface SessionSnapshot {
  savedAt: string
  video: VideoInfo | null
  transcript: Transcript | null
  notes: string[]
  summary: Summary | null
}

/**
 * Persists the last working session so a long transcription is not lost if the
 * window is closed accidentally. This is local-only and never uploaded.
 */
export class SessionStore {
  private readonly file: string

  constructor(paths: AppPaths) {
    this.file = join(paths.baseDir, 'session.json')
  }

  async load(): Promise<SessionSnapshot | null> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as SessionSnapshot
      if (!raw || typeof raw !== 'object') return null
      return raw
    } catch {
      return null
    }
  }

  async save(snapshot: Omit<SessionSnapshot, 'savedAt'>): Promise<void> {
    const payload: SessionSnapshot = { savedAt: new Date().toISOString(), ...snapshot }
    try {
      await writeFile(this.file, JSON.stringify(payload), 'utf8')
    } catch {
      // Session persistence is best-effort; never fail a workflow over it.
    }
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true }).catch(() => undefined)
  }
}
