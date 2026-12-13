import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, mergeConfig } from 'vite'
import type { ProxyOptions } from 'vite'
import { rendererConfig } from './renderer.config.ts'

const repoRoot = fileURLToPath(new URL('.', import.meta.url))
const webRoot = fileURLToPath(new URL('./apps/web', import.meta.url))
const webOutDir = fileURLToPath(new URL('./out/web', import.meta.url))
const DEFAULT_UI_PORT = 5174

export default defineConfig(({ command, mode }) => {
  if (command === 'serve' && mode === 'ui') {
    return mergeConfig(rendererConfig(), {
      root: webRoot,
      base: './',
      server: { port: DEFAULT_UI_PORT },
    })
  }

  const env = { ...loadEnv(mode, repoRoot, ''), ...process.env }
  const proxy: Record<string, ProxyOptions> = {
    '/api': {
      target: env.APP_SERVER_URL || 'http://127.0.0.1:4318',
      changeOrigin: true,
      headers: env.APP_API_TOKEN ? { Authorization: `Bearer ${env.APP_API_TOKEN}` } : {},
      configure(proxy) {
        // The proxy is the authenticated client. Browser origins are validated by Vite.
        proxy.on('proxyReq', (request) => request.removeHeader('origin'))
      },
    },
  }
  return mergeConfig(rendererConfig(), {
    root: webRoot,
    base: './',
    server: { proxy },
    preview: { proxy },
    build: { outDir: webOutDir, emptyOutDir: true },
  })
})
