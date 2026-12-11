import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Vite needs inline scripts for HMR in development, but packaged builds do not.
 * Strip the inline allowance from the shipped HTML so production only runs
 * same-origin scripts.
 */
function tightenProductionCsp() {
  return {
    name: 'tighten-production-csp',
    apply: 'build' as const,
    transformIndexHtml(html: string) {
      return html
        .replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
        // WebSockets are only used by Vite's dev server; production needs no network.
        .replace("connect-src 'self' ws: wss:", "connect-src 'self'")
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') },
        // Sandboxed preload scripts must be CommonJS. Emitting `.cjs` also
        // keeps them loadable even though package.json sets "type": "module".
        output: { format: 'cjs', entryFileNames: 'index.cjs' }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), tailwindcss(), tightenProductionCsp()],
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared'),
        '@renderer': resolve(__dirname, 'src/renderer/src')
      }
    },
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/renderer/index.html') }
      }
    }
  }
})
