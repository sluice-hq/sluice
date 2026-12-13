import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PROJECT_ID, resolveBackend, session } from './fixtures';

/**
 * Regenerates the README screenshots in docs/screenshots. Run `npm run screenshots` (it needs `npm run build` first).
 * The spec has its own Playwright config, so `npm run test:e2e` never runs it. No backend is involved: every
 * /api request is answered from fixtures.ts, and a request the fixtures do not know fails the test.
 */

const OUTPUT_DIR = resolve(process.cwd(), '..', 'docs', 'screenshots');
// Images are 2x, so four times the pixels of the viewport.
const MAX_BYTES = 400 * 1024;
const THEMES = ['light', 'dark'] as const;

interface Shot {
  name: string;
  path: string;
  /** Console pages need the session cookies; the landing and sign-in pages must be seen signed out. */
  signedIn: boolean;
  /** Something that is only on screen once the page has its data. */
  ready: (page: Page) => Promise<void>;
  /** Extra steps after load, before the picture. */
  prepare?: (page: Page) => Promise<void>;
  /** Take the full page down to the bottom of this element, so the picture never ends mid-section. */
  clipTo?: (page: Page) => Locator;
}

// Pages shown in the README today. Sign-in joins once its redesign lands, so the committed images never show a page
// mid-redesign. Add a name here to capture it again.
const README_PAGES = new Set(['landing', 'overview', 'decisions', 'media', 'policies', 'processors']);

const ALL_SHOTS: Shot[] = [
  {
    name: 'landing', path: '/', signedIn: false,
    ready: (page) => expect(page.getByRole('heading', { level: 1 })).toBeVisible(),
    // The hero, the run example and the three facts under it.
    clipTo: (page) => page.locator('main > section').nth(2),
  },
  { name: 'login', path: '/login', signedIn: false, ready: (page) => expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible() },
  { name: 'overview', path: '/app', signedIn: true, ready: (page) => expect(page.getByRole('link', { name: 'oak-dresser-front.jpg' }).or(page.getByText('oak-dresser-front.jpg')).first()).toBeVisible() },
  { name: 'decisions', path: '/decisions', signedIn: true, ready: (page) => expect(page.getByText('Showing 1-20 of 1,237 decisions')).toBeVisible() },
  { name: 'media', path: '/media', signedIn: true, ready: (page) => expect(page.getByRole('link', { name: 'oak-dresser-front.jpg' })).toBeVisible() },
  { name: 'processors', path: '/processors', signedIn: true, ready: (page) => expect(page.getByRole('article').first()).toBeVisible() },
  {
    name: 'policies', path: '/policies', signedIn: true,
    ready: (page) => expect(page.getByRole('button', { name: /Listing photos/ })).toBeVisible(),
    // The editor starts empty; opening the published policy is what a visitor would do first.
    prepare: async (page) => {
      await page.getByRole('button', { name: /Listing photos/ }).click();
      await expect(page.getByLabel('Name')).toHaveValue('Listing photos');
      await expect(page.getByLabel('Pipeline slug')).toHaveValue('listing-photos');
      await expect(page.getByRole('list', { name: 'Versions' }).getByRole('listitem').first()).toContainText('v3');
    },
  },
];

/** The slice of sharp used here. Declared locally so type checking does not depend on its module format. */
type Sharp = (input: Buffer) => { webp(options: { quality: number; effort: number; smartSubsample: boolean }): { toBuffer(): Promise<Buffer> } };

async function encode(png: Buffer, name: string, theme: string): Promise<string> {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  let sharp: Sharp | undefined;
  try {
    const loaded = await import('sharp') as unknown as { default?: Sharp } & Sharp;
    sharp = loaded.default ?? loaded;
  } catch {
    sharp = undefined;
  }
  if (!sharp) {
    // Next.js ships sharp as an optional dependency; without it the README's .webp links would break, so say so.
    const file = resolve(OUTPUT_DIR, `${name}-${theme}.png`);
    writeFileSync(file, png);
    console.warn(`sharp is not installed, wrote ${file} as PNG. The README links .webp files.`);
    return file;
  }
  const file = resolve(OUTPUT_DIR, `${name}-${theme}.webp`);
  // Highest quality that fits the budget. Flat UI compresses well, so most pages stop at the first step.
  let output: Buffer = Buffer.alloc(0);
  for (const quality of [92, 88, 84, 80, 76, 72, 68]) {
    output = await sharp(png).webp({ quality, effort: 6, smartSubsample: true }).toBuffer();
    if (output.length <= MAX_BYTES) break;
  }
  expect(output.length, `${name}-${theme}.webp should be at most ${MAX_BYTES} bytes`).toBeLessThanOrEqual(MAX_BYTES);
  writeFileSync(file, output);
  return file;
}

const SHOTS = ALL_SHOTS.filter((shot) => README_PAGES.has(shot.name));

for (const theme of THEMES) {
  for (const shot of SHOTS) {
    test(`${shot.name} (${theme})`, async ({ page, context, baseURL }) => {
      const unexpected: string[] = [];
      page.on('pageerror', (error) => unexpected.push(`page error: ${error.message}`));
      page.on('console', (message) => { if (message.type() === 'error') unexpected.push(`console: ${message.text()}`); });

      if (shot.signedIn) {
        // proxy.ts only checks that the session cookie exists; the shell then asks /api/session, which is mocked.
        await context.addCookies([
          { name: 'sluice_session', value: 'screenshot-session', url: baseURL },
          { name: 'sluice_project', value: PROJECT_ID, url: baseURL },
          { name: 'sluice_csrf', value: 'screenshot-csrf', url: baseURL },
        ]);
      }
      await context.route((url) => url.pathname.startsWith('/api/'), async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        if (url.pathname === '/api/session' && request.method() === 'GET') {
          return shot.signedIn ? json(200, session) : json(401, { detail: 'Not signed in' });
        }
        const answer = url.pathname.startsWith('/api/backend/')
          ? resolveBackend(request.method(), url.pathname.slice('/api/backend'.length), url.searchParams)
          : null;
        if (!answer) {
          unexpected.push(`unmocked ${request.method()} ${url.pathname}${url.search}`);
          return json(404, { detail: 'Not mocked' });
        }
        return json(answer.status, answer.body);
      });
      await page.addInitScript((value) => { window.localStorage.setItem('sluice-theme', value); }, theme);
      // Pages format dates with toLocale*String() and no locale. The context's `locale` sets navigator.language but
      // not every browser build (Edge here) lets it reach Intl's default, so pin the default to en-US.
      await page.addInitScript(() => {
        for (const method of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const) {
          const original = Date.prototype[method];
          Date.prototype[method] = function (this: Date, locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
            return original.call(this, locales ?? 'en-US', options);
          };
        }
      });

      await page.goto(shot.path, { waitUntil: 'networkidle' });
      await shot.ready(page);
      await shot.prepare?.(page);
      await page.addStyleTag({
        content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}',
      });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.waitForLoadState('networkidle');

      expect(await page.evaluate(() => document.documentElement.classList.contains('dark')), 'theme class').toBe(theme === 'dark');
      // Skeletons and busy markers mean the page is still loading.
      await expect(page.locator('.animate-pulse, [aria-busy="true"], [role="progressbar"]')).toHaveCount(0);
      // The mono face is lazy; wait until every face the page uses has loaded.
      expect(await page.evaluate(() => [...document.fonts].filter((face) => face.status === 'loading').length)).toBe(0);
      await page.mouse.move(0, 0);

      let clip: { x: number; y: number; width: number; height: number } | undefined;
      if (shot.clipTo) {
        // The page is still scrolled to the top, so the box's viewport coordinates are page coordinates.
        const box = await shot.clipTo(page).boundingBox();
        if (!box) throw new Error(`${shot.name}: the clip element is not on the page`);
        clip = { x: 0, y: 0, width: page.viewportSize()?.width ?? 1280, height: Math.ceil(box.y + box.height) };
      }
      const png = await page.screenshot({
        animations: 'disabled',
        caret: 'hide',
        ...(clip ? { fullPage: true, clip } : {}),
      });
      await encode(png, shot.name, theme);
      expect(unexpected, 'errors and unmocked requests while rendering').toEqual([]);
    });
  }
}
