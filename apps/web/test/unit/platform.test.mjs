import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { build } from 'esbuild'

test('web external URL opening rejects forbidden destinations and preserves window options', async () => {
  const bundled = await build({
    entryPoints: [fileURLToPath(new URL('../../src/platform/web.ts', import.meta.url))],
    bundle: true,
    platform: 'browser',
    format: 'cjs',
    write: false,
  })
  const opened = []
  const module = { exports: {} }
  runInNewContext(bundled.outputFiles[0].text, {
    module,
    URL,
    window: {
      matchMedia: () => ({ matches: false }),
      open: (...args) => opened.push(args),
    },
  })
  const { webPlatform } = module.exports
  await webPlatform.openExternalUrl('https://chatgpt.com/settings/usage')
  await assert.rejects(webPlatform.openExternalUrl('https://evil.example'), /不允许的 ChatGPT 地址/)
  assert.deepEqual(opened, [
    ['https://chatgpt.com/settings/usage', '_blank', 'noopener,noreferrer'],
  ])
})
