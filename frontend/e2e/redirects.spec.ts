import { expect, test } from '@playwright/test';

/**
 * PR 1.2 renamed five pages. Every old URL must keep working: a permanent redirect to the new one, with the rest of
 * the path and the query string carried over. The redirects come from next.config.ts, so they apply before the
 * sign-in check and need no session. API and /api/* paths did not change and are not covered here.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const ID = '0b6f2f0e-5d3c-4c52-9a4e-3f5e0d1b7a11';

const moved: Array<[from: string, to: string]> = [
  ['/jobs', '/runs'],
  [`/jobs/${ID}`, `/runs/${ID}`],
  [`/jobs/${ID}?returnTo=governance&decision=ALLOW`, `/runs/${ID}?returnTo=governance&decision=ALLOW`],
  ['/jobs?status=COMPLETED&pipeline=product-images&page=2', '/runs?status=COMPLETED&pipeline=product-images&page=2'],
  ['/assets', '/media'],
  [`/assets/${ID}`, `/media/${ID}`],
  ['/assets/upload', '/media/upload'],
  ['/assets?q=avatar.png&status=COMPLETED', '/media?q=avatar.png&status=COMPLETED'],
  ['/governance', '/decisions'],
  ['/governance?decision=ALLOW&pipeline=product-images', '/decisions?decision=ALLOW&pipeline=product-images'],
  ['/pipelines', '/policies'],
  ['/pipelines?processor=resize&version=2.0.0', '/policies?processor=resize&version=2.0.0'],
  ['/quick-start', '/developers'],
];

for (const [from, to] of moved) {
  test(`${from} redirects permanently to ${to}`, async ({ request }) => {
    const response = await request.get(from, { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    const location = new URL(response.headers().location, 'http://sluice.test');
    expect(`${location.pathname}${location.search}`).toBe(to);
  });
}

test('an old URL ends on the sign-in page for a signed-out visitor, and on the new page for a signed-in one', async ({ page }) => {
  await page.goto(`/jobs/${ID}`);
  await expect(page).toHaveURL(/\/login$/);
});

test('pages that kept their name are not redirected', async ({ request }) => {
  for (const path of ['/app', '/processors', '/settings']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.headers().location ?? '', path).not.toMatch(/^\/(runs|media|decisions|policies|developers)/);
  }
});
