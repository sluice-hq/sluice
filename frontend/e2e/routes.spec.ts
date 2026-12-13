import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { AUTH_STATE, readSeed, type Seed } from './support/seed';

/**
 * Every route: it loads, has exactly one h1, raises no page or console errors, passes an axe scan, and has its
 * LCP and CLS recorded.
 *
 * The current UI already breaks some of these checks. Today's findings are frozen in `a11y-baseline.json`
 * (axe rule ids per route, h1 count per route, console errors per route); the spec fails only on findings that
 * are not in the baseline, so it catches regressions without blocking on existing debt, and a redesign can only
 * shrink the file. To rewrite the baseline for the routes being run, set UPDATE_A11Y_BASELINE=1.
 *
 * Web vitals are written to test-results/web-vitals.json and are never asserted.
 */

const BASELINE_FILE = resolve(process.cwd(), 'e2e', 'a11y-baseline.json');
const VITALS_FILE = resolve(process.cwd(), 'test-results', 'web-vitals.json');
const updateBaseline = process.env.UPDATE_A11Y_BASELINE === '1';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

interface Baseline {
  axe: Record<string, string[]>;
  h1: Record<string, number>;
  consoleErrors: Record<string, string[]>;
}

interface RouteCase {
  /** Key used in the baseline and the web-vitals report. */
  route: string;
  path: (seed: Seed) => string;
  /** A locator that is visible once the page has rendered its real content, data included. */
  ready: (page: Page, seed: Seed) => Locator;
}

const publicRoutes: RouteCase[] = [
  { route: '/', path: () => '/', ready: (page) => page.getByRole('link', { name: 'Create a workspace' }) },
  { route: '/login', path: () => '/login', ready: (page) => page.getByRole('button', { name: 'Sign in', exact: true }) },
  { route: '/signup', path: () => '/signup', ready: (page) => page.getByRole('button', { name: 'Create account' }) },
  { route: '/forgot-password', path: () => '/forgot-password', ready: (page) => page.getByRole('button', { name: 'Send reset link' }) },
  { route: '/reset-password', path: () => '/reset-password', ready: (page) => page.getByRole('button', { name: 'Reset password' }) },
  { route: '/verify-email', path: () => '/verify-email', ready: (page) => page.getByRole('button', { name: 'Send verification link' }) },
  { route: '/verify-email/confirm', path: () => '/verify-email/confirm', ready: (page) => page.getByRole('button', { name: 'Verify email' }) },
];

const consoleRoutes: RouteCase[] = [
  { route: '/app', path: () => '/app', ready: (page) => page.getByRole('cell', { name: /\.(png|webp)$/ }).first() },
  { route: '/assets', path: () => '/assets', ready: (page, seed) => page.getByRole('link', { name: seed.assetFilename }) },
  { route: '/assets/upload', path: () => '/assets/upload', ready: (page) => page.getByRole('combobox', { name: 'Published pipeline' }) },
  { route: '/assets/[id]', path: (seed) => `/assets/${seed.outputAssetId}`, ready: (page) => page.getByRole('heading', { name: 'Image preview' }) },
  { route: '/jobs', path: () => '/jobs', ready: (page, seed) => page.getByRole('link', { name: new RegExp(seed.pipelineSlug) }).first() },
  { route: '/jobs/[id]', path: (seed) => `/jobs/${seed.runId}`, ready: (page) => page.getByRole('link', { name: 'Download output' }) },
  { route: '/pipelines', path: () => '/pipelines', ready: (page, seed) => page.getByRole('button', { name: new RegExp(seed.pipelineName) }) },
  { route: '/processors', path: () => '/processors', ready: (page) => page.getByRole('article').first() },
  { route: '/governance', path: () => '/governance', ready: (page, seed) => page.getByRole('link', { name: seed.runId }) },
  { route: '/quick-start', path: () => '/quick-start', ready: (page, seed) => page.getByRole('main').getByText(seed.pipelineSlug, { exact: true }) },
  { route: '/settings', path: () => '/settings', ready: (page, seed) => page.getByRole('main').getByText(seed.projectName).first() },
];

function readJson<T>(file: string, fallback: T): T {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as T : fallback;
}

function writeSorted(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, (_key, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v), 2)}\n`);
}

function recordBaseline(route: string, finding: { axe: string[]; h1: number; consoleErrors: string[] }) {
  const baseline = readJson<Baseline>(BASELINE_FILE, { axe: {}, h1: {}, consoleErrors: {} });
  const set = <T>(section: Record<string, T>, value: T, keep: boolean) => { if (keep) section[route] = value; else delete section[route]; };
  set(baseline.axe, [...finding.axe].sort(), finding.axe.length > 0);
  set(baseline.h1, finding.h1, finding.h1 !== 1);
  set(baseline.consoleErrors, finding.consoleErrors, finding.consoleErrors.length > 0);
  writeSorted(BASELINE_FILE, baseline);
}

function recordVitals(route: string, vitals: { lcpMs: number | null; cls: number }, baseURL: string | undefined) {
  const report = readJson<{ baseURL?: string; routes: Record<string, unknown> }>(VITALS_FILE, { routes: {} });
  report.baseURL = baseURL;
  report.routes[route] = { lcpMs: vitals.lcpMs === null ? null : Math.round(vitals.lcpMs), cls: Number(vitals.cls.toFixed(4)) };
  writeSorted(VITALS_FILE, { generatedAt: new Date().toISOString(), ...report });
}

/** Collects uncaught page errors and console errors from before navigation. */
function watchErrors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`${message.text()}`.slice(0, 300));
  });
  return { pageErrors, consoleErrors };
}

async function measureVitals(page: Page) {
  return page.evaluate(() => new Promise<{ lcpMs: number | null; cls: number }>((resolveVitals) => {
    let lcpMs: number | null = null;
    let cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) lcpMs = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as Array<{ value: number; hadRecentInput: boolean }>) {
        if (!entry.hadRecentInput) cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
    setTimeout(() => resolveVitals({ lcpMs, cls }), 600);
  }));
}

async function checkRoute(page: Page, testCase: RouteCase, seed: Seed, baseURL: string | undefined) {
  const { route } = testCase;
  const baseline = readJson<Baseline>(BASELINE_FILE, { axe: {}, h1: {}, consoleErrors: {} });
  const { pageErrors, consoleErrors } = watchErrors(page);

  const response = await page.goto(testCase.path(seed));
  expect(response?.ok(), `${route} should load`).toBe(true);
  await expect(testCase.ready(page, seed)).toBeVisible();
  // Let late effects (data refetches, route announcer) settle before measuring.
  await page.waitForTimeout(300);

  recordVitals(route, await measureVitals(page), baseURL);

  const h1Count = await page.locator('h1').count();
  const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const axeIds = [...new Set(axe.violations.map((violation) => violation.id))];

  expect(pageErrors, `uncaught page errors on ${route}`).toEqual([]);

  if (updateBaseline) {
    recordBaseline(route, { axe: axeIds, h1: h1Count, consoleErrors: [...new Set(consoleErrors)] });
    return;
  }

  const knownConsoleErrors = baseline.consoleErrors[route] ?? [];
  expect(
    [...new Set(consoleErrors)].filter((message) => !knownConsoleErrors.includes(message)),
    `new console errors on ${route}`,
  ).toEqual([]);

  if (h1Count !== 1) {
    expect(h1Count, `${route} has ${h1Count} h1 elements; the baseline allows ${baseline.h1[route] ?? 1}`).toBe(baseline.h1[route] ?? 1);
  }

  const knownAxe = baseline.axe[route] ?? [];
  const added = axe.violations.filter((violation) => !knownAxe.includes(violation.id));
  expect(
    added.map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(' | ')}`),
    `new accessibility violations on ${route} (not in e2e/a11y-baseline.json)`,
  ).toEqual([]);
}

test.describe('public routes, signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const testCase of publicRoutes) {
    test(`${testCase.route} loads, has one h1, no errors, passes the accessibility baseline`, async ({ page, baseURL }) => {
      await checkRoute(page, testCase, readSeed(), baseURL);
    });
  }
});

test.describe('console routes, signed in', () => {
  test.use({ storageState: AUTH_STATE });

  for (const testCase of consoleRoutes) {
    test(`${testCase.route} loads, has one h1, no errors, passes the accessibility baseline`, async ({ page, baseURL }) => {
      await checkRoute(page, testCase, readSeed(), baseURL);
    });
  }
});

test.describe('console routes, signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const testCase of consoleRoutes) {
    test(`${testCase.route} ends on the sign-in page`, async ({ page }) => {
      await page.goto(testCase.path({ outputAssetId: MISSING_ID, runId: MISSING_ID } as Seed));
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole('heading', { name: 'Sign in to Sluice' })).toBeVisible();
    });
  }
});
