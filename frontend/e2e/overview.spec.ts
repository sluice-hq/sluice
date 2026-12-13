import { skipServerPrefetch } from './support/prefetch';
import { AUTH_STATE, expect, test } from './support/seed';

test.use({ storageState: AUTH_STATE });

test.describe('overview', () => {
  test('shows the five headline numbers for the selected project', async ({ page }) => {
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    const totals = page.getByRole('region', { name: 'Totals' });
    for (const title of ['Media', 'Running', 'Queued', 'Success rate', 'Failed']) {
      await expect(totals.getByText(title, { exact: true })).toBeVisible();
    }
    await expect(totals.getByText('100%', { exact: true })).toBeVisible();
  });

  test('each count opens the list it counts', async ({ page }) => {
    await page.goto('/app');
    const totals = page.getByRole('region', { name: 'Totals' });
    await expect(totals.getByRole('link', { name: /^Media/ })).toHaveAttribute('href', '/media');
    await expect(totals.getByRole('link', { name: /^Running/ })).toHaveAttribute('href', '/runs?status=RUNNING');
    // Queued counts queued and retrying runs together, which no single status filter lists.
    await expect(totals.getByRole('link', { name: /^Queued/ })).toHaveCount(0);
    await expect(totals.getByRole('link', { name: /^Failed/ })).toHaveAttribute('href', '/runs?status=FAILED');
    await expect(totals.getByRole('link', { name: /^Success rate/ })).toHaveCount(0);
    await totals.getByRole('link', { name: /^Failed/ }).click();
    await expect(page).toHaveURL(/\/runs\?status=FAILED$/);
    await expect(page.getByLabel('Status')).toHaveValue('FAILED');
  });

  test('lists recent media, recent runs and service health, each list with a "View all" link', async ({ page }) => {
    // Other specs add uploads and runs, so only the five newest are shown; assert the shape, not a specific row.
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Recent media' })).toBeVisible();
    for (const column of ['Filename', 'Size', 'Uploaded', 'Run', 'Status', 'Started']) {
      await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
    }
    await expect(page.getByRole('cell', { name: /\.(png|webp)$/ }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Recent runs' })).toBeVisible();
    await expect(page.getByRole('cell', { name: /^[0-9a-f]{8}$/ }).first()).toBeVisible();
    await expect(page.locator('[data-status="COMPLETED"]').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'System health' })).toBeVisible();
    await expect(page.getByText(/^\d+ ms$/).first()).toBeVisible();

    const viewAll = page.getByRole('link', { name: 'View all' });
    await expect(viewAll).toHaveCount(2);
    await expect(viewAll.first()).toHaveAttribute('href', '/media');
    await expect(viewAll.last()).toHaveAttribute('href', '/runs');
  });

  test('the first-run checklist reflects what the project has done and links to each step', async ({ page }) => {
    // The shared user's keys depend on which specs ran before, so the key list is fixed to "no keys yet".
    await page.route('**/api/backend/projects/*/api-keys', (route) => route.fulfill({ contentType: 'application/json', body: '[]' }));
    await page.goto('/app');
    const checklist = page.getByRole('region', { name: 'Start your first integration' });
    await expect(checklist).toBeVisible();
    await expect(checklist.getByText('First-run checklist')).toBeVisible();
    await expect(checklist.getByRole('listitem').filter({ hasText: 'Create an API key' }).getByLabel('Not complete')).toBeVisible();
    await expect(checklist.getByRole('listitem').filter({ hasText: 'Publish a pipeline' }).getByLabel('Complete')).toBeVisible();
    await expect(checklist.getByRole('listitem').filter({ hasText: 'Complete your first run' }).getByLabel('Complete')).toBeVisible();
    await expect(checklist.getByRole('link', { name: 'Create an API key' })).toHaveAttribute('href', '/settings');
    await expect(checklist.getByRole('link', { name: 'Publish a pipeline' })).toHaveAttribute('href', '/policies');
    await expect(checklist.getByRole('link', { name: 'Complete your first run' })).toHaveAttribute('href', '/developers');
    await expect(checklist.getByRole('link', { name: 'Open Developers' })).toHaveAttribute('href', '/developers');
  });

  test('the checklist disappears once a key, a pipeline and a run all exist', async ({ page }) => {
    await page.route('**/api/backend/projects/*/api-keys', (route) => route.fulfill({
      contentType: 'application/json', body: JSON.stringify([{ id: 'k1', name: 'live-key', createdAt: new Date().toISOString() }]),
    }));
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Recent media' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Start your first integration' })).toHaveCount(0);
  });

  test('a project with no data shows empty tables', async ({ page }) => {
    await skipServerPrefetch(page);
    await page.route('**/api/backend/dashboard', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ totalAssets: 0, totalJobs: 0, runningJobs: 0, queuedJobs: 0, completedJobs: 0, failedJobs: 0, recentAssets: [], recentJobs: [], systemHealth: [] }),
    }));
    await page.goto('/app');
    await expect(page.getByText('No media yet')).toBeVisible();
    await expect(page.getByText('No runs yet')).toBeVisible();
    await expect(page.getByText('0%', { exact: true })).toBeVisible();
  });

  test('reports a failed dashboard load', async ({ page }) => {
    await skipServerPrefetch(page);
    await page.route('**/api/backend/dashboard', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Could not load the dashboard' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('The API did not answer. Check that it is running, then reload.')).toBeVisible();
  });
});

test.describe('API quick start', () => {
  test('shows the selected project, the published pipeline and the public API address', async ({ page, seed }) => {
    await page.goto('/developers');
    await expect(page.getByRole('heading', { level: 1, name: 'Developers' })).toBeVisible();
    const context = page.getByRole('region', { name: 'Selected project' });
    await expect(context).toContainText(seed.projectName);
    await expect(context).toContainText(seed.projectId);
    await expect(page.getByRole('heading', { name: 'Published pipeline' })).toBeVisible();
    await expect(page.getByRole('main').getByText(seed.pipelineName)).toBeVisible();
    await expect(page.getByRole('main').getByText(seed.pipelineSlug, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Public API base URL' })).toBeVisible();
    await expect(page.getByRole('main').getByText(seed.apiBaseUrl, { exact: true })).toBeVisible();
    await expect(page.getByRole('note')).toHaveCount(0);
  });

  test('offers cURL, JavaScript and Python examples that mention the project pipeline', async ({ page, seed }) => {
    await page.goto('/developers');
    const tabs = page.getByRole('tablist', { name: 'Example language' }).getByRole('tab');
    await expect(tabs).toHaveText(['cURL', 'JavaScript', 'Python']);
    await expect(page.getByRole('tab', { name: 'cURL' })).toHaveAttribute('aria-selected', 'true');
    for (const [name, marker] of [['cURL', '/uploads'], ['JavaScript', 'verifyWebhook'], ['Python', 'verify_webhook']]) {
      await page.getByRole('tab', { name }).click();
      await expect(page.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');
      const code = page.getByRole('tabpanel').locator('pre');
      await expect(code).toContainText(marker);
      await expect(code).toContainText(seed.pipelineSlug);
      await expect(code).toContainText(seed.apiBaseUrl);
    }
  });

  test('switching language clears the previous copy confirmation', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/developers');
    await page.getByRole('button', { name: 'Copy example' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'cURL example copied.' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/uploads');
    await page.getByRole('tab', { name: 'Python' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'example copied.' })).toHaveCount(0);
  });

  test('links to the OpenAPI document served through the dashboard session', async ({ page }) => {
    await page.goto('/developers');
    const link = page.getByRole('link', { name: /Open generated OpenAPI endpoint/ });
    await expect(link).toHaveAttribute('href', '/api/backend/openapi.json');
    await expect(link).toHaveAttribute('target', '_blank');
  });

  test('reports a context that could not be loaded', async ({ page }) => {
    await page.route('**/api/backend/pipelines/published', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto('/developers');
    await expect(page.getByRole('alert').filter({ hasText: 'Developer context could not be loaded.' })).toBeVisible({ timeout: 30_000 });
  });
});
