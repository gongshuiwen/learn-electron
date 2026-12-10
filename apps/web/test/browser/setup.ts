import { afterAll, afterEach, beforeAll } from 'vitest'
import { page } from 'vitest/browser'
import { cleanup } from 'vitest-browser-react'
import { clearDocumentTheme } from '@/lib'
import '@/styles/index.css'
import { clearTestClients, consumeAppMounted } from './harness'
import { worker } from './msw'

function clearDraftDatabase(): Promise<void> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase('ashore.chat-drafts')
    request.onsuccess = () => resolve()
    request.onerror = () => resolve()
    request.onblocked = () => resolve()
  })
}

beforeAll(async () => {
  await worker.start({
    onUnhandledFrame({ frame, defaults }) {
      if (frame.protocol !== 'http') return
      const { request } = frame.data as { request: Request }
      if (new URL(request.url).pathname.startsWith('/api/')) defaults.error()
    },
    quiet: true,
  })
})

afterEach(async () => {
  await cleanup()
  await clearTestClients()
  const usedApp = consumeAppMounted()
  if (usedApp) await new Promise((resolve) => setTimeout(resolve, 0))
  worker.resetHandlers()
  window.localStorage.clear()
  window.sessionStorage.clear()
  clearDocumentTheme()
  if (window.location.hash !== '#/') window.history.replaceState(null, '', '#/')
  if (window.innerWidth !== 1280 || window.innerHeight !== 720) await page.viewport(1280, 720)
  if (usedApp) await clearDraftDatabase()
})

afterAll(async () => {
  await worker.stop()
})
