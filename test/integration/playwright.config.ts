import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const root = fileURLToPath(new URL('../..', import.meta.url))
const channel = process.env.PLAYWRIGHT_CHANNEL || 'chrome'

export default defineConfig({
  testDir: '.',
  outputDir: `${root}/.cache/playwright-integration-results`,
  fullyParallel: true,
  workers: 2,
  timeout: 120_000,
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
})
