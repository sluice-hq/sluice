import type { Page } from '@playwright/test';
import { AUTH_STATE, expect, test } from './support/seed';

test.use({ storageState: AUTH_STATE });

/** The innermost container that holds both the key's name and its Revoke button. */
const keyRow = (page: Page, name: string) => page.getByRole('main').locator('div')
  .filter({ has: page.getByText(name, { exact: true }) })
  .filter({ has: page.getByRole('button', { name: 'Revoke', exact: true }) })
  .last();

test('lists the projects with the caller role and marks the selected one', async ({ page, seed }) => {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByText('Manage projects and application credentials.')).toBeVisible();
  const projects = page.getByRole('main').getByText(seed.projectName);
  await expect(projects).toBeVisible();
  await expect(page.getByRole('main').getByText(/owner · selected/i)).toBeVisible();
});

test('creating a project selects it and clears the form', async ({ page }) => {
  const name = `Settings project ${Date.now()}`;
  await page.goto('/settings');
  const field = page.getByPlaceholder('New project name');
  await field.fill(name);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Project created and selected.' })).toBeVisible();
  await expect(page.getByRole('main').getByText(name)).toBeVisible();
  await expect(field).toHaveValue('');
  await expect(page.getByLabel('Selected project').first()).toHaveText(new RegExp(name));
  const session = await (await page.request.get('/api/session')).json();
  expect(session.projects.find((project: { id: string; name: string }) => project.id === session.selectedProjectId).name).toBe(name);
  // The new project has no keys of its own.
  await expect(page.getByText('Revoked', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Revoke', exact: true })).toHaveCount(0);
});

test('a project name and a key name are required', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByPlaceholder('New project name')).toHaveAttribute('required', '');
  await expect(page.getByPlaceholder('Key name, e.g. storefront-dev')).toHaveAttribute('required', '');
  await page.getByRole('button', { name: 'Create API key' }).click();
  await expect(page.getByText('Copy this key now. It cannot be shown again.')).toHaveCount(0);
  await expect(page.locator('input[readonly]')).toHaveCount(0);
});

test('a created key is shown once, listed as never used, and gone after leaving the page', async ({ page }) => {
  const name = `settings-key-${Date.now()}`;
  await page.goto('/settings');
  await page.getByPlaceholder('Key name, e.g. storefront-dev').fill(name);
  await page.getByRole('button', { name: 'Create API key' }).click();
  await expect(page.getByText('Copy this key now. It cannot be shown again.')).toBeVisible();
  const key = await page.locator('input[readonly]').inputValue();
  expect(key).toMatch(/^sl_live_/);
  const row = keyRow(page, name);
  await expect(row).toContainText('never used');
  await page.getByRole('link', { name: 'Runs' }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.locator('input[readonly]')).toHaveCount(0);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
});

test('a key works against the public API until it is revoked', async ({ page, seed }) => {
  const name = `revocable-${Date.now()}`;
  await page.goto('/settings');
  await page.getByPlaceholder('Key name, e.g. storefront-dev').fill(name);
  await page.getByRole('button', { name: 'Create API key' }).click();
  const key = await page.locator('input[readonly]').inputValue();
  const check = () => page.request.get(`${seed.apiBaseUrl}/pipelines/published`, { headers: { 'X-API-Key': key } });
  expect((await check()).status()).toBe(200);

  await keyRow(page, name).getByRole('button', { name: 'Revoke', exact: true }).click();
  await page.getByRole('dialog', { name: 'Revoke API key?' }).getByRole('button', { name: 'Revoke key' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'API key revoked.' })).toBeVisible();
  await expect.poll(async () => (await check()).status()).toBeGreaterThanOrEqual(401);
});

test('a failed project or key request is reported without losing the page', async ({ page }) => {
  await page.route('**/api/backend/projects', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Projects are unavailable' }) })
    : route.continue());
  await page.goto('/settings');
  await page.getByPlaceholder('New project name').fill('Will not be created');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Projects are unavailable' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create project' })).toBeEnabled();
});
