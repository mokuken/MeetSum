import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SUMMARY_LANGUAGES, type AppSettings, type SummarizeProgress, type Summary, type Transcript } from '../shared/types'
import { Errors, UserFacingError } from './errors'
import type { OpenCodeRuntime } from './opencode-runtime'
import type { AppPaths } from './paths'
import { runProcess } from './process'
import { formatTimestamp } from './transcription'

const MAX_TRANSCRIPT_CHARS = 380_000

function buildInstructions(summaryLanguage: string): string {
  const target = SUMMARY_LANGUAGES.find((language) => language.id === summaryLanguage)
  const explicitLanguage = target && target.id !== 'auto' ? target.label : null

  const headingNote = explicitLanguage
    ? `\nTranslate the section names below into ${explicitLanguage} as well; the English names are only a reference.`
    : ''

  const languageRule = explicitLanguage
    ? `7. Write the entire summary - including section headings, table headers and labels - in ${explicitLanguage}, even if the meeting transcript is in a different language. Translate the content faithfully; keep people's names, organisation names, product names, numbers and technical terms accurate.`
    : '7. Write the summary in the same language as the meeting transcript.'

  return `# Meeting summarisation instructions

You are an expert meeting analyst. You will receive a meeting transcript as a Markdown file.

Produce a faithful, well-structured meeting summary. Follow every rule below.

## Output format

Respond in GitHub-flavoured Markdown using exactly these sections (omit a section only if the transcript clearly has nothing for it). Use "-" bullets for items. Keep bold labels for people, deadlines and decisions.${headingNote}

## Meeting Overview
A concise paragraph explaining the purpose and outcome of the meeting.

## Participants
A bullet list of people who appear in the transcript. Include a role only when the transcript states one. If the transcript does not reliably identify speakers, write "Speakers were not individually identified in the recording." and list only names that are explicitly mentioned.

## Main Discussion Points
Grouped bullets of the important topics. Include enough detail (numbers, names, product names, technical terms) to be useful without repeating small talk.

## Decisions Made
Bullets of confirmed decisions only. Use "Decision: ..." phrasing and mention who confirmed it when known. If no decisions were made, write "No confirmed decisions were recorded."

## Action Items
A Markdown table with columns: Task | Owner | Deadline. Use "Not specified" when the transcript does not say. If there are no action items, write "No action items were recorded."

## Issues and Concerns
Bullets of problems, risks, open questions and unresolved disagreements.

## Next Steps
Bullets of follow-up activities, including the next meeting if one was mentioned.

## Rules

1. Only use information that appears in the transcript. Never invent facts, names, dates, numbers, roles, owners or deadlines.
2. Preserve important technical terms, product names, organisation names and numbers exactly as spoken.
3. Distinguish clearly between a confirmed decision and a suggestion or idea.
4. Do not omit important discussion points. It is better to be complete than terse.
5. If something is ambiguous or inaudible, say so explicitly (for example "unclear in transcript").
6. Ignore filler words and small talk unless it carries a decision or action.
${languageRule}
8. Do not add a preamble. Start directly with the first section, the meeting overview.
`
}

function buildTranscriptMarkdown(transcript: Transcript): string {
  const speakerAware = transcript.segments.some((segment) => Boolean(segment.speaker))
  const lines: string[] = []
  lines.push(`Model used for transcription: ${transcript.modelId}`)
  lines.push(`Detected language: ${transcript.language}`)
  lines.push(`Speakers identified: ${speakerAware ? 'yes (labels come from stereo channel separation)' : 'no'}`)
  lines.push('')
  lines.push('## Transcript')
  lines.push('')
  for (const segment of transcript.segments) {
    const timestamp = formatTimestamp(segment.startMs)
    const speaker = segment.speaker ? ` ${segment.speaker}:` : ''
    lines.push(`[${timestamp}]${speaker} ${segment.text}`)
  }
  return lines.join('\n')
}

/**
 * Summarises a transcript with the managed OpenCode CLI. The prompt is written
 * to a workspace file and the transcript is attached with `--file`, so even a
 * multi-hour meeting does not hit Windows command-line length limits.
 */
export class Summarizer {
  constructor(
    private readonly paths: AppPaths,
    private readonly runtime: OpenCodeRuntime
  ) {}

  async run(
    transcript: Transcript,
    settings: AppSettings,
    onProgress: (progress: SummarizeProgress) => void,
    signal: AbortSignal
  ): Promise<Summary> {
    onProgress({ stage: 'checking-runtime', message: 'Preparing the AI engine...' })

    await this.runtime.ensureInstalled((event) => {
      const percent = event.detail?.percent
      onProgress({
        stage: 'checking-runtime',
        message: percent !== undefined && percent >= 0 ? `${event.message} (${percent}%)` : event.message
      })
    }, signal)

    if (signal.aborted) throw Errors.cancelled('Summarisation cancelled.')

    const auth = await this.runtime.checkAuth()
    if (!auth.configured) throw Errors.opencodeNotConfigured()

    const jobDir = this.paths.newJobDir('summarize')
    const instructionsPath = join(jobDir, 'instructions.md')
    const transcriptPath = join(jobDir, 'transcript.md')
    const jobId = `${Date.now()}`

    const markdown = buildTranscriptMarkdown(transcript)
    let transcriptBody = markdown
    if (transcriptBody.length > MAX_TRANSCRIPT_CHARS) {
      transcriptBody = `${transcriptBody.slice(0, MAX_TRANSCRIPT_CHARS)}\n\n[... transcript truncated for length ...]`
    }

    await writeFile(instructionsPath, buildInstructions(settings.summaryLanguage), 'utf8')
    await writeFile(transcriptPath, transcriptBody, 'utf8')

    onProgress({ stage: 'summarizing', message: 'OpenCode is reading the transcript...' })

    const args = [
      'run',
      '--format', 'json',
      '--auto',
      '--title', `Meeting summary ${jobId}`,
      '--file', transcriptPath
    ]
    if (settings.opencodeModel.trim()) {
      args.push('--model', settings.opencodeModel.trim())
    }
    args.push(
      `Summarise the meeting transcript attached at ${transcriptPath}. Follow the instructions in ${instructionsPath} exactly. Output only the Markdown summary. Start your response with the first "## " section heading and include no preamble or commentary.`
    )

    let parsed = ''
    let lineBuffer = ''
    let lastEmit = 0
    let streamedError = ''

    const handleLine = (line: string): void => {
      const trimmed = line.trim()
      if (!trimmed) return
      try {
        const event = JSON.parse(trimmed) as {
          type?: string
          part?: { type?: string; text?: string; reason?: string }
          error?: { message?: string; name?: string }
        }
        if (event.type === 'text' && event.part?.type === 'text' && typeof event.part.text === 'string') {
          parsed += event.part.text
        } else if (event.type === 'error' && event.error?.message) {
          streamedError = event.error.message
        }
      } catch {
        // Non-JSON diagnostic line (logs); ignore for output purposes.
      }
    }

    const result = await runProcess(this.runtime.executablePath, args, {
      cwd: jobDir,
      env: {
        ...process.env,
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        OPENCODE_DISABLE_TELEMETRY: '1',
        ELECTRON_RUN_AS_NODE: undefined
      },
      timeoutMs: 45 * 60 * 1000,
      signal,
      maxBuffer: 16 * 1024 * 1024,
      onStdout: (chunk) => {
        lineBuffer += chunk
        const lines = lineBuffer.split(/\r?\n/)
        lineBuffer = lines.pop() ?? ''
        for (const line of lines) handleLine(line)
        const now = Date.now()
        if (now - lastEmit > 250) {
          lastEmit = now
          onProgress({
            stage: 'summarizing',
            message: 'OpenCode is writing the summary...',
            partial: parsed
          })
        }
      },
      onStderr: (chunk) => {
        if (!streamedError) {
          const match = /error[:\s]+(.{0,400})/i.exec(chunk)
          if (match) streamedError = match[1].trim()
        }
      }
    })

    if (lineBuffer.trim()) handleLine(lineBuffer)

    if (result.cancelled) throw Errors.cancelled('Summarisation cancelled.')

    if (result.timedOut) {
      throw Errors.opencodeFailed(
        'The request took longer than 45 minutes.',
        'Try again, or choose a faster model in Settings.'
      )
    }

    if (result.code !== 0) {
      throw classifyOpenCodeFailure(`${result.stderr}\n${result.stdout}\n${streamedError}`)
    }

    const finalText = parsed.trim()
    if (!finalText) {
      throw classifyOpenCodeFailure(`${result.stderr}\n${result.stdout}\n${streamedError}`)
    }

    onProgress({ stage: 'done', message: 'Summary ready.' })

    return {
      markdown: sanitiseSummary(finalText),
      model: settings.opencodeModel.trim() || 'OpenCode default',
      createdAt: new Date().toISOString()
    }
  }
}

/**
 * Turns the many ways OpenCode can fail into actionable, user-facing errors.
 * Never silently swallows a failure.
 */
function classifyOpenCodeFailure(raw: string): UserFacingError {
  const text = raw.replace(/\u001b\[[0-9;]*m/g, '').trim()
  const lower = text.toLowerCase()

  if (/api key|no auth|not authenticated|unauthori[sz]ed|auth.*(required|missing|failed)|401/.test(lower)) {
    return new UserFacingError(
      'OPENCODE_AUTH_FAILED',
      'OpenCode could not authenticate with the AI provider.',
      {
        detail: text.slice(-1500),
        hint: 'Open Settings -> OpenCode and click "Configure provider" to sign in again.'
      }
    )
  }
  if (/quota|rate limit|429|insufficient credits|billing/.test(lower)) {
    return new UserFacingError('OPENCODE_QUOTA', 'The AI provider rejected the request due to quota or rate limits.', {
      detail: text.slice(-1500),
      hint: 'Wait a few minutes or check your provider plan, then try again.'
    })
  }
  if (/model.*not found|unknown model|invalid model|no such model/.test(lower)) {
    return new UserFacingError('OPENCODE_MODEL_UNKNOWN', 'The selected AI model is not available.', {
      detail: text.slice(-1500),
      hint: 'Clear or change the model in Settings -> OpenCode.'
    })
  }
  if (/network|econnrefused|enotfound|fetch failed|timed out|socket/.test(lower)) {
    return Errors.opencodeFailed(text.slice(-1500), 'Check your internet connection, then try again.')
  }
  return Errors.opencodeFailed(text.slice(-2000) || 'OpenCode exited with an unknown error.')
}

/** Keeps Markdown but strips ANSI codes, stray CLI decorations, and model preamble. */
function sanitiseSummary(text: string): string {
  let cleaned = text
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/^\s*```(?:markdown|md)?\s*\n/i, '')
    .replace(/\n```\s*$/, '')
    .trim()

  // Some models ignore "no preamble" and emit chatter before the first heading.
  // The summary is defined to start with a markdown section heading.
  if (!/^#{1,3}\s+/.test(cleaned)) {
    // Find the first heading that looks like the real summary start.
    // Handles both a preamble on its own line(s) and a preamble fused directly
    // before a heading (e.g. "...exactly.## Meeting Overview").
    const headingRe = /#{1,3}\s+[^\s#]/g
    let match: RegExpExecArray | null
    while ((match = headingRe.exec(cleaned)) !== null) {
      if (match.index <= 0) continue
      const prev = cleaned[match.index - 1]
      const atLineStart = prev === '\n' || prev === '\r'
      const afterBoundary = /[.!?:)\]"'\s\u2014\u2013-]/.test(prev)
      if (!atLineStart && !afterBoundary) continue

      const before = cleaned.slice(0, match.index)
      // Avoid cutting into real content that already contains list/table structure.
      if (/^[-*]\s+/m.test(before) || /^\|/m.test(before)) continue

      cleaned = cleaned.slice(match.index).trimStart()
      break
    }
  }

  // Final guard: if a known summary heading exists later, drop anything before it.
  // This catches odd cases (e.g. no space after hashes) without being greedy.
  if (!/^(?:#{1,3}\\s+)?(Meeting Overview|Ringkasan Rapat|会议概述|회의 개요)/i.test(cleaned)) {
    const known = cleaned.match(
      /(^|\\n)(#{1,3}\\s*(?:Meeting Overview|Ringkasan Rapat|会议概述|회의 개요)\\b)/im
    )
    if (known && known.index !== undefined) {
      const idx = known.index + (known[1] ? known[1].length : 0)
      if (idx > 0) cleaned = cleaned.slice(idx).trimStart()
    }
  }

  return cleaned
}
