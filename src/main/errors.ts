import type { AppError } from '../shared/types'

export class UserFacingError extends Error {
  readonly code: string
  readonly hint?: string
  readonly detail?: string

  constructor(code: string, message: string, options?: { hint?: string; detail?: string; cause?: unknown }) {
    super(message, options?.cause ? { cause: options.cause } : undefined)
    this.name = 'UserFacingError'
    this.code = code
    this.hint = options?.hint
    this.detail = options?.detail
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof UserFacingError) {
    return { code: error.code, message: error.message, hint: error.hint, detail: error.detail }
  }
  if (error instanceof Error) {
    return {
      code: 'UNEXPECTED_ERROR',
      message: error.message || 'An unexpected error occurred.',
      detail: error.stack
    }
  }
  return { code: 'UNEXPECTED_ERROR', message: String(error) }
}

/** Common, user-friendly error constructors. */
export const Errors = {
  unsupportedVideo: (extension: string) =>
    new UserFacingError(
      'UNSUPPORTED_VIDEO',
      `"${extension || 'unknown'}" video files are not supported.`,
      { hint: 'Use an MP4, MKV, MOV, WebM, AVI, MPEG or M4V recording.' }
    ),
  videoMissing: (path: string) =>
    new UserFacingError('VIDEO_MISSING', 'The selected recording could not be found.', {
      detail: path,
      hint: 'The file may have been moved or deleted. Choose it again.'
    }),
  corruptedVideo: (detail?: string) =>
    new UserFacingError('CORRUPTED_VIDEO', 'The recording could not be read. It may be corrupted.', {
      detail,
      hint: 'Try re-exporting the recording or using a different file.'
    }),
  audioExtractionFailed: (detail?: string) =>
    new UserFacingError('AUDIO_EXTRACTION_FAILED', 'Could not extract audio from the recording.', {
      detail,
      hint: 'The file may be damaged or use an unsupported audio codec.'
    }),
  audioHasNoSound: () =>
    new UserFacingError('AUDIO_EMPTY', 'The recording does not appear to contain any audio.', {
      hint: 'Verify the video is not muted or missing its audio track.'
    }),
  whisperUnavailable: (detail?: string) =>
    new UserFacingError('WHISPER_ENGINE_MISSING', 'The Whisper transcription engine is not installed yet.', {
      detail,
      hint: 'Open Settings and click "Set up transcription" to download it (about 40 MB).'
    }),
  modelDownloadFailed: (model: string, detail?: string) =>
    new UserFacingError('MODEL_DOWNLOAD_FAILED', `Could not download the ${model} transcription model.`, {
      detail,
      hint: 'Check your internet connection and try again. Downloads resume from where they stopped.'
    }),
  transcriptionFailed: (detail?: string) =>
    new UserFacingError('TRANSCRIPTION_FAILED', 'Transcription failed.', {
      detail,
      hint: 'Try a different (smaller) model, or shorten the recording.'
    }),
  transcriptionEmpty: () =>
    new UserFacingError('TRANSCRIPTION_EMPTY', 'No speech was detected in this recording.', {
      hint: 'Make sure the meeting audio is audible and not silent for long stretches.'
    }),
  opencodeMissing: () =>
    new UserFacingError('OPENCODE_MISSING', 'The portable OpenCode runtime is not installed yet.', {
      hint: 'Open Settings and click "Set up OpenCode" to download it (about 135 MB).'
    }),
  opencodeInitFailed: (detail?: string) =>
    new UserFacingError('OPENCODE_INIT_FAILED', 'OpenCode could not be initialized.', {
      detail,
      hint: 'Try removing the runtime from Settings and setting it up again.'
    }),
  opencodeNotConfigured: () =>
    new UserFacingError(
      'OPENCODE_NOT_CONFIGURED',
      'OpenCode has no AI provider configured.',
      {
        hint: 'Open Settings -> OpenCode and click "Configure provider" to sign in to an AI provider (for example Google or OpenRouter).'
      }
    ),
  opencodeFailed: (detail?: string, hint?: string) =>
    new UserFacingError('OPENCODE_FAILED', 'OpenCode could not generate a summary.', {
      detail,
      hint: hint ?? 'Check the provider configuration and your internet connection, then try again.'
    }),
  cancelled: (message = 'Operation cancelled.') =>
    new UserFacingError('CANCELLED', message, { hint: 'Nothing was changed. You can start again at any time.' }),
  insufficientResources: (detail?: string) =>
    new UserFacingError('INSUFFICIENT_RESOURCES', 'The system is running low on memory.', {
      detail,
      hint: 'Close other applications or choose a smaller transcription model.'
    }),
  unsupportedPlatform: () =>
    new UserFacingError('UNSUPPORTED_PLATFORM', 'This build only supports Windows x64.', {
      hint: 'Build a matching runtime distribution for your platform.'
    })
}
