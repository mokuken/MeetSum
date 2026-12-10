const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

/**
 * npm sometimes finishes installing the `electron` package without actually
 * downloading the Electron binary (postinstall skipped or interrupted). That
 * leaves `electron-vite dev` failing with "Error: Electron uninstall".
 *
 * This postinstall hook verifies the binary is present and, when it is not,
 * re-runs Electron's own installer so `npm install` always yields a runnable
 * dev environment.
 */
const electronDir = path.join(__dirname, '..', 'node_modules', 'electron')
const pathFile = path.join(electronDir, 'path.txt')

if (!fs.existsSync(electronDir)) {
  // Fresh checkout before dependencies are installed: nothing to do.
  process.exit(0)
}

let binaryName = 'electron.exe'
try {
  binaryName = fs.readFileSync(pathFile, 'utf8').trim()
} catch {
  binaryName = ''
}

const binaryPath = binaryName ? path.join(electronDir, 'dist', binaryName) : ''
if (binaryPath && fs.existsSync(binaryPath)) {
  process.exit(0)
}

console.log('[postinstall] Electron binary missing - downloading it now...')
try {
  execFileSync(process.execPath, [path.join(electronDir, 'install.js')], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_SKIP_BINARY_DOWNLOAD: '' }
  })
} catch (error) {
  console.error('[postinstall] Could not download the Electron binary:', error.message)
  console.error('[postinstall] Re-run: node node_modules/electron/install.js')
  process.exit(1)
}
