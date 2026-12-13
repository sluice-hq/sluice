import { AUTH_STATE, expect, test } from './support/seed';

test.use({ storageState: AUTH_STATE });

test('lists governed runs with their decision, provider and pipeline', async ({ page, seed }) => {
  await page.goto('/governance');
  await expect(page.getByRole('heading', { name: 'Governance decisions' })).toBeVisible();
  await expect(page.getByText('Review persisted policy results across every governed run in this project.')).toBeVisible();
  for (const column of ['Run', 'Pipeline', 'Decision', 'Provider', 'Created']) {
    await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
  }
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: seed.runId }) });
  await expect(row).toContainText(`${seed.pipelineSlug} v1`);
  await expect(row.getByLabel('ALLOW')).toBeVisible();
  await expect(page.getByText(/Showing 1-\d+ of \d+ decisions/)).toBeVisible();
});

test('the decision filter offers ALLOW, REVIEW and BLOCK and applies as a removable chip', async ({ page, seed }) => {
  await page.goto('/governance');
  await expect(page.getByLabel('Decision', { exact: true }).locator('option')).toHaveText(['Any decision', 'ALLOW', 'REVIEW', 'BLOCK']);
  await page.getByLabel('Decision', { exact: true }).selectOption('ALLOW');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/\/governance\?decision=ALLOW$/);
  await expect(page.getByLabel('Remove Decision: ALLOW')).toBeVisible();
  await expect(page.getByRole('link', { name: seed.runId })).toBeVisible();

  await page.getByLabel('Decision', { exact: true }).selectOption('BLOCK');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('heading', { name: 'No governance decisions match these filters' })).toBeVisible();
  await expect(page.getByText('Try removing a filter or broadening the created-date range.')).toBeVisible();

  await page.getByLabel('Remove Decision: BLOCK').click();
  await expect(page).toHaveURL(/\/governance$/);
  await expect(page.getByRole('link', { name: seed.runId })).toBeVisible();
});

test('removing one chip keeps the other filters', async ({ page, seed }) => {
  await page.goto(`/governance?decision=ALLOW&pipeline=${seed.pipelineSlug}`);
  await expect(page.getByLabel('Remove Decision: ALLOW')).toBeVisible();
  await expect(page.getByLabel(`Remove Pipeline: ${seed.pipelineSlug}`)).toBeVisible();
  await page.getByLabel('Remove Decision: ALLOW').click();
  await expect(page).toHaveURL(new RegExp(`/governance\\?pipeline=${seed.pipelineSlug}$`));
  await expect(page.getByLabel('Remove Decision: ALLOW')).toHaveCount(0);
  await expect(page.getByRole('link', { name: seed.runId })).toBeVisible();
});

test('rejects a date range that ends before it starts', async ({ page }) => {
  await page.goto('/governance');
  await page.getByLabel('Created from').fill('2026-06-10');
  await page.getByLabel('Created through').fill('2026-06-01');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Created from must not be after Created through.' })).toBeVisible();
  await expect(page).toHaveURL(/\/governance$/);
});

test('a decision links to its run and the run links back with the same filters', async ({ page, seed }) => {
  await page.goto(`/governance?decision=ALLOW&pipeline=${seed.pipelineSlug}`);
  await page.getByRole('link', { name: seed.runId }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${seed.runId}\\?.*returnTo=governance`));
  await expect(page.getByRole('heading', { name: 'Run details' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Governance' }).click();
  await expect(page).toHaveURL(new RegExp(`/governance\\?decision=ALLOW&pipeline=${seed.pipelineSlug}$`));
});

test('shows the first-use empty state, explaining how a decision is recorded', async ({ page }) => {
  await page.route('**/api/backend/runs?*', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ content: [], number: 0, size: 20, numberOfElements: 0, totalElements: 0, totalPages: 0, first: true, last: true, empty: true }),
  }));
  await page.goto('/governance');
  await expect(page.getByRole('heading', { name: 'No governance decisions yet' })).toBeVisible();
  await expect(page.getByText(/governance\.content-safety/)).toBeVisible();
});

test('an empty page beyond the end offers a way back to the first page', async ({ page }) => {
  await page.route('**/api/backend/runs?*', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ content: [], number: 3, size: 20, numberOfElements: 0, totalElements: 5, totalPages: 1, first: false, last: true, empty: true }),
  }));
  await page.goto('/governance?page=3');
  await expect(page.getByRole('heading', { name: 'No governance decisions on this page' })).toBeVisible();
  await page.getByRole('button', { name: 'Return to first page' }).click();
  await expect(page).toHaveURL(/\/governance$/);
});

test('reports a failed load and offers a reset', async ({ page }) => {
  await page.route('**/api/backend/runs?*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Decisions are unavailable' }) }));
  await page.goto('/governance');
  await expect(page.getByRole('heading', { name: 'Could not load governance decisions' })).toBeVisible();
  await expect(page.getByText('Decisions are unavailable')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset filters' })).toBeVisible();
});

test('pages through a long list with Previous and Next', async ({ page, seed }) => {
  const run = {
    id: seed.runId, status: 'COMPLETED', pipeline: { slug: seed.pipelineSlug, version: 1 }, createdAt: new Date().toISOString(),
    governance: { decision: 'REVIEW', policyVersion: '1', provider: 'local-simulator', modelVersion: null, categoryScores: {}, reasonCodes: [] },
  };
  await page.route('**/api/backend/runs?*', async (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page') ?? '0');
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      content: [run], number, size: 20, numberOfElements: 1, totalElements: 21, totalPages: 2, first: number === 0, last: number === 1, empty: false,
    }) });
  });
  await page.goto('/governance');
  await expect(page.getByRole('row').filter({ hasText: 'local-simulator' }).getByLabel('REVIEW')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page).toHaveURL(/\/governance\?page=1$/);
  await expect(page.getByText('Showing 21-21 of 21 decisions')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page).toHaveURL(/\/governance\?page=0$/);
});
