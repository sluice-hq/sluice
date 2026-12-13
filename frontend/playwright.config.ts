import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  // The README screenshot spec has its own config (playwright.screenshots.config.ts) and never runs here.
  testIgnore: '**/screenshots/**',
  use: {
    baseURL: process.env.SLUICE_DASHBOARD_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  projects: [
    // Signs up the one user, project, pipeline, asset and run that the signed-in specs share. The API allows
    // only 5 sign-ups per client address per 15 minutes, so specs cannot each create their own user.
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', testIgnore: [/.*\.setup\.ts/, /[\\/]screenshots[\\/]/], dependencies: ['setup'] },
  ],
});
