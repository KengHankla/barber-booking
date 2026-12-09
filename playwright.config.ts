import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3101',
    ...devices['iPhone 13'],
    viewport: { width: 375, height: 812 },
    timezoneId: 'Asia/Bangkok',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: 'node node_modules/next/dist/bin/next start -p 3101',
    url: 'http://localhost:3101',
    reuseExistingServer: true,
    timeout: 120_000,
    gracefulShutdown: { signal: 'SIGINT', timeout: 5_000 },
  },
});
