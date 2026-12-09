/** Builds the custom-protocol URL the renderer uses to play a local video. */
export function toMediaUrl(filePath: string): string {
  const normalised = filePath.replace(/\\/g, '/')
  const encoded = normalised
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')
  return `meetsum-media:///${encoded}`
}
