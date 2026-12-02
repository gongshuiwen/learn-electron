import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const root = fileURLToPath(new URL('../..', import.meta.url))
const channel = process.env.PLAYWRIGHT_CHANNEL || 'chrome'
const localWorkers = Math.min(4, Math.max(2, Math.floor(availableParallelism() / 2)))

export default defineConfig({
  testDir: './test/e2e',
  outputDir: `${root}/.cache/playwright-results`,
  fullyParallel: true,
  workers: process.env.CI ? 2 : localWorkers,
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
})
