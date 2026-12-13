import type { Page } from '@playwright/test';
import { skipServerPrefetch } from './support/prefetch';
import { AUTH_STATE, expect, test } from './support/seed';

test.use({ storageState: AUTH_STATE });

// The applied-filter chips also carry the filter names in their labels, so address the controls by role.
const filenameField = (page: Page) => page.getByRole('textbox', { name: 'Filename' });
const statusField = (page: Page) => page.getByRole('combobox', { name: /^Status/ });
const mediaField = (page: Page) => page.getByRole('combobox', { name: /^Media family/ });

const MISSING_ID = '00000000-0000-0000-0000-000000000000';

test.describe('media list', () => {
  test('lists the uploaded media with its facts and links to its detail page', async ({ page, seed }) => {
    await page.goto('/media');
    await expect(page.getByRole('heading', { level: 1, name: 'Media', exact: true })).toBeVisible();
    for (const column of ['Filename', 'Size', 'Type', 'Application reference', 'Uploaded', 'Status']) {
      await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
    }
    const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: seed.assetFilename }) });
    await expect(row).toContainText('image/png');
    await expect(row).toContainText('Not provided');
    await expect(row.locator('[data-status="COMPLETED"]')).toBeVisible();
    await expect(page.getByText(/Showing 1-\d+ of [\d,]+ media/)).toBeVisible();

    await row.getByRole('link', { name: seed.assetFilename }).click();
    await expect(page).toHaveURL(new RegExp(`/media/${seed.assetId}$`));
    await expect(page.getByRole('heading', { name: seed.assetFilename })).toBeVisible();
  });

  test('the filename search narrows the list, shows the applied filter, and can be cleared', async ({ page, seed }) => {
    await page.goto('/media');
    await filenameField(page).fill(seed.assetFilename);
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(new RegExp(`/media\\?q=${encodeURIComponent(seed.assetFilename).replace(/\./g, '\\.')}$`));
    await expect(page.getByRole('link', { name: seed.assetFilename })).toBeVisible();
    await expect(page.getByText(/Showing 1-1 of 1 media/)).toBeVisible();
    await expect(page.getByLabel(`Remove Filename: ${seed.assetFilename}`)).toBeVisible();
    await expect(filenameField(page)).toHaveValue(seed.assetFilename);

    await filenameField(page).fill('no-such-file-anywhere.png');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByRole('heading', { name: 'No media matches these filters' })).toBeVisible();
    await expect(page.getByText('Try removing a filter or broadening your search.')).toBeVisible();
    await page.getByRole('button', { name: 'Reset filters' }).click();
    await expect(page).toHaveURL(/\/media$/);
    await expect(page.getByRole('link', { name: seed.assetFilename })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reset', exact: true })).toBeDisabled();
  });

  test('status and media-family filters apply together and survive a reload', async ({ page, seed }) => {
    await page.goto('/media');
    await statusField(page).selectOption('COMPLETED');
    await mediaField(page).selectOption('image');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/status=COMPLETED/);
    await expect(page).toHaveURL(/type=image/);
    await expect(page.getByRole('link', { name: seed.assetFilename })).toBeVisible();
    await page.reload();
    await expect(statusField(page)).toHaveValue('COMPLETED');
    await expect(mediaField(page)).toHaveValue('image');
    await expect(page.getByLabel('Remove Status: Completed')).toBeVisible();
    await expect(page.getByLabel('Remove Type: Images')).toBeVisible();

    await mediaField(page).selectOption('video');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByRole('heading', { name: 'No media matches these filters' })).toBeVisible();
    await page.getByLabel('Remove Type: Videos').click();
    await expect(page).not.toHaveURL(/type=/);
    await expect(page.getByRole('link', { name: seed.assetFilename })).toBeVisible();
  });

  test('rejects a date range that ends before it starts', async ({ page }) => {
    await page.goto('/media');
    await page.getByLabel('Created from').fill('2026-06-10');
    await page.getByLabel('Created through').fill('2026-06-01');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'From date must not be after To date.' })).toBeVisible();
    await expect(page).toHaveURL(/\/media$/);
  });

  test('shows the first-use empty state when the project has no media', async ({ page }) => {
    await skipServerPrefetch(page);
    await page.route('**/api/backend/assets?*', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ content: [], number: 0, size: 20, numberOfElements: 0, totalElements: 0, totalPages: 0, first: true, last: true, empty: true }),
    }));
    await page.goto('/media');
    await expect(page.getByRole('heading', { name: 'No media found' })).toBeVisible();
    await expect(page.getByText('Media appears here after an API upload or a pipeline test.')).toBeVisible();
    await page.getByRole('link', { name: 'Test your first pipeline' }).click();
    await expect(page).toHaveURL(/\/media\/upload$/);
  });

  test('reports a failed load and offers a reset', async ({ page }) => {
    await skipServerPrefetch(page);
    await page.route('**/api/backend/assets?*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Assets are unavailable' }) }));
    await page.goto('/media?q=anything');
    await expect(page.getByRole('heading', { name: 'Could not load media' })).toBeVisible();
    await expect(page.getByText('Assets are unavailable')).toBeVisible();
    await page.unroute('**/api/backend/assets?*');
    await page.getByRole('button', { name: 'Reset filters' }).click();
    await expect(page).toHaveURL(/\/media$/);
  });

  test('"Test a pipeline" opens the upload page', async ({ page }) => {
    await page.goto('/media');
    await page.getByRole('button', { name: 'Test a pipeline' }).click();
    await expect(page).toHaveURL(/\/media\/upload$/);
  });

  test('pages through a long list with Previous and Next', async ({ page, seed }) => {
    await skipServerPrefetch(page);
    const asset = {
      id: seed.assetId, filename: seed.assetFilename, size: 1024, contentType: 'image/png', uploadStatus: 'COMPLETED',
      createdAt: new Date().toISOString(), parentAssetId: null, producingJobId: null, externalSubjectId: null, externalReference: null,
    };
    await page.route('**/api/backend/assets?*', async (route) => {
      const number = Number(new URL(route.request().url()).searchParams.get('page') ?? '0');
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
        content: [asset], number, size: 20, numberOfElements: 1, totalElements: 21, totalPages: 2, first: number === 0, last: number === 1, empty: false,
      }) });
    });
    await page.goto('/media');
    await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await expect(page.getByText('Showing 1-1 of 21 media')).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page).toHaveURL(/\/media\?page=1$/);
    await expect(page.getByText('Showing 21-21 of 21 media')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Previous' }).click();
    await expect(page).toHaveURL(/\/media\?page=0$/);
  });
});

test.describe('asset detail', () => {
  test('shows the source asset: facts, preview, download and empty lineage', async ({ page, seed }) => {
    await page.goto(`/media/${seed.assetId}`);
    await expect(page.getByRole('heading', { name: seed.assetFilename })).toBeVisible();
    await expect(page.getByText(seed.assetId, { exact: true })).toBeVisible();
    await expect(page.locator('[data-status="COMPLETED"]')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'File Size' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Content Type' })).toBeVisible();
    await expect(page.getByText('image/png', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Uploaded At' })).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Image preview' })).toBeVisible();
    await expect(page.getByAltText(`Preview of ${seed.assetFilename}`)).toHaveAttribute('src', `/api/downloads/assets/${seed.assetId}?inline=1`);
    await expect(page.getByRole('heading', { name: 'Safe actions' })).toBeVisible();
    await expect(page.getByRole('link', { name: `Download ${seed.assetFilename}` })).toHaveAttribute('href', `/api/downloads/assets/${seed.assetId}`);

    await expect(page.getByRole('heading', { name: 'Lineage' })).toBeVisible();
    await expect(page.getByText('Parent asset')).toBeVisible();
    await expect(page.getByText('Producing run')).toBeVisible();
    await expect(page.getByText('Upload state')).toBeVisible();
    await expect(page.getByText('Not available')).toHaveCount(2);
  });

  test('the downloaded file is the uploaded image', async ({ page, seed }) => {
    const response = await page.request.get(`/api/downloads/assets/${seed.assetId}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/png');
    expect((await response.body()).subarray(1, 4).toString()).toBe('PNG');
  });

  test('an output asset links back to the run that produced it', async ({ page, seed }) => {
    await page.goto(`/media/${seed.outputAssetId}`);
    await expect(page.getByRole('heading', { name: seed.outputFilename })).toBeVisible();
    await expect(page.getByText('image/webp', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: `Download ${seed.outputFilename}` })).toBeVisible();
    const producingRun = page.getByRole('link', { name: seed.runId, exact: true });
    await expect(producingRun).toHaveAttribute('href', `/runs/${seed.runId}`);
    await producingRun.click();
    await expect(page).toHaveURL(new RegExp(`/runs/${seed.runId}$`));
    await expect(page.getByRole('heading', { name: 'Run details' })).toBeVisible();
  });

  test('"Back to Media" returns to the list', async ({ page, seed }) => {
    await page.goto(`/media/${seed.assetId}`);
    await page.getByRole('link', { name: 'Back to Media' }).click();
    await expect(page).toHaveURL(/\/media$/);
  });

  test('a pending upload has no preview or download yet', async ({ page, seed }) => {
    await page.route(`**/api/backend/assets/${MISSING_ID}`, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      id: MISSING_ID, filename: 'pending.png', size: 2048, contentType: 'image/png', uploadStatus: 'PENDING',
      createdAt: new Date().toISOString(), parentAssetId: seed.assetId, producingJobId: null, externalSubjectId: null, externalReference: null,
    }) }));
    await page.goto(`/media/${MISSING_ID}`);
    await expect(page.getByRole('heading', { name: 'pending.png' })).toBeVisible();
    await expect(page.locator('[data-status="PENDING"]')).toBeVisible();
    await expect(page.getByText('This asset is pending upload verification.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Image preview' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^Download / })).toHaveCount(0);
    await expect(page.getByRole('link', { name: seed.assetId })).toHaveAttribute('href', `/media/${seed.assetId}`);
  });

  test('an unknown asset reports an error and still offers the way back', async ({ page }) => {
    await page.goto(`/media/${MISSING_ID}`);
    await expect(page.getByRole('heading', { name: 'Error Loading Asset' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to Media' })).toBeVisible();
  });
});
