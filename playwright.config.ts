import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e', timeout: 120_000, workers: 1,
  use: {
    viewport: { width: 1435, height: 933 },
    permissions: ['clipboard-read', 'clipboard-write'],
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
    screenshot: 'only-on-failure', trace: 'retain-on-failure'
  }
})
