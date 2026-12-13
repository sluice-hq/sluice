import { skipServerPrefetch } from './support/prefetch';
import { AUTH_STATE, expect, test } from './support/seed';

test.use({ storageState: AUTH_STATE });

const FAKE_RUN_ID = '11111111-2222-4333-8444-555555555555';

function runBody(status: string, id = FAKE_RUN_ID) {
  const done = status === 'COMPLETED';
  return {
    id, status, pipeline: { slug: 'mocked-pipeline', version: 3 }, inputAssetId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    steps: [], outputs: [], error: null, attempts: [], governance: null,
    metrics: { queueWaitMs: 5, processingMs: done ? 120 : null, inputBytes: 1000, outputBytes: done ? 500 : null, bytesSaved: done ? 500 : null, compressionRatio: done ? 0.5 : null },
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:05Z',
  };
}

test.describe('run list', () => {
  test('lists the completed run with its pipeline, input media and terminal summary', async ({ page, seed }) => {
    await page.goto('/runs');
    await expect(page.getByRole('heading', { name: 'Runs' })).toBeVisible();
    for (const column of ['Pipeline', 'Input media', 'Created', 'Terminal summary', 'Status']) {
      await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
    }
    const row = page.getByRole('row').filter({ hasText: seed.runId });
    await expect(row.getByRole('link', { name: new RegExp(`${seed.pipelineSlug}\\s+v1`) })).toBeVisible();
    await expect(row.getByRole('link', { name: seed.assetId })).toHaveAttribute('href', `/media/${seed.assetId}`);
    await expect(row.locator('[data-status="COMPLETED"]')).toBeVisible();
    await expect(row).toContainText(/Saved .*Output \d+(\.\d)?% of input/);
    await expect(page.getByText(/Showing 1-\d+ of [\d,]+ runs/)).toBeVisible();
  });

  test('filters by status and pipeline slug, keeps them in the URL, and resets', async ({ page, seed }) => {
    await page.goto('/runs');
    await page.getByLabel('Status').selectOption('COMPLETED');
    await page.getByLabel('Pipeline slug').fill(seed.pipelineSlug);
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page).toHaveURL(new RegExp(`/runs\\?status=COMPLETED&pipeline=${seed.pipelineSlug}$`));
    await expect(page.getByRole('link', { name: new RegExp(seed.pipelineSlug) }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Status')).toHaveValue('COMPLETED');
    await expect(page.getByLabel('Pipeline slug')).toHaveValue(seed.pipelineSlug);

    await page.getByLabel('Status').selectOption('FAILED');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('heading', { name: 'No runs match these filters' })).toBeVisible();
    await expect(page.getByText('Try broadening the filters or reset them.')).toBeVisible();
    await page.getByRole('button', { name: 'Reset filters' }).click();
    await expect(page).toHaveURL(/\/runs$/);
    await expect(page.getByRole('link', { name: new RegExp(seed.pipelineSlug) }).first()).toBeVisible();
  });

  test('offers every run status in the status filter', async ({ page }) => {
    await page.goto('/runs');
    await expect(page.getByLabel('Status').locator('option')).toHaveText(
      ['Any status', 'Queued', 'Running', 'Completed', 'Failed', 'Review needed', 'Waiting to retry'],
    );
  });

  test('shows the first-use empty state and a way to upload', async ({ page }) => {
    await skipServerPrefetch(page);
    await page.route('**/api/backend/runs?*', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ content: [], number: 0, size: 20, numberOfElements: 0, totalElements: 0, totalPages: 0, first: true, last: true, empty: true }),
    }));
    await page.goto('/runs');
    await expect(page.getByRole('heading', { name: 'No runs found' })).toBeVisible();
    await page.getByRole('link', { name: 'Upload media' }).click();
    await expect(page).toHaveURL(/\/media\/upload$/);
  });

  test('reports a failed load', async ({ page }) => {
    await skipServerPrefetch(page);
    await page.route('**/api/backend/runs?*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Runs are unavailable' }) }));
    await page.goto('/runs');
    await expect(page.getByRole('heading', { name: 'Could not load runs' })).toBeVisible();
    await expect(page.getByText('Runs are unavailable')).toBeVisible();
  });

  test('pages through a long list with Previous and Next', async ({ page }) => {
    await skipServerPrefetch(page);
    await page.route('**/api/backend/runs?*', async (route) => {
      const number = Number(new URL(route.request().url()).searchParams.get('page') ?? '0');
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
        content: [runBody('COMPLETED', `${number}1111111-2222-4333-8444-555555555555`)], number, size: 20, numberOfElements: 1,
        totalElements: 21, totalPages: 2, first: number === 0, last: number === 1, empty: false,
      }) });
    });
    await page.goto('/runs');
    await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page).toHaveURL(/\/runs\?page=1$/);
    await expect(page.getByText('11111111-2222-4333-8444-555555555555')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Previous' }).click();
    await expect(page).toHaveURL(/\/runs\?page=0$/);
  });
});

test.describe('run detail', () => {
  test('shows the finished run: identity, metrics, steps, attempts, output and governance', async ({ page, seed }) => {
    await page.goto(`/runs/${seed.runId}`);
    await expect(page.getByRole('heading', { name: 'Run details' })).toBeVisible();
    await expect(page.getByText(seed.runId, { exact: true })).toBeVisible();
    await expect(page.getByText('exact version v1')).toBeVisible();
    await expect(page.getByText(seed.pipelineSlug).first()).toBeVisible();
    await expect(page.locator('[data-status="COMPLETED"]').first()).toBeVisible();
    for (const label of ['Queue wait', 'Processing time', 'Input bytes', 'Output bytes', 'Saved bytes', 'Compression', 'Created', 'Updated']) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText(/\d+(\.\d)?% output\/input/)).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Input asset' })).toBeVisible();
    await expect(page.getByRole('link', { name: `View ${seed.assetId}` })).toHaveAttribute('href', `/media/${seed.assetId}`);
    await expect(page.getByRole('heading', { name: 'Run error' })).toBeVisible();

    const steps = page.getByRole('region', { name: 'Step details' }).getByRole('listitem');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText('govern');
    await expect(steps.nth(0)).toContainText('governance.content-safety@1.0.0');
    await expect(steps.nth(1)).toContainText('resize@2.0.0');
    await expect(steps.nth(2)).toContainText('webp@2.0.0');
    await expect(steps.nth(2)).toContainText('image/png → image/webp');
    await expect(steps.nth(2)).toContainText('Safe error');
    await expect(steps.nth(2).locator('[data-status="COMPLETED"]')).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Outputs and compression' })).toBeVisible();
    await expect(page.getByRole('link', { name: `View ${seed.outputFilename}` })).toHaveAttribute('href', `/media/${seed.outputAssetId}`);
    await expect(page.getByRole('link', { name: `Download output ${seed.outputFilename}` })).toHaveAttribute('href', `/api/downloads/assets/${seed.outputAssetId}`);

    await expect(page.getByRole('heading', { name: 'Retry attempts' })).toBeVisible();
    await expect(page.getByText('Attempt 1', { exact: true })).toBeVisible();
    await expect(page.getByText('Completed without a recorded failure.')).toBeVisible();

    const governance = page.getByRole('region', { name: 'Governance' });
    await expect(governance.getByText('Decision', { exact: true })).toBeVisible();
    await expect(governance.getByText('ALLOW', { exact: true })).toBeVisible();
    for (const label of ['Policy version', 'Provider', 'Model', 'Categories', 'Reasons']) {
      await expect(governance.getByText(label, { exact: true })).toBeVisible();
    }
  });

  test('the download link serves the WebP output', async ({ page, seed }) => {
    const response = await page.request.get(`/api/downloads/assets/${seed.outputAssetId}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/webp');
    expect(response.headers()['content-disposition']).toContain(seed.outputFilename);
  });

  test('"Back to Runs" keeps the filters the user came from', async ({ page, seed }) => {
    await page.goto(`/runs?status=COMPLETED&pipeline=${seed.pipelineSlug}`);
    await page.getByRole('link', { name: new RegExp(seed.pipelineSlug) }).first().click();
    await expect(page.getByRole('heading', { name: 'Run details' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Runs' }).click();
    await expect(page).toHaveURL(new RegExp(`/runs\\?status=COMPLETED&pipeline=${seed.pipelineSlug}$`));
  });

  test('an unknown run reports an error and still offers the way back', async ({ page }) => {
    await page.goto(`/runs/${FAKE_RUN_ID}`);
    await expect(page.getByRole('heading', { name: 'Error loading run' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to Runs' })).toBeVisible();
  });

  test('an in-progress run opens the live event stream and shows the final status', async ({ page }) => {
    let finished = false;
    let streamRequest: { accept: string | undefined } | undefined;
    await page.route(`**/api/backend/runs/${FAKE_RUN_ID}`, (route) => route.fulfill({
      contentType: 'application/json', body: JSON.stringify(runBody(finished ? 'COMPLETED' : 'RUNNING')),
    }));
    await page.route(`**/api/backend/jobs/${FAKE_RUN_ID}/events`, async (route) => {
      streamRequest = { accept: route.request().headers().accept };
      finished = true;
      await route.fulfill({
        status: 200, contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ jobId: FAKE_RUN_ID, status: 'RUNNING' })}\n\ndata: ${JSON.stringify({ jobId: FAKE_RUN_ID, status: 'COMPLETED', timestamp: '2026-01-01T00:00:09Z' })}\n\n`,
      });
    });
    await page.goto(`/runs/${FAKE_RUN_ID}`);
    await expect(page.getByRole('heading', { name: 'Run details' })).toBeVisible();
    await expect.poll(() => streamRequest?.accept).toBe('text/event-stream');
    await expect(page.locator('[data-status="COMPLETED"]').first()).toBeVisible();
    await expect(page.getByText('Output bytes', { exact: true })).toBeVisible();
  });

  test('a finished run does not open an event stream', async ({ page, seed }) => {
    let streams = 0;
    await page.route('**/api/backend/jobs/*/events', async (route) => { streams += 1; await route.abort(); });
    await page.goto(`/runs/${seed.runId}`);
    await expect(page.getByRole('link', { name: 'Download output' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(streams).toBe(0);
  });

  test('a failed run shows its error and permanent-failure attempt', async ({ page }) => {
    await page.route(`**/api/backend/runs/${FAKE_RUN_ID}`, (route) => route.fulfill({
      contentType: 'application/json', body: JSON.stringify({
        ...runBody('FAILED'),
        error: { code: 'invalid_media', message: 'The image could not be decoded.' },
        attempts: [{ attempt: 1, status: 'FAILED', startedAt: null, completedAt: null, error: { code: 'invalid_media', message: 'The image could not be decoded.' }, transientFailure: false }],
      }),
    }));
    await page.goto(`/runs/${FAKE_RUN_ID}`);
    await expect(page.locator('[data-status="FAILED"]').first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Run error' })).toContainText('invalid_media');
    await expect(page.getByRole('region', { name: 'Run error' })).toContainText('The image could not be decoded.');
    await expect(page.getByText('Permanent failure — not automatically retried.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Download output' })).toHaveCount(0);
  });
});
