const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')

/**
 * Prepares build resources for packaging.
 * - Copies ffmpeg-static binary into buildResources/ffmpeg
 * - Downloads/pins bundled whisper.cpp engines into buildResources/whisper/{cpu,gpu}
 */

const WHISPER_BUNDLES = {
  cpu: {
    id: 'b5907',
    version: '1.9.x',
    url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
    sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b',
    size: 9168428
  },
  gpu: {
    id: 'eviscerations-vulkan-v1.8.4',
    version: 'v1.8.4 (Vulkan)',
    url: 'https://github.com/eviscerations/whisper-windows-mcp/releases/download/v1.4.0/whisper-vulkan-win-x64.zip',
    sha256: '8913366b0d97764767bacaf73b23e433563ab97dee6ce9550460a54215669ddb',
    size: 18134501
  }
}

async function main() {
  await prepareFfmpeg()
  await prepareWhisperBundle('cpu', WHISPER_BUNDLES.cpu)
  await prepareWhisperBundle('gpu', WHISPER_BUNDLES.gpu)
}

async function prepareFfmpeg() {
  const ffmpegPath = require('ffmpeg-static')
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
    throw new Error('ffmpeg-static binary not found. Did npm install succeed?')
  }
  const destDir = path.join(__dirname, '..', 'buildResources', 'ffmpeg')
  fs.mkdirSync(destDir, { recursive: true })
  const dest = path.join(destDir, path.basename(ffmpegPath))
  fs.copyFileSync(ffmpegPath, dest)
  console.log(`Copied ffmpeg to ${dest}`)
}

async function prepareWhisperBundle(device, bundle) {
  const destDir = path.join(__dirname, '..', 'buildResources', 'whisper', device)
  const markerPath = path.join(destDir, '.engine-build.json')
  const cliPath = path.join(destDir, 'whisper-cli.exe')
  const dllPath = path.join(destDir, 'ggml-vulkan.dll')

  const hasRequiredFiles = fs.existsSync(cliPath) && (device !== 'gpu' || fs.existsSync(dllPath))
  if (hasRequiredFiles && fs.existsSync(markerPath)) {
    try {
      const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'))
      if (marker.id === bundle.id) {
        console.log(`Whisper ${device.toUpperCase()} bundle already prepared (${bundle.id})`)
        return
      }
    } catch {}
  }

  const tmpZip = path.join(__dirname, '..', 'buildResources', `whisper-${device}-${bundle.id}.zip`)
  const extractDir = path.join(__dirname, '..', 'buildResources', `whisper-${device}-extract-${Date.now()}`)
  fs.mkdirSync(path.dirname(tmpZip), { recursive: true })

  console.log(`Downloading Whisper ${device.toUpperCase()} bundle: ${bundle.url}`)
  await downloadFile(bundle.url, tmpZip)
  const actual = await sha256File(tmpZip)
  if (actual !== bundle.sha256) {
    await fsp.rm(tmpZip, { force: true })
    throw new Error(`Whisper ${device.toUpperCase()} bundle checksum mismatch. Expected ${bundle.sha256}, got ${actual}`)
  }

  await fsp.rm(extractDir, { recursive: true, force: true })
  await fsp.mkdir(extractDir, { recursive: true })
  await extractZip(tmpZip, extractDir)

  const cli = await findFile(extractDir, (name) => name.toLowerCase() === 'whisper-cli.exe')
  if (!cli) throw new Error(`whisper-cli.exe not found in Whisper ${device.toUpperCase()} bundle`)
  const sourceDir = path.dirname(cli)

  await fsp.rm(destDir, { recursive: true, force: true })
  await fsp.mkdir(destDir, { recursive: true })
  await copyDirContents(sourceDir, destDir)
  await fsp.writeFile(
    markerPath,
    JSON.stringify({ id: bundle.id, version: bundle.version, url: bundle.url, device }, null, 2),
    'utf8'
  )

  await fsp.rm(tmpZip, { force: true }).catch(() => {})
  await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {})
  console.log(`Prepared Whisper ${device.toUpperCase()} bundle at ${destDir}`)
}

function downloadFile(url, destination) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(destination)
    const request = (currentUrl) => {
      const lib = currentUrl.startsWith('https:') ? require('node:https') : require('node:http')
      lib.get(currentUrl, { headers: { 'User-Agent': 'Meetsum-Build/1.0' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume()
          request(res.headers.location)
          return
        }
        if (res.statusCode !== 200) {
          res.resume()
          reject(new Error(`Download failed: HTTP ${res.statusCode} for ${currentUrl}`))
          return
        }
        res.pipe(file)
        file.on('finish', () => file.close(resolve))
      }).on('error', (err) => {
        file.destroy()
        fs.rmSync(destination, { force: true })
        reject(err)
      })
    }
    request(url)
  })
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

function extractZip(zipPath, destination) {
  return new Promise((resolve, reject) => {
    const script = [
      "$ErrorActionPreference = 'Stop'",
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destination.replace(/'/g, "''")}' -Force`
    ].join('; ')
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { stdio: 'ignore' })
    child.on('error', reject)
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`Expand-Archive failed (${code})`)))
  })
}

async function findFile(dir, predicate, maxDepth = 4) {
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isFile() && predicate(entry.name)) return full
  }
  if (maxDepth <= 0) return null
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = await findFile(path.join(dir, entry.name), predicate, maxDepth - 1)
      if (found) return found
    }
  }
  return null
}

async function copyDirContents(from, to) {
  const entries = await fsp.readdir(from, { withFileTypes: true })
  for (const entry of entries) {
    const src = path.join(from, entry.name)
    const dst = path.join(to, entry.name)
    await fsp.cp(src, dst, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
