import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const root = fileURLToPath(new URL('../..', import.meta.url))
const channel = process.env.PLAYWRIGHT_CHANNEL || 'chrome'

export default defineConfig({
  testDir: './test/e2e',
  outputDir: `${root}/.cache/playwright-results`,
  fullyParallel: false,
  workers: 2,
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  reporter: [['list']],
  use: {
    browserName: 'chromium',
    channel,
    headless: true,
    actionTimeout: 8_000,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'web',
      testIgnore: ['**/integration/**'],
    },
    {
      name: 'integration',
      testMatch: ['**/integration/**/*.spec.ts'],
      timeout: 120_000,
    },
  ],
})
