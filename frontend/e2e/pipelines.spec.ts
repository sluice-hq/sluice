import type { Page } from '@playwright/test';
import { AUTH_STATE, expect, test } from './support/seed';

test.use({ storageState: AUTH_STATE });

const stepIds = (page: Page) => page.getByRole('region', { name: 'Pipeline definition steps' }).getByLabel('Step id').evaluateAll(
  (inputs) => inputs.map((input) => (input as HTMLInputElement).value),
);

async function processorsInJson(page: Page): Promise<string[]> {
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  const definition = JSON.parse(await page.getByLabel('Canonical pipeline JSON').inputValue());
  await page.getByRole('button', { name: 'Form', exact: true }).click();
  return definition.steps.map((step: { processor: string }) => step.processor);
}

test('opens on a blank pipeline with starter templates for the enabled processors', async ({ page }) => {
  await page.goto('/policies');
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Starter templates' })).toBeVisible();
  await expect(page.getByRole('button', { name: /WebP delivery/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /Resize \+ WebP/ })).toBeEnabled();
  await expect(page.getByText('No processor steps yet. Apply a starter template or add the next compatible enabled release.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Validate', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Publish immutable version' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Form', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a template can be applied to an empty pipeline without confirmation, then steps edited in the form', async ({ page }) => {
  await page.goto('/policies');
  await page.getByRole('button', { name: /Resize \+ WebP/ }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Template applied: Resize + WebP.' })).toBeVisible();
  expect(await stepIds(page)).toEqual(['step-1', 'step-2', 'step-3']);
  expect(await processorsInJson(page)).toEqual(['mime-validation', 'resize', 'webp']);
  await expect(page.getByText('Unsaved changes. Save and validate before publishing.')).toBeVisible();

  // Move the resize step first, and the order is reflected in the definition.
  const steps = page.getByRole('region', { name: 'Pipeline definition steps' });
  await steps.getByRole('button', { name: 'Move up' }).nth(1).click();
  expect(await processorsInJson(page)).toEqual(['resize', 'mime-validation', 'webp']);
  await expect(steps.getByRole('button', { name: 'Move up' }).first()).toBeDisabled();
  await expect(steps.getByRole('button', { name: 'Move down' }).last()).toBeDisabled();
  await steps.getByRole('button', { name: 'Move down' }).first().click();
  expect(await processorsInJson(page)).toEqual(['mime-validation', 'resize', 'webp']);

  // Remove the last step, then add the next compatible release back.
  await steps.getByRole('button', { name: 'Remove step' }).last().click();
  expect(await processorsInJson(page)).toEqual(['mime-validation', 'resize']);
  await page.getByRole('button', { name: 'Add ordered step' }).click();
  expect((await processorsInJson(page)).length).toBe(3);
  expect(await stepIds(page)).toEqual(['step-1', 'step-2', 'step-3']);
});

test('the selected processor shows its contract and warns when the previous output is incompatible', async ({ page }) => {
  await page.goto('/policies');
  await page.getByRole('button', { name: /WebP delivery/ }).click();
  const steps = page.getByRole('region', { name: 'Pipeline definition steps' });
  await expect(steps.getByText('WebP Encoder v2.0.0').first()).toBeVisible();
  await expect(steps.getByText(/Accepts .* produces image\/webp/)).toBeVisible();
  await expect(page.getByLabel('quality number')).toBeVisible();
  await page.getByLabel('Input MIME types').fill('application/pdf');
  await expect(page.getByRole('alert').filter({ hasText: 'This processor cannot accept the preceding output.' }).first()).toBeVisible();
});

test('the JSON editor and the form edit the same definition, and bad JSON blocks the switch back', async ({ page }) => {
  await page.goto('/policies');
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  await expect(page.getByRole('button', { name: 'JSON', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const editor = page.getByLabel('Canonical pipeline JSON');
  const definition = JSON.parse(await editor.inputValue());
  expect(definition).toMatchObject({ schemaVersion: '1', slug: 'my-pipeline', steps: [] });

  await editor.fill('{ "broken": ');
  await page.getByRole('button', { name: 'Form', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Fix the JSON syntax before opening Form view.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'JSON', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await editor.fill(JSON.stringify({ ...definition, input: { ...definition.input, mimeTypes: ['image/webp'] } }));
  await page.getByRole('button', { name: 'Form', exact: true }).click();
  await expect(page.getByLabel('Input MIME types')).toHaveValue('image/webp');
});

test('a step whose release is not enabled for the project is flagged and cannot be published', async ({ page }) => {
  await page.goto('/policies');
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  const editor = page.getByLabel('Canonical pipeline JSON');
  const definition = JSON.parse(await editor.inputValue());
  definition.steps = [{ id: 'ghost', processor: 'not-a-real-processor', version: '9.9.9', config: {} }];
  await editor.fill(JSON.stringify(definition));
  await page.getByRole('button', { name: 'Form', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '1 step release(s) are not enabled for this project.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Processors' })).toHaveAttribute('href', '/processors');
});

test('an existing published pipeline opens read-only with its version history and no draft to publish', async ({ page, seed }) => {
  await page.goto('/policies');
  await page.getByRole('button', { name: new RegExp(seed.pipelineName) }).click();
  await expect(page.getByRole('button', { name: new RegExp(seed.pipelineName) })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByLabel('Name')).toHaveValue(seed.pipelineName);
  await expect(page.getByLabel('Name')).toBeDisabled();
  await expect(page.getByLabel('Description')).toHaveValue('Created by the e2e setup');
  await expect(page.getByRole('heading', { name: 'Version history' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Versions' }).getByRole('listitem').first()).toContainText(/v1.*Published.*Stable/);
  await expect(page.getByLabel('Pipeline slug')).toHaveValue(seed.pipelineSlug);
  await expect(page.getByRole('button', { name: 'Publish immutable version' })).toBeDisabled();
  expect((await stepIds(page))).toEqual(['govern', 'resize', 'encode']);
  await expect(page.getByRole('button', { name: new RegExp(seed.pipelineName) })).toContainText('Published v1');
});

test('validating a draft with an invalid configuration reports the problems by path, and Publish stays disabled until it validates again', async ({ page }) => {
  await page.goto('/policies');
  await page.getByLabel('Name').fill(`Invalid draft ${Date.now()}`);
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  const editor = page.getByLabel('Canonical pipeline JSON');
  const definition = JSON.parse(await editor.inputValue());
  definition.slug = `invalid-${Date.now()}`;
  definition.steps = [{ id: 'encode', processor: 'webp', version: '2.0.0', config: { quality: 500 } }];
  await editor.fill(JSON.stringify(definition));
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible();

  await page.getByRole('button', { name: 'Validate', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Validation found issues.' })).toBeVisible();
  await expect(page.getByText('1 validation issue(s)')).toBeVisible();
  await expect(page.getByText('/steps/0/config/quality: Configuration value exceeds the allowed maximum.')).toBeVisible();

  // Publish stays disabled after a failed validation, and editing and saving alone does not bring it back.
  const publish = page.getByRole('button', { name: 'Publish immutable version' });
  await expect(publish).toBeDisabled();
  definition.steps = [{ id: 'encode', processor: 'webp', version: '2.0.0', config: { quality: 80 } }];
  await editor.fill(JSON.stringify(definition));
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible();
  await expect(publish).toBeDisabled();

  // Only a validation that passes enables it again.
  await page.getByRole('button', { name: 'Validate', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'ready to publish' })).toBeVisible();
  await expect(publish).toBeEnabled();
});

test('a new pipeline derives its slug from its name, the slug stays editable, and a conflicting save is reported without discarding the draft', async ({ page }) => {
  // A second pipeline saved from the form in the same project would clash if the slug were fixed; the conflict
  // itself is mocked here so no pipeline is created.
  await page.route('**/api/backend/pipelines', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'The request conflicts with an existing resource.' }) })
    : route.continue());
  await page.goto('/policies');
  const stamp = Date.now();
  await page.getByLabel('Name').fill(`Form pipeline ${stamp}`);
  await expect(page.getByLabel('Pipeline slug')).toHaveValue(`form-pipeline-${stamp}`);
  await page.getByRole('button', { name: /WebP delivery/ }).click();
  await expect(page.getByLabel('Pipeline slug')).toBeEnabled();

  await page.getByLabel('Pipeline slug').fill('Custom Slug');
  await expect(page.getByLabel('Pipeline slug')).toHaveValue('custom-slug');
  await page.getByLabel('Name').fill(`Renamed pipeline ${stamp}`);
  await expect(page.getByLabel('Pipeline slug')).toHaveValue('custom-slug');
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  expect(JSON.parse(await page.getByLabel('Canonical pipeline JSON').inputValue())).toMatchObject({ slug: 'custom-slug' });
  await page.getByRole('button', { name: 'Form', exact: true }).click();

  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'The request conflicts with an existing resource.' })).toBeVisible();
  await expect(page.getByText('Unsaved changes. Save and validate before publishing.')).toBeVisible();
  expect(await stepIds(page)).toEqual(['step-1', 'step-2']);
});

test('the slug of a new pipeline steps aside for one that already exists', async ({ page, seed }) => {
  await page.goto('/policies');
  await expect(page.getByRole('button', { name: new RegExp(seed.pipelineName) })).toBeVisible();
  await page.getByLabel('Name').fill(seed.pipelineSlug);
  await expect(page.getByLabel('Pipeline slug')).toHaveValue(`${seed.pipelineSlug}-2`);
});

test('"New pipeline" resets the editor after a pipeline was opened', async ({ page, seed }) => {
  await page.goto('/policies');
  await page.getByRole('button', { name: new RegExp(seed.pipelineName) }).click();
  await expect(page.getByLabel('Name')).toBeDisabled();
  await page.getByRole('button', { name: 'New pipeline' }).click();
  await expect(page.getByLabel('Name')).toBeEnabled();
  await expect(page.getByLabel('Name')).toHaveValue('My pipeline');
  await expect(page.getByLabel('Pipeline slug')).toHaveValue('my-pipeline');
  await expect(page.getByRole('heading', { name: 'Version history' })).toHaveCount(0);
});

test('the search and state filters list the matching pipelines and report no match', async ({ page, seed }) => {
  await page.goto('/policies');
  await expect(page.getByText(/Showing \d+ of \d+ pipelines/)).toBeVisible();
  await page.getByLabel('Search pipelines').fill(seed.pipelineSlug.toUpperCase());
  await expect(page.getByText('Showing 1 of', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(seed.pipelineName) })).toBeVisible();
  await page.getByLabel('Pipeline state').selectOption('draft');
  await expect(page.getByText('No pipelines match this search and state.')).toBeVisible();
  await page.getByLabel('Pipeline state').selectOption('published');
  await expect(page.getByRole('button', { name: new RegExp(seed.pipelineName) })).toBeVisible();
});

test('the processor picker opens from the Processors link for the selected release', async ({ page }) => {
  await page.goto('/policies?processor=resize&version=2.0.0');
  await expect(page.getByRole('status').filter({ hasText: 'Image Resize v2.0.0 added from Processors.' })).toBeVisible();
  expect(await stepIds(page)).toEqual(['resize-1']);
});
