/**
 * Builds the custom-protocol URL the renderer uses to play a local video.
 *
 * The real path stays in the URL pathname and a fixed host is used because a bare
 * drive letter would otherwise be parsed as the URL host on Windows
 * (`meetsum-media://c/...`), silently dropping the `C:` and breaking playback.
 */
export function toMediaUrl(filePath: string): string {
  const normalised = filePath.replace(/\\/g, '/')
  const encoded = normalised
    .split('/')
    .map((part, index) => (index === 0 ? part : encodeURIComponent(part)))
    .join('/')
  return `meetsum-media://local/${encoded}`
}
