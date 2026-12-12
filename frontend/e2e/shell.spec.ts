import { AUTH_STATE, expect, test } from './support/seed';
import { backend, expectOk, signInThroughForm, signOutThroughShell } from './support/session';

const sidebar = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Main navigation' });

test.describe('signed in', () => {
  test.use({ storageState: AUTH_STATE });

  test('the sidebar reaches every console page', async ({ page }) => {
    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Platform Overview' })).toBeVisible();
    await expect(sidebar(page).getByRole('link')).toHaveCount(8);

    const pages: Array<[name: string, url: RegExp, heading: string | RegExp]> = [
      ['Assets', /\/assets$/, 'Assets'],
      ['Runs', /\/jobs$/, 'Runs'],
      ['Pipelines', /\/pipelines$/, 'Build a media pipeline'],
      ['Processor Market', /\/processors$/, /Composable media capabilities/],
      ['Governance', /\/governance$/, 'Governance decisions'],
      ['API Quick Start', /\/quick-start$/, 'API Quick Start'],
      ['Settings', /\/settings$/, 'Developer settings'],
      ['Overview', /\/app$/, 'Platform Overview'],
    ];
    for (const [name, url, heading] of pages) {
      await sidebar(page).getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(url);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    }
  });

  test('the header "Build pipeline" button and the brand link navigate', async ({ page }) => {
    await page.goto('/settings');
    await page.getByRole('link', { name: 'Build pipeline' }).click();
    await expect(page).toHaveURL(/\/pipelines$/);
    await page.getByRole('link', { name: /Sluice/ }).first().click();
    await expect(page).toHaveURL(/\/app$/);
  });

  test('the mobile menu reaches pages and closes after choosing one', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await expect(page.getByRole('button', { name: 'Close navigation menu' })).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Runs' }).click();
    await expect(page).toHaveURL(/\/jobs$/);
    await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeVisible();
  });

  test('the session panel shows the account and the role in the selected project', async ({ page, seed }) => {
    await page.goto('/app');
    await expect(page.getByText(seed.email)).toBeVisible();
    await expect(page.getByText('OWNER', { exact: false }).first()).toBeVisible();
    await expect(page.getByLabel('Selected project').first()).toHaveValue(seed.projectId);
  });

  test('switching project reloads the data for that project, and back again', async ({ page, seed }) => {
    const otherName = `Empty project ${Date.now()}`;
    const created = await backend(page.request, 'POST', '/projects', { data: { name: otherName } });
    await expectOk(created, 'Creating the second project');
    const other = await created.json() as { id: string };

    await page.goto('/assets');
    await expect(page.getByRole('link', { name: seed.assetFilename })).toBeVisible();
    const selector = page.getByLabel('Selected project').first();
    await expect(selector.locator('option')).toContainText([seed.projectName, otherName], { useInnerText: true });
    await expect(selector).toHaveValue(seed.projectId);

    await selector.selectOption(other.id);
    await expect(page.getByRole('status').filter({ hasText: `Switched to ${otherName}.` })).toBeVisible();
    await expect(selector).toHaveValue(other.id);
    await expect(page.getByText('No assets found')).toBeVisible();
    await expect(page.getByRole('link', { name: seed.assetFilename })).toHaveCount(0);
    expect((await (await page.request.get('/api/session')).json()).selectedProjectId).toBe(other.id);

    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('main').getByText(`${otherName}`)).toBeVisible();
    await expect(page.getByRole('main').getByText(/owner · selected/i).first()).toBeVisible();

    await selector.selectOption(seed.projectId);
    await expect(page.getByRole('status').filter({ hasText: `Switched to ${seed.projectName}.` })).toBeVisible();
    await page.getByRole('link', { name: 'Assets' }).click();
    await expect(page.getByRole('link', { name: seed.assetFilename })).toBeVisible();
    expect((await (await page.request.get('/api/session')).json()).selectedProjectId).toBe(seed.projectId);
  });

  test('a failed project switch keeps the current project and says so', async ({ page, seed }) => {
    await page.route('**/api/session/project', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    const otherName = `Unreachable project ${Date.now()}`;
    await expectOk(await backend(page.request, 'POST', '/projects', { data: { name: otherName } }), 'Creating the second project');
    await page.goto('/app');
    const selector = page.getByLabel('Selected project').first();
    await selector.selectOption({ label: otherName });
    await expect(page.getByRole('alert').filter({ hasText: 'Could not switch project. Your current session is still active.' })).toBeVisible();
    await expect(selector).toHaveValue(seed.projectId);
  });

  test('a failed sign-out keeps the session and says so', async ({ page }) => {
    await page.route('**/api/session/logout', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto('/app');
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await expect(page.getByRole('alert').filter({ hasText: 'Could not sign out. Please try again.' })).toBeVisible();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('heading', { name: 'Platform Overview' })).toBeVisible();
  });

  test('signing out clears the session cookies and protects the console', async ({ page, context }) => {
    await page.goto('/app');
    await signOutThroughShell(page);
    const names = (await context.cookies()).map((cookie) => cookie.name);
    expect(names).not.toContain('sluice_session');
    expect(names).not.toContain('sluice_csrf');
    await page.goto('/pipelines');
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get('/api/session')).status()).toBe(401);
  });
});

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('signing in with the seeded account opens the overview, and a wrong password does not', async ({ page, seed }) => {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(seed.email);
    await page.getByLabel('Password', { exact: true }).fill('not-the-password-2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'The email or password is incorrect.' })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await signInThroughForm(page, seed);
    await expect(page.getByText(seed.email)).toBeVisible();
  });

  test('the dashboard session API and proxy refuse anonymous calls', async ({ page }) => {
    expect((await page.request.get('/api/session')).status()).toBe(401);
    expect((await page.request.get('/api/backend/assets')).status()).toBe(401);
    expect((await page.request.get('/api/downloads/assets/00000000-0000-0000-0000-000000000000')).status()).toBeGreaterThanOrEqual(400);
  });
});
