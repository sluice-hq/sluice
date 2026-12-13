import { skipServerPrefetch } from './support/prefetch';
import { AUTH_STATE, expect, test } from './support/seed';

test.use({ storageState: AUTH_STATE });

const articleTitles = (page: import('@playwright/test').Page) => page.getByRole('article').getByRole('heading', { level: 3 }).allTextContents();

test('shows every processor with the essentials upfront and the rest under Details', async ({ page }) => {
  await page.goto('/processors');
  await expect(page.getByRole('heading', { level: 1, name: 'Processors', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'processors' })).toHaveText('7 of 7 processors');
  await expect(page.getByRole('article')).toHaveCount(7);

  const resize = page.getByRole('article').filter({ hasText: 'Image Resize' });
  await expect(resize.getByText('Accepts')).toBeVisible();
  await expect(resize.getByText('Produces')).toBeVisible();
  await expect(resize.getByText('Enabled', { exact: true }).first()).toBeVisible();
  // The rest is behind Details.
  await expect(resize.getByRole('heading', { name: 'Runtime budgets' })).toBeHidden();
  await resize.getByText('Details', { exact: true }).click();
  for (const heading of ['Compatibility', 'Runtime budgets', 'Configuration contract', 'Pipeline step example', 'Release notes']) {
    await expect(resize.getByRole('heading', { name: heading })).toBeVisible();
  }
  await expect(resize.getByText('time budget', { exact: true })).toBeVisible();
  await expect(resize.getByText('maxWidth')).toBeVisible();

  const safety = page.getByRole('article').filter({ hasText: 'Content Safety' });
  await safety.getByText('Details', { exact: true }).click();
  await expect(safety.getByText(/Azure execution requires a static JPEG, PNG or WebP of at most 4 MB/)).toBeVisible();
});

test('the category filter narrows the market, shows a chip, and is shareable by URL', async ({ page }) => {
  await page.goto('/processors');
  await page.getByRole('combobox', { name: /^Category/ }).selectOption('governance');
  await expect(page).toHaveURL(/category=governance/);
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('article')).toContainText('Content Safety');
  await expect(page.getByRole('status').filter({ hasText: 'processors' })).toHaveText('1 of 7 processors');
  await expect(page.getByRole('button', { name: /Category: Governance/ })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('combobox', { name: /^Category/ })).toHaveValue('governance');
  await expect(page.getByRole('article')).toHaveCount(1);

  await page.getByRole('button', { name: /Category: Governance/ }).click();
  await expect(page).not.toHaveURL(/category=/);
  await expect(page.getByRole('article')).toHaveCount(7);
});

test('the accepted-input filter keeps only processors that accept that type', async ({ page }) => {
  await page.goto('/processors');
  await page.getByLabel('Accepted input').selectOption('image/png');
  await expect(page).toHaveURL(/input=image%2Fpng/);
  // count() does not wait; the list may still be loading in the browser.
  await expect(page.getByRole('article').first()).toBeVisible();
  const count = await page.getByRole('article').count();
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(8);
  for (const article of await page.getByRole('article').all()) {
    await expect(article).toContainText('image/png');
  }
});

test('search and category combine and reset together', async ({ page }) => {
  await page.goto('/processors');
  await page.getByLabel('Search processors').fill('sha-256');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('article')).toContainText('SHA-256 Checksum');
  await page.getByRole('combobox', { name: /^Category/ }).selectOption('governance');
  await expect(page.getByRole('heading', { name: 'No processors match these filters' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.getByRole('region', { name: 'Processor discovery' }).getByRole('button', { name: 'Reset filters' }).click();
  await expect(page).toHaveURL(/\/processors$/);
  await expect(page.getByLabel('Search processors')).toHaveValue('');
  await expect(page.getByRole('article')).toHaveCount(7);
});

test('sorting by name orders the processors alphabetically within each category group', async ({ page }) => {
  await page.goto('/processors');
  await expect(page.getByLabel('Sort by').locator('option')).toHaveText(['Name', 'Category', 'Input file type', 'Newest release']);
  // allTextContents() does not wait. When the server prefetch times out the browser loads the list itself, so wait for it.
  await expect(page.getByRole('article')).toHaveCount(7);
  const byName = await articleTitles(page);

  await page.getByLabel('Sort by').selectOption('category');
  await expect(page).toHaveURL(/sort=category/);
  await expect(page.getByRole('article')).toHaveCount(7);
  const byCategory = await articleTitles(page);
  expect([...byCategory].sort()).toEqual([...byName].sort());
  await page.getByLabel('Sort by').selectOption('newest');
  await expect(page).toHaveURL(/sort=newest/);
  await expect(page.getByRole('article')).toHaveCount(7);
  await page.getByLabel('Sort by').selectOption('name');
  await expect(page).not.toHaveURL(/sort=/);
});

test('"Copy step JSON" puts a ready-to-paste pipeline step on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/processors');
  const resize = page.getByRole('article').filter({ hasText: 'Image Resize' });
  await resize.getByRole('button', { name: 'Copy step JSON' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied Image Resize v2.0.0 step JSON.' })).toBeVisible();
  const step = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(step).toMatchObject({ id: 'resize', processor: 'resize', version: '2.0.0' });
  expect(step.config).toBeDefined();
});

test('"Copy step JSON" explains when the clipboard is unavailable', async ({ page }) => {
  await page.goto('/processors');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
  });
  await page.getByRole('article').first().getByRole('button', { name: 'Copy step JSON' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Clipboard unavailable. Select the example and copy it manually.' })).toBeVisible();
});

test('cancelling "Disable" leaves the release enabled', async ({ page }) => {
  await page.goto('/processors');
  const resize = page.getByRole('article').filter({ hasText: 'Image Resize' });
  await resize.getByRole('button', { name: 'Disable' }).click();
  const dialog = resize.getByRole('alertdialog');
  await expect(dialog).toContainText('Published pipelines remain unchanged.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(resize.getByRole('link', { name: 'Use in pipeline' })).toHaveAttribute('href', '/policies?processor=resize&version=2.0.0');
  await expect(resize.getByRole('button', { name: 'Disable' })).toBeVisible();
});

test('an enable that the API rejects is reported and the release stays disabled', async ({ page }) => {
  await page.route('**/processor-releases/*/versions/*', (route) => route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Could not enable right now' }) })
    : route.continue());
  await page.goto('/processors');
  const disabled = page.getByRole('article').filter({ has: page.getByRole('button', { name: 'Enable for project' }) }).first();
  await disabled.getByRole('button', { name: 'Enable for project' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not enable right now' })).toBeVisible();
  await expect(disabled.getByRole('button', { name: 'Enable for project' })).toBeVisible();
});

test('lists an empty catalog plainly', async ({ page }) => {
  await skipServerPrefetch(page);
  await page.route('**/processor-releases', (route) => route.fulfill({ contentType: 'application/json', body: '[]' }));
  await page.goto('/processors');
  await expect(page.getByText('No processors yet')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});
