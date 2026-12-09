const fs = require('node:fs')
const path = require('node:path')

/**
 * Copies the ffmpeg-static binary into buildResources/ffmpeg so
 * electron-builder can include it in extraResources. electron-builder does not
 * reliably run this script on its own, so run it manually before packaging.
 */
const ffmpegPath = require('ffmpeg-static')
if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
  throw new Error('ffmpeg-static binary not found. Did npm install succeed?')
}

const destDir = path.join(__dirname, '..', 'buildResources', 'ffmpeg')
fs.mkdirSync(destDir, { recursive: true })
const dest = path.join(destDir, path.basename(ffmpegPath))
fs.copyFileSync(ffmpegPath, dest)
console.log(`Copied ffmpeg to ${dest}`)
