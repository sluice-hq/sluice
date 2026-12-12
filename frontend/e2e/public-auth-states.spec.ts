import { expect, test, type Page } from '@playwright/test';

/**
 * Public pages and their error states. Responses are mocked at the browser so the API's per-client rate limits
 * (5 sign-ups, 10 sign-ins, 8 verification attempts per 15 minutes) are not spent on error paths; the real
 * round trips are in golden-path.spec.ts. These specs never need a signed-in user.
 */
test.use({ storageState: { cookies: [], origins: [] } });

/** Next.js keeps its own empty role=alert route announcer on every page, so match the alert by text. */
async function expectAlert(page: Page, text: string) {
  await expect(page.getByRole('alert').filter({ hasText: text })).toBeVisible();
}

function mockJson(page: Page, url: string, status: number, body: unknown, headers: Record<string, string> = {}) {
  return page.route(url, (route) => route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) }));
}

test.describe('landing page', () => {
  test('presents the product and links to sign in, sign up and the dashboard', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Turn media uploads into governed outputs.');
    for (const heading of ['Composable pipelines', 'Curated processors', 'Governance included']) {
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    }
    for (const proof of ['Versioned pipelines and processor contracts', 'Direct uploads with durable run results', 'WebP compression and content-safety decisions']) {
      await expect(page.getByText(proof)).toBeVisible();
    }
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    await expect(page.getByRole('link', { name: 'Start building' })).toHaveAttribute('href', '/signup');
    await expect(page.getByRole('link', { name: 'Create a workspace' })).toHaveAttribute('href', '/signup');
    await expect(page.getByRole('link', { name: 'Get started' })).toHaveAttribute('href', '/signup');
    await expect(page.getByRole('link', { name: 'Open dashboard' })).toHaveAttribute('href', '/app');
  });

  test('"Open dashboard" sends a signed-out visitor to sign in', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Open dashboard' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to Sluice' })).toBeVisible();
  });

  test('"Sign in" opens the sign-in page', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('sign-in page', () => {
  test('validates before sending anything', async ({ page }) => {
    let requests = 0;
    await page.route('**/api/session/login', async (route) => { requests += 1; await route.abort(); });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await expect(page.getByText('Enter your password.')).toBeVisible();
    await page.getByLabel('Email address').fill('not-an-email');
    await expect(page.getByText('Enter your email address.')).toHaveCount(0);
    await page.getByLabel('Password', { exact: true }).fill('some-password-2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
    expect(requests).toBe(0);
  });

  test('shows and hides the password', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Password', { exact: true }).fill('secret-password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
  });

  test('links to account creation and password recovery', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Create an account' }).click();
    await expect(page).toHaveURL(/\/signup$/);
    await expect(page.getByRole('heading', { name: 'Create your workspace' })).toBeVisible();
    await page.getByRole('link', { name: 'Sign in' }).last().click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
  });

  for (const [name, status, body, message] of [
    ['an unavailable service', 503, { detail: 'down' }, 'Sign in is temporarily unavailable. Please try again in a moment.'],
    ['a rate limit with a detail', 429, { detail: 'Too many sign-in attempts. Try again later.' }, 'Too many sign-in attempts. Try again later.'],
    ['an error without a detail', 400, {}, 'We could not sign you in. Check your details and try again.'],
  ] as const) {
    test(`reports ${name}`, async ({ page }) => {
      await mockJson(page, '**/api/session/login', status, body);
      await page.goto('/login');
      await page.getByLabel('Email address').fill('someone@example.com');
      await page.getByLabel('Password', { exact: true }).fill('some-password-2026');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expectAlert(page, message);
      await expect(page).toHaveURL(/\/login$/);
    });
  }

  test('reports a network failure', async ({ page }) => {
    await page.route('**/api/session/login', (route) => route.abort('failed'));
    await page.goto('/login');
    await page.getByLabel('Email address').fill('someone@example.com');
    await page.getByLabel('Password', { exact: true }).fill('some-password-2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expectAlert(page, 'We could not reach Sluice. Check your connection and try again.');
  });
});

test.describe('sign-up page', () => {
  test('validates each field', async ({ page }) => {
    await page.goto('/signup');
    await page.getByLabel('Email address').fill('nope');
    await page.getByLabel('Password', { exact: true }).fill('short');
    await page.getByLabel('First project name').fill('P');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
    await expect(page.getByText('Use at least 12 characters.')).toBeVisible();
    await expect(page.getByText('Name your first project.')).toHaveCount(0);
    await page.getByLabel('First project name').fill('');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Name your first project.')).toBeVisible();
  });

  test('clears a field error as soon as the field is edited', async ({ page }) => {
    await page.goto('/signup');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await page.getByLabel('Email address').fill('a');
    await expect(page.getByText('Enter your email address.')).toHaveCount(0);
    await expect(page.getByText('Create a password.')).toBeVisible();
  });

  for (const [name, status, body, message] of [
    ['an existing account', 409, { detail: 'exists' }, 'An account with this email already exists. Sign in instead, or use a different email.'],
    ['an unavailable service', 500, { detail: 'boom' }, 'We could not create your account right now. Please try again in a moment.'],
    ['a rejection with a detail', 400, { detail: 'Password is too common.' }, 'Password is too common.'],
    ['a rejection without a detail', 422, {}, 'We could not create your account. Check the details above and try again.'],
  ] as const) {
    test(`reports ${name}`, async ({ page }) => {
      await mockJson(page, '**/api/session/signup', status, body);
      await page.goto('/signup');
      await page.getByLabel('Email address').fill('new-person@example.com');
      await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
      await page.getByLabel('First project name').fill('My project');
      await page.getByRole('button', { name: 'Create account' }).click();
      await expectAlert(page, message);
      await expect(page).toHaveURL(/\/signup$/);
    });
  }

  test('sends the trimmed fields and continues to verification', async ({ page }) => {
    let sent: unknown;
    await page.route('**/api/session/signup', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ selectedProjectId: 'p' }) });
    });
    await page.goto('/signup');
    await page.getByLabel('Email address').fill('  new-person@example.com ');
    await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
    await page.getByLabel('First project name').fill('  My project ');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/verify-email\?email=new-person%40example\.com$/);
    expect(sent).toEqual({ email: 'new-person@example.com', password: 'a-long-enough-password', projectName: 'My project' });
  });
});

test.describe('verify-email page', () => {
  test('without an email shows an empty form and no confirmation message', async ({ page }) => {
    await page.goto('/verify-email');
    await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
    await expect(page.getByLabel('Email address')).toHaveValue('');
    await expect(page.getByRole('status')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Open dashboard' })).toHaveAttribute('href', '/app');
  });

  test('rejects an invalid address without calling the API', async ({ page }) => {
    let requests = 0;
    await page.route('**/api/session/verification/request', async (route) => { requests += 1; await route.abort(); });
    await page.goto('/verify-email');
    await page.getByLabel('Email address').fill('nope');
    await page.getByRole('button', { name: 'Send verification link' }).click();
    await expectAlert(page, 'Enter a valid email address.');
    expect(requests).toBe(0);
  });

  test('prefills the address from the sign-up redirect and can send another link', async ({ page }) => {
    await mockJson(page, '**/api/session/verification/request', 202, {});
    await page.goto('/verify-email?email=someone%40example.com');
    await expect(page.getByLabel('Email address')).toHaveValue('someone@example.com');
    await expect(page.getByRole('status')).toContainText('We sent a verification link to this address.');
    await page.getByRole('button', { name: 'Send another verification link' }).click();
    await expect(page.getByRole('status')).toContainText('If this address has an unverified Sluice account, we sent a verification link.');
  });

  test('tells the user how long to wait when rate limited', async ({ page }) => {
    await mockJson(page, '**/api/session/verification/request', 429, { detail: 'slow' }, { 'Retry-After': '45' });
    await page.goto('/verify-email?email=someone%40example.com');
    await page.getByRole('button', { name: 'Send another verification link' }).click();
    await expectAlert(page, 'Too many verification requests. Try again in 45 seconds.');
  });

  test('says to wait when rate limited without a Retry-After header', async ({ page }) => {
    await mockJson(page, '**/api/session/verification/request', 429, { detail: 'slow' });
    await page.goto('/verify-email');
    await page.getByLabel('Email address').fill('someone@example.com');
    await page.getByRole('button', { name: 'Send verification link' }).click();
    await expectAlert(page, 'Too many verification requests. Wait before trying again.');
  });

  test('reports a failed send', async ({ page }) => {
    await mockJson(page, '**/api/session/verification/request', 500, { detail: 'down' });
    await page.goto('/verify-email');
    await page.getByLabel('Email address').fill('someone@example.com');
    await page.getByRole('button', { name: 'Send verification link' }).click();
    await expectAlert(page, 'We could not send a verification message right now. Please try again shortly.');
  });
});

test.describe('verify-email/confirm page', () => {
  test('a link without a token is reported as incomplete and cannot be submitted', async ({ page }) => {
    await page.goto('/verify-email/confirm');
    await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();
    await expectAlert(page, 'This verification link is incomplete. Request a new one from the verification page.');
    await expect(page.getByRole('button', { name: 'Verify email' })).toBeDisabled();
    await page.getByRole('link', { name: 'Request a new link' }).click();
    await expect(page).toHaveURL(/\/verify-email$/);
  });

  for (const status of [400, 404, 410]) {
    test(`an invalid or expired token (${status}) offers a new link and keeps the button usable`, async ({ page }) => {
      await mockJson(page, '**/api/session/verification/confirm', status, { detail: 'Token expired' });
      await page.goto('/verify-email/confirm?token=expired-token');
      await page.getByRole('button', { name: 'Verify email' }).click();
      await expectAlert(page, 'This verification link is invalid or has expired. Request a new verification link to continue.');
      await expect(page.getByRole('button', { name: 'Verify email' })).toBeEnabled();
      await expect(page.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/verify-email');
    });
  }

  test('posts the token from the link', async ({ page }) => {
    let sent: unknown;
    await page.route('**/api/session/verification/confirm', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.goto('/verify-email/confirm?token=abc123');
    await page.getByRole('button', { name: 'Verify email' }).click();
    await expect(page.getByRole('status')).toHaveText('Your email is verified. You can return to your dashboard.');
    expect(sent).toEqual({ token: 'abc123' });
    await expect(page.getByRole('button', { name: 'Verify email' })).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Open dashboard' })).toHaveAttribute('href', '/app');
    await expect(page.getByRole('link', { name: 'sign in' })).toHaveAttribute('href', '/login');
  });

  test('reports a rate limit, an outage and a network failure differently', async ({ page }) => {
    await page.goto('/verify-email/confirm?token=abc123');
    const verify = page.getByRole('button', { name: 'Verify email' });

    await mockJson(page, '**/api/session/verification/confirm', 429, { detail: 'slow' });
    await verify.click();
    await expectAlert(page, 'Too many verification attempts. Wait before trying again or requesting a new link.');
    await page.unroute('**/api/session/verification/confirm');

    await mockJson(page, '**/api/session/verification/confirm', 503, { detail: 'down' });
    await verify.click();
    await expectAlert(page, 'Email verification is temporarily unavailable. Please try again shortly.');
    await page.unroute('**/api/session/verification/confirm');

    await page.route('**/api/session/verification/confirm', (route) => route.abort('failed'));
    await verify.click();
    await expectAlert(page, 'We could not reach Sluice. Check your connection and try again.');
  });
});

test.describe('forgot-password page', () => {
  test('links back to sign in', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.getByRole('link', { name: 'Back to sign in' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('reports rate limits with and without a Retry-After header', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill('someone@example.com');
    await mockJson(page, '**/api/session/recovery', 429, { detail: 'slow' }, { 'Retry-After': '90' });
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expectAlert(page, 'Too many recovery requests. Try again in 90 seconds.');
    await page.unroute('**/api/session/recovery');
    await mockJson(page, '**/api/session/recovery', 429, { detail: 'slow' });
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expectAlert(page, 'Too many recovery requests. Wait before trying again.');
  });

  test('reports a failed request and does not claim success', async ({ page }) => {
    await mockJson(page, '**/api/session/recovery', 500, { detail: 'down' });
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill('someone@example.com');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expectAlert(page, 'We could not start password recovery right now. Please try again shortly.');
    await expect(page.getByRole('status')).toHaveCount(0);
  });
});

test.describe('reset-password page', () => {
  test('a link without a token is reported as incomplete and cannot be submitted', async ({ page }) => {
    await page.goto('/reset-password');
    await expectAlert(page, 'This reset link is incomplete. Request a new reset link to continue.');
    await expect(page.getByRole('button', { name: 'Reset password' })).toBeDisabled();
    await page.getByRole('link', { name: 'Request a new reset link' }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
  });

  test('rejects a password outside 12 to 128 characters', async ({ page }) => {
    await page.goto('/reset-password?token=abc');
    await page.getByLabel('New password', { exact: true }).fill('short');
    await page.getByLabel('Confirm new password', { exact: true }).fill('short');
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expectAlert(page, 'Use a password between 12 and 128 characters.');
  });

  test('posts the token and new password, then offers sign in', async ({ page }) => {
    let sent: unknown;
    await page.route('**/api/session/reset', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.goto('/reset-password?token=abc');
    await page.getByLabel('New password', { exact: true }).fill('replacement-password-2026');
    await page.getByLabel('Confirm new password', { exact: true }).fill('replacement-password-2026');
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page.getByRole('status')).toContainText('Your password was reset.');
    expect(sent).toEqual({ token: 'abc', password: 'replacement-password-2026' });
    await expect(page.getByRole('button', { name: 'Reset password' })).toBeDisabled();
    await page.getByRole('link', { name: 'Continue to sign in' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('reports a rate limit, an outage and a network failure', async ({ page }) => {
    await page.goto('/reset-password?token=abc');
    await page.getByLabel('New password', { exact: true }).fill('replacement-password-2026');
    await page.getByLabel('Confirm new password', { exact: true }).fill('replacement-password-2026');
    const reset = page.getByRole('button', { name: 'Reset password' });

    await mockJson(page, '**/api/session/reset', 429, { detail: 'slow' });
    await reset.click();
    await expectAlert(page, 'Too many reset attempts. Wait before trying again or requesting a new link.');
    await page.unroute('**/api/session/reset');

    await mockJson(page, '**/api/session/reset', 502, { detail: 'down' });
    await reset.click();
    await expectAlert(page, 'Password reset is temporarily unavailable. Please try again shortly.');
    await page.unroute('**/api/session/reset');

    await page.route('**/api/session/reset', (route) => route.abort('failed'));
    await reset.click();
    await expectAlert(page, 'We could not reach Sluice. Check your connection and try again.');
  });

  test('shows and hides both password fields independently', async ({ page }) => {
    await page.goto('/reset-password?token=abc');
    await page.getByRole('button', { name: 'Show password' }).first().click();
    await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'text');
    await expect(page.getByLabel('Confirm new password', { exact: true })).toHaveAttribute('type', 'password');
  });
});
