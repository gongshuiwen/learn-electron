import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test'
import { preview, type PreviewServer } from 'vite'
import { startServer, type ServerOptions } from '../../../../server/src/server.ts'

export interface RealBackendOptions {
  browser: Browser
  prefix: string
  token: string
  serverOptions?: Omit<ServerOptions, 'token' | 'dataDir'>
  contextOptions?: BrowserContextOptions
}

export interface RealBackendFixture {
  page: Page
  context: BrowserContext
  url: string
  errors: string[]
  restartBackend: () => Promise<void>
  close: () => Promise<void>
}

export async function startWebWithBackend({
  browser,
  prefix,
  token,
  serverOptions,
  contextOptions,
}: RealBackendOptions): Promise<RealBackendFixture> {
  const dataDir = await mkdtemp(join(tmpdir(), prefix))
  const options: ServerOptions = { token, dataDir, ...serverOptions }
  let backend = await startServer(options)
  let restarting = Promise.resolve()
  let web: PreviewServer | undefined
  let context: BrowserContext | undefined

  try {
    web = await preview({
      configFile: false,
      root: fileURLToPath(new URL('../../../', import.meta.url)),
      build: { outDir: fileURLToPath(new URL('../../../../../out/web/', import.meta.url)) },
      preview: {
        port: 0,
        host: '127.0.0.1',
        proxy: {
          '/api': {
            target: backend.url,
            changeOrigin: true,
            configure(proxy) {
              proxy.on('proxyReq', (request) => {
                request.removeHeader('origin')
                request.setHeader('Authorization', `Bearer ${token}`)
              })
            },
          },
        },
      },
    })
    const url = web.resolvedUrls?.local[0]
    if (!url) throw new Error('Vite preview server did not expose a local URL')
    context = await browser.newContext(contextOptions)
    context.setDefaultTimeout(10_000)
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))

    return {
      page,
      context,
      url,
      errors,
      async restartBackend() {
        const port = Number(new URL(backend.url).port)
        restarting = (async () => {
          await backend.close()
          backend = await startServer({ ...options, port })
        })()
        await restarting
      },
      async close() {
        await context?.close().catch(() => {})
        await web?.close().catch(() => {})
        await restarting.catch(() => {})
        await backend.close().catch(() => {})
        expect(dirname(resolve(dataDir))).toBe(resolve(tmpdir()))
        await rm(dataDir, { recursive: true, force: true })
      },
    }
  } catch (error) {
    await context?.close().catch(() => {})
    await web?.close().catch(() => {})
    await backend.close().catch(() => {})
    await rm(dataDir, { recursive: true, force: true })
    throw error
  }
}
