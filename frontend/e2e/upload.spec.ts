import type { Page } from '@playwright/test';
import { AUTH_STATE, expect, test, type Seed } from './support/seed';
import { sampleImage } from './support/session';

test.use({ storageState: AUTH_STATE });

async function choosePipeline(page: Page, seed: Seed) {
  const picker = page.getByRole('combobox', { name: 'Published pipeline' });
  await picker.fill(seed.pipelineSlug);
  await picker.press('Enter');
  await expect(page.getByRole('note')).toContainText('Accepted types: image/png');
}

const png = (name: string) => ({ name, mimeType: 'image/png', buffer: sampleImage() });

test('starts with nothing selected and explains what to do first', async ({ page, seed }) => {
  await page.goto('/assets/upload');
  await expect(page.getByRole('heading', { name: 'Test a pipeline' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '1. Select the pipeline' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '2. Choose a compatible file' })).toBeVisible();
  await expect(page.getByText('Select a pipeline to enable file selection')).toBeVisible();
  await expect(page.locator('#file-upload')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Upload and create run' })).toBeDisabled();

  await page.getByRole('combobox', { name: 'Published pipeline' }).focus();
  const options = page.getByRole('listbox', { name: 'Published pipelines' }).getByRole('option');
  await expect(options.filter({ hasText: seed.pipelineName })).toContainText(`${seed.pipelineSlug} · Published v1`);

  await page.getByRole('link', { name: 'Back to Assets' }).click();
  await expect(page).toHaveURL(/\/assets$/);
});

test('choosing a pipeline shows its limits, and a chosen file can be checked and removed', async ({ page, seed }) => {
  await page.goto('/assets/upload');
  await choosePipeline(page, seed);
  await expect(page.getByRole('note')).toContainText('Maximum file size:');
  await expect(page.getByRole('note')).toContainText('verified server-side up to');
  await expect(page.getByText('Click or drag a file here')).toBeVisible();

  await page.locator('#file-upload').setInputFiles({ name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) });
  await expect(page.getByRole('alert').filter({ hasText: 'Choose a non-empty file.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload and create run' })).toBeDisabled();

  await page.locator('#file-upload').setInputFiles(png('chosen.png'));
  await expect(page.getByText('chosen.png')).toBeVisible();
  await expect(page.getByText(/image\/png · /)).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Choose a non-empty file.' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Upload and create run' })).toBeEnabled();

  await page.getByRole('button', { name: 'Remove selected file' }).click();
  await expect(page.getByText('chosen.png')).toHaveCount(0);
  await expect(page.getByText('Click or drag a file here')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload and create run' })).toBeDisabled();
});

test('a failed upload-URL request names the failed phase, and "Start over" clears it', async ({ page, seed }) => {
  await page.route('**/api/backend/uploads', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Storage is unavailable.' }) })
    : route.continue());
  await page.goto('/assets/upload');
  await choosePipeline(page, seed);
  await page.locator('#file-upload').setInputFiles(png('will-fail.png'));
  await page.getByRole('button', { name: 'Upload and create run' }).click();

  const failure = page.getByRole('alert').filter({ hasText: 'Test could not continue' });
  await expect(failure).toContainText('Storage is unavailable.');
  await expect(failure).toContainText('Completed phases are retained; retry resumes at the failed phase with the same idempotency key.');
  const progress = page.getByRole('list', { name: 'Test progress' });
  await expect(progress.getByRole('listitem')).toHaveText(['1Create upload URL', '2Transfer file', '3Verify upload', '4Create run']);
  await expect(progress.getByRole('listitem').first()).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('button', { name: 'Retry create upload url' })).toBeVisible();

  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(failure).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Upload and create run' })).toBeEnabled();
});

test('a failed transfer is retried from the transfer phase, without asking for a new upload URL', async ({ page, seed }) => {
  let uploadUrlRequests = 0;
  page.on('request', (request) => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/backend/uploads') uploadUrlRequests += 1; });
  let rejectTransfer = true;
  await page.route((url) => url.port === '10000' || url.pathname.includes('/devstoreaccount1/'), (route) => {
    if (route.request().method() === 'PUT' && rejectTransfer) {
      return route.fulfill({ status: 403, contentType: 'application/xml', body: '<Error/>' });
    }
    return route.continue();
  });
  await page.goto('/assets/upload');
  await choosePipeline(page, seed);
  await page.locator('#file-upload').setInputFiles(png('retry-transfer.png'));
  await page.getByRole('button', { name: 'Upload and create run' }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'Test could not continue' })).toContainText('The storage transfer failed.');
  await expect(page.getByRole('list', { name: 'Test progress' }).getByRole('listitem').nth(1)).toHaveAttribute('aria-current', 'step');
  expect(uploadUrlRequests).toBe(1);

  rejectTransfer = false;
  await page.getByRole('button', { name: 'Retry transfer file' }).click();
  await expect(page.getByRole('heading', { name: 'Run created' })).toBeVisible({ timeout: 90_000 });
  expect(uploadUrlRequests).toBe(1);

  await page.getByRole('button', { name: 'Test another file' }).click();
  await expect(page.getByRole('heading', { name: 'Run created' })).toHaveCount(0);
  await expect(page.getByText('Click or drag a file here')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Published pipeline' })).not.toHaveValue('');
});

test('the run created by an upload opens from the confirmation', async ({ page, seed }) => {
  await page.goto('/assets/upload');
  await choosePipeline(page, seed);
  await page.locator('#file-upload').setInputFiles(png('view-run.png'));
  await page.getByRole('button', { name: 'Upload and create run' }).click();
  await expect(page.getByRole('heading', { name: 'Run created' })).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'View run' }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Run details' })).toBeVisible();
  await expect(page.getByText(`Pipeline ${seed.pipelineSlug}`, { exact: false })).toBeVisible();
});
