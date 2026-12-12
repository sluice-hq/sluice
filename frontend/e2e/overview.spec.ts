import { AUTH_STATE, expect, test } from './support/seed';

test.use({ storageState: AUTH_STATE });

test.describe('overview', () => {
  test('shows the five headline numbers for the selected project', async ({ page }) => {
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Platform Overview' })).toBeVisible();
    await expect(page.getByText('Real-time media processing pipeline metrics and health.')).toBeVisible();
    for (const [title, description] of [
      ['Assets', 'Stored in this project'],
      ['Jobs Running', 'Currently processing'],
      ['Success Rate', 'Across terminal runs'],
      ['Queue Depth', 'Queued or waiting to retry'],
      ['Failed Runs', 'Across this project'],
    ]) {
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
      await expect(page.getByText(description, { exact: true })).toBeVisible();
    }
    await expect(page.getByText('100%', { exact: true })).toBeVisible();
  });

  test('lists recent assets, recent runs and service health, each with a "View All" link', async ({ page }) => {
    // Other specs add uploads and runs, so only the five newest are shown; assert the shape, not a specific row.
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Recent Assets' })).toBeVisible();
    for (const column of ['Asset Name', 'Size', 'Upload Date', 'Job ID', 'Status', 'Started']) {
      await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
    }
    await expect(page.getByRole('cell', { name: /\.(png|webp)$/ }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Recent Jobs' })).toBeVisible();
    await expect(page.getByRole('cell', { name: /^[0-9a-f]{8}$/ }).first()).toBeVisible();
    await expect(page.getByLabel('COMPLETED').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'System Health' })).toBeVisible();
    await expect(page.getByText('Platform services and latency')).toBeVisible();
    await expect(page.getByText(/^\d+ms$/).first()).toBeVisible();

    const viewAll = page.getByRole('link', { name: 'View All' });
    await expect(viewAll).toHaveCount(2);
    await expect(viewAll.first()).toHaveAttribute('href', '/assets');
    await expect(viewAll.last()).toHaveAttribute('href', '/jobs');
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
    await expect(checklist.getByRole('link', { name: 'Publish a pipeline' })).toHaveAttribute('href', '/pipelines');
    await expect(checklist.getByRole('link', { name: 'Complete your first run' })).toHaveAttribute('href', '/quick-start');
    await expect(checklist.getByRole('link', { name: 'Open API Quick Start' })).toHaveAttribute('href', '/quick-start');
  });

  test('the checklist disappears once a key, a pipeline and a run all exist', async ({ page }) => {
    await page.route('**/api/backend/projects/*/api-keys', (route) => route.fulfill({
      contentType: 'application/json', body: JSON.stringify([{ id: 'k1', name: 'live-key', createdAt: new Date().toISOString() }]),
    }));
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Recent Assets' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Start your first integration' })).toHaveCount(0);
  });

  test('a project with no data shows empty tables', async ({ page }) => {
    await page.route('**/api/backend/dashboard', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ totalAssets: 0, totalJobs: 0, runningJobs: 0, queuedJobs: 0, completedJobs: 0, failedJobs: 0, recentAssets: [], recentJobs: [], systemHealth: [] }),
    }));
    await page.goto('/app');
    await expect(page.getByText('No recent assets found')).toBeVisible();
    await expect(page.getByText('No recent jobs found')).toBeVisible();
    await expect(page.getByText('0%', { exact: true })).toBeVisible();
  });

  test('reports a failed dashboard load', async ({ page }) => {
    await page.route('**/api/backend/dashboard', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Failed to load dashboard' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('There was an error connecting to the server. Please try again later.')).toBeVisible();
  });
});

test.describe('API quick start', () => {
  test('shows the selected project, the published pipeline and the public API address', async ({ page, seed }) => {
    await page.goto('/quick-start');
    await expect(page.getByRole('heading', { name: 'API Quick Start' })).toBeVisible();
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
    await page.goto('/quick-start');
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
    await page.goto('/quick-start');
    await page.getByRole('button', { name: 'Copy example' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'cURL example copied.' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/uploads');
    await page.getByRole('tab', { name: 'Python' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'example copied.' })).toHaveCount(0);
  });

  test('links to the OpenAPI document served through the dashboard session', async ({ page }) => {
    await page.goto('/quick-start');
    const link = page.getByRole('link', { name: /Open generated OpenAPI endpoint/ });
    await expect(link).toHaveAttribute('href', '/api/backend/openapi.json');
    await expect(link).toHaveAttribute('target', '_blank');
  });

  test('reports a context that could not be loaded', async ({ page }) => {
    await page.route('**/api/backend/pipelines/published', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto('/quick-start');
    await expect(page.getByRole('alert').filter({ hasText: 'Quick Start context could not be loaded.' })).toBeVisible({ timeout: 30_000 });
  });
});
