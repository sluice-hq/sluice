import type { Page } from '@playwright/test';

/** Mirrors SKIP_PREFETCH_HEADER in src/components/data/Prefetch.tsx. */
const SKIP_PREFETCH_HEADER = 'x-sluice-skip-prefetch';

/**
 * Console list pages and the overview load their first data on the server, which `page.route` cannot see. A spec that
 * mocks one of those API calls calls this first, so the browser makes the request and the mock answers it.
 */
export async function skipServerPrefetch(page: Page): Promise<void> {
  await page.setExtraHTTPHeaders({ [SKIP_PREFETCH_HEADER]: '1' });
}
