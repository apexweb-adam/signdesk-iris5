import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  workers: process.env.CI ? 2 : 4,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4801',
    contextOptions: { reducedMotion: 'reduce' },
    launchOptions: {
      // Set PW_CHROMIUM to use a browser that is already installed.
      executablePath: process.env.PW_CHROMIUM || undefined,
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    },
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 860 } } },
    { name: 'phone', use: { viewport: { width: 375, height: 812 }, hasTouch: true } },
  ],
  webServer: { command: 'node e2e/serve.ts', url: 'http://127.0.0.1:4801/api/config', reuseExistingServer: false },
});
