import { execFileSync } from 'node:child_process';
import { defineConfig, devices } from '@playwright/test';

/**
 * README screenshots: Playwright against `next start`, every API call mocked from e2e/screenshots/fixtures.ts, so no
 * backend is needed. Run `npm run build` first, then `npm run screenshots`. Not part of `npm run test:e2e`.
 *
 * SCREENSHOT_BROWSER_CHANNEL=msedge (or chrome) uses an installed browser instead of Playwright's bundled Chromium.
 */

/** Asks the OS for a free port. Synchronous, because a config file cannot await. */
function freePort(): number {
  const script = "const s=require('net').createServer().listen(0,()=>{console.log(s.address().port);s.close()})";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}

// Workers load this file again after the runner has started the server, so the port is kept in the environment.
const port = Number(process.env.SCREENSHOT_PORT ?? (process.env.SCREENSHOT_PORT = String(freePort())));
const channel = process.env.SCREENSHOT_BROWSER_CHANNEL || undefined;

export default defineConfig({
  testDir: './e2e/screenshots',
  testMatch: /.*\.screenshots\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: './test-results/screenshots',
  use: {
    baseURL: `http://localhost:${port}`,
    ...devices['Desktop Chrome'],
    channel,
    // 1280 wide keeps the text large once GitHub scales the image to its column; 2x keeps it sharp.
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
  },
  projects: [{ name: 'screenshots' }],
  webServer: {
    command: 'npm start',
    url: `http://localhost:${port}/login`,
    env: { PORT: String(port), NEXT_TELEMETRY_DISABLED: '1' },
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
