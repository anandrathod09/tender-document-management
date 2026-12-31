import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite'

// The app version shown in the footer: the root package.json is the one place it is kept.
const rootPackage = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
) as { version: string }

/** Short commit id of this build (APP_COMMIT wins, for builds made outside git). */
function buildCommit(): string {
  if (process.env.APP_COMMIT) return process.env.APP_COMMIT.slice(0, 12)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return ''
  }
}

/**
 * The customer guide (docs/Tender-Flow.pdf, built by `npm run docs:pdf`) at
 * /guide/Tender-Flow.pdf, so screens can link to it. Copied into each build
 * and served straight from docs/ while developing, so there is one copy.
 */
const guidePdf = fileURLToPath(new URL('../../docs/Tender-Flow.pdf', import.meta.url))
function tenderFlowGuide(): Plugin {
  return {
    name: 'tender-flow-guide',
    configureServer(server) {
      server.middlewares.use('/guide/Tender-Flow.pdf', (_req, res) => {
        res.setHeader('Content-Type', 'application/pdf')
        res.end(readFileSync(guidePdf))
      })
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'guide/Tender-Flow.pdf',
        source: readFileSync(guidePdf),
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), tailwindcss(), tenderFlowGuide()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  define: {
    __APP_VERSION__: JSON.stringify(rootPackage.version),
    __APP_COMMIT__: JSON.stringify(buildCommit()),
    __APP_BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  server: {
    port: 5173,
    // Open acme.localhost:5173, owner.localhost:5173 etc. (.localhost names reach this computer).
    proxy: {
      // changeOrigin stays false so the API sees the original host (acme.localhost)
      // and knows which client the request is for — the same as nginx in production.
      '/api': { target: 'http://localhost:4000', changeOrigin: false },
    },
  },
  build: {
    sourcemap: true,
  },
})
