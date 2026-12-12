import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { msw } from 'msw/vite'
import { defineConfig } from 'vitest/config'
import { rendererConfig } from '../../renderer.config.ts'

const webRoot = fileURLToPath(new URL('.', import.meta.url))
const alias = { '@': fileURLToPath(new URL('./src', import.meta.url)) }
const channel = process.env.PLAYWRIGHT_CHANNEL || 'chrome'
const renderer = rendererConfig()

export default defineConfig({
  test: {
    attachmentsDir: fileURLToPath(new URL('../../.cache/vitest-attachments', import.meta.url)),
    projects: [
      {
        ...(renderer.define ? { define: renderer.define } : {}),
        resolve: { alias },
        test: {
          name: 'unit',
          root: webRoot,
          environment: 'node',
          include: ['test/unit/**/*.test.ts'],
        },
      },
      {
        ...(renderer.define ? { define: renderer.define } : {}),
        resolve: { alias },
        plugins: [...(renderer.plugins ?? []), msw({ mode: 'worker-only' })],
        optimizeDeps: {
          include: [
            'react',
            'react-dom/client',
            '@base-ui/react/alert-dialog',
            '@base-ui/react/button',
            '@base-ui/react/checkbox',
            '@base-ui/react/collapsible',
            '@base-ui/react/combobox',
            '@base-ui/react/context-menu',
            '@base-ui/react/csp-provider',
            '@base-ui/react/dialog',
            '@base-ui/react/input',
            '@base-ui/react/menu',
            '@base-ui/react/merge-props',
            '@base-ui/react/popover',
            '@base-ui/react/radio',
            '@base-ui/react/radio-group',
            '@base-ui/react/select',
            '@base-ui/react/separator',
            '@base-ui/react/switch',
            '@base-ui/react/tabs',
            '@base-ui/react/toggle',
            '@base-ui/react/toggle-group',
            '@base-ui/react/tooltip',
            '@base-ui/react/use-render',
            '@tanstack/react-query',
            'lucide-react',
            'zod',
            'react-markdown',
            'remark-gfm',
          ],
        },
        test: {
          name: 'browser',
          root: webRoot,
          attachmentsDir: fileURLToPath(
            new URL('../../.cache/vitest-attachments', import.meta.url),
          ),
          include: ['test/browser/**/*.test.tsx'],
          setupFiles: ['test/browser/setup.ts'],
          browser: {
            enabled: true,
            headless: true,
            viewport: { width: 1280, height: 720 },
            provider: playwright({
              launchOptions: { channel },
            }),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
})
