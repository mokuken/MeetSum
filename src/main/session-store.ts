import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MeetingRecord, Summary, Transcript, VideoInfo } from '../shared/types'
import type { AppPaths } from './paths'

export interface SessionSnapshot {
  savedAt: string
  video: VideoInfo | null
  transcript: Transcript | null
  notes: string[]
  summary: Summary | null
}

interface SessionFile {
  currentId: string | null
  records: MeetingRecord[]
}

const EMPTY: SessionFile = { currentId: null, records: [] }

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function recordName(record: { video: VideoInfo | null; transcript: Transcript | null }): string {
  const fromVideo = record.video?.name?.replace(/\.[^.]+$/, '').trim()
  if (fromVideo) return fromVideo
  const first = record.transcript?.segments?.[0]?.text?.trim()
  if (first) return first.slice(0, 64)
  return 'Untitled meeting'
}

/**
 * Builds a short, human-readable description for the home page.
 * Prefers the AI summary's "Meeting Overview" paragraph; falls back to the
 * opening transcript text so the card is still useful before summarization.
 */
export function describeMeeting(record: { summary: Summary | null; transcript: Transcript | null }): string {
  const fromSummary = extractOverview(record.summary?.markdown ?? '')
  if (fromSummary) return truncate(fromSummary, 160)
  const fromTranscript = (record.transcript?.segments ?? [])
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ')
  if (fromTranscript) return truncate(fromTranscript, 160)
  return 'No summary yet. Open this meeting to generate one.'
}

function extractOverview(markdown: string): string {
  if (!markdown) return ''
  // Grab content under "## Meeting Overview" (or the first paragraph).
  const m = markdown.match(/##\s*Meeting Overview\s*\n+([\s\S]*?)(?:\n##\s|\n#\s|$)/i)
  const block = (m ? m[1] : markdown)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return block
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > 60 ? cut.slice(0, space) : cut).trim()}...`
}

/**
 * Persists meeting sessions locally so users can return to older summaries.
 * Keeps a "current" snapshot for crash recovery and a history of records.
 */
export class SessionStore {
  private readonly file: string

  constructor(paths: AppPaths) {
    this.file = join(paths.baseDir, 'session.json')
  }

  private async read(): Promise<SessionFile> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as unknown
      if (!raw || typeof raw !== 'object') return { ...EMPTY }
      const obj = raw as Partial<SessionFile> & Partial<SessionSnapshot>
      // Migrate legacy single-snapshot format.
      if (!Array.isArray(obj.records)) {
        const legacy = obj as Partial<SessionSnapshot>
        if (legacy.video || legacy.transcript || legacy.summary) {
          const record: MeetingRecord = {
            id: makeId(),
            savedAt: typeof legacy.savedAt === 'string' ? legacy.savedAt : new Date().toISOString(),
            name: recordName({ video: legacy.video ?? null, transcript: legacy.transcript ?? null }),
            video: legacy.video ?? null,
            transcript: legacy.transcript ?? null,
            notes: Array.isArray(legacy.notes) ? legacy.notes : [],
            summary: legacy.summary ?? null,
            description: describeMeeting({
              summary: legacy.summary ?? null,
              transcript: legacy.transcript ?? null
            })
          }
          return { currentId: record.id, records: [record] }
        }
        return { ...EMPTY }
      }
      return {
        currentId: typeof obj.currentId === 'string' ? obj.currentId : null,
        records: obj.records.filter((r): r is MeetingRecord => Boolean(r && typeof r === 'object' && typeof (r as MeetingRecord).id === 'string'))
      }
    } catch {
      return { ...EMPTY }
    }
  }

  private async write(data: SessionFile): Promise<void> {
    try {
      await mkdir(join(this.file, '..'), { recursive: true })
      await writeFile(this.file, JSON.stringify(data), 'utf8')
    } catch {
      // Session persistence is best-effort; never fail a workflow over it.
    }
  }

  async load(): Promise<SessionSnapshot | null> {
    const data = await this.read()
    const record = data.records.find((r) => r.id === data.currentId) ?? data.records[0] ?? null
    if (!record) return null
    return {
      savedAt: record.savedAt,
      video: record.video,
      transcript: record.transcript,
      notes: record.notes,
      summary: record.summary
    }
  }

  async save(snapshot: Omit<SessionSnapshot, 'savedAt'>): Promise<MeetingRecord> {
    const data = await this.read()
    const now = new Date().toISOString()
    const existingIndex = data.currentId ? data.records.findIndex((r) => r.id === data.currentId) : -1
    const base: MeetingRecord =
      existingIndex >= 0
        ? data.records[existingIndex]
        : { id: makeId(), savedAt: now, name: 'Untitled meeting', video: null, transcript: null, notes: [], summary: null, description: '' }

    const next: MeetingRecord = {
      ...base,
      savedAt: now,
      name: recordName({ video: snapshot.video, transcript: snapshot.transcript }),
      video: snapshot.video,
      transcript: snapshot.transcript,
      notes: snapshot.notes,
      summary: snapshot.summary,
      description: describeMeeting({ summary: snapshot.summary, transcript: snapshot.transcript })
    }

    // If this is a fresh recording replacing a different video, start a new record
    // (so older meetings remain accessible).
    if (existingIndex >= 0) {
      const prevVideo = base.video?.path
      const nextVideo = snapshot.video?.path
      const isDifferentVideo = Boolean(prevVideo && nextVideo && prevVideo !== nextVideo)
      const isCleared = !snapshot.transcript && !snapshot.summary && snapshot.video && !base.video
      if (isDifferentVideo) {
        const fresh: MeetingRecord = { ...next, id: makeId(), savedAt: now }
        data.records.unshift(fresh)
        data.currentId = fresh.id
        await this.write(this.cap(data))
        return fresh
      }
      if (isCleared) {
        // fall through to update
      }
      data.records[existingIndex] = next
      data.currentId = next.id
    } else {
      data.records.unshift(next)
      data.currentId = next.id
    }

    await this.write(this.cap(data))
    return next
  }

  async list(): Promise<MeetingRecord[]> {
    const data = await this.read()
    // Only surface meetings that have some content.
    return data.records
      .filter((r) => r.video || r.transcript || r.summary)
      .sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0))
  }

  async get(id: string): Promise<MeetingRecord | null> {
    const data = await this.read()
    return data.records.find((r) => r.id === id) ?? null
  }

  async setCurrent(id: string): Promise<MeetingRecord | null> {
    const data = await this.read()
    const record = data.records.find((r) => r.id === id) ?? null
    if (!record) return null
    data.currentId = id
    await this.write(data)
    return record
  }

  async delete(id: string): Promise<void> {
    const data = await this.read()
    data.records = data.records.filter((r) => r.id !== id)
    if (data.currentId === id) data.currentId = data.records[0]?.id ?? null
    await this.write(data)
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true }).catch(() => undefined)
  }

  private cap(data: SessionFile): SessionFile {
    const MAX = 60
    if (data.records.length > MAX) data.records = data.records.slice(0, MAX)
    return data
  }
}
