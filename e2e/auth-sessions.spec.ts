import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

/*
 * MOCKED FRONTEND TESTS: every /api call is answered by the browser test (page.route), so these
 * check the Angular client's behaviour in real Chromium, Firefox and WebKit engines. The real
 * server-side revocation is covered by the backend integration test
 * PasswordResetSessionRevocationIntegrationTest (Spring Boot + H2), and on staging by the
 * checklist in docs/authentication-browser-validation.md.
 */

const email = 'browser-fixture@example.test';
const password = 'Fixture password 123';

function fixtureJwt(role = 'EMPLOYEE', authVersion = 0): string {
  const payload = { sub: email, userId: 7, roles: [role], authVersion, exp: Math.floor(Date.now() / 1000) + 3600 };
  return `fixture.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.fixture`;
}

async function reply(route: Route, status: number, body: object) {
  await route.fulfill({ status, json: body, headers: {
    'Access-Control-Allow-Origin': 'http://localhost:4200',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'content-type,authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS'
  } });
}

async function openLogin(page: Page) {
  await page.goto('/');
  await page.locator('.landing-login').click();
  await expect(page.locator('#username')).toBeVisible();
}

/**
 * Stores a token in a browser that already shows the landing page. page.goto resolves on the load
 * event, before Angular has started (it first loads the translations): a token written then is read
 * by the starting page itself, which acts on it (redirect, API calls) before the test continues.
 */
async function storeTokenAfterStart(page: Page, token: string) {
  await page.goto('/');
  await expect(page.locator('.landing-login')).toBeVisible();
  await page.evaluate(value => localStorage.setItem('token', value), token);
}

const message = (page: Page) => page.locator('.login-card .message');
const submitLogin = (page: Page) => page.locator('form:has(#password) button[type=submit]');

test('a session revoked on the server (password reset in another browser) returns to sign-in once', async ({ page }) => {
  let apiCalls = 0;
  await page.route('**/api/**', route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    apiCalls++;
    return reply(route, 401, { status: 401, error: 'Unauthorized', message: 'Authentication is no longer valid' });
  });
  await storeTokenAfterStart(page, fixtureJwt());

  await page.goto('/workspace');

  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  await expect(message(page)).toContainText('Your session expired');
  await expect(page.locator('#username')).toBeVisible();
  // No redirect or request loop: the count settles
  const settled = apiCalls;
  await page.waitForTimeout(1500);
  expect(apiCalls).toBe(settled);
  expect(new URL(page.url()).pathname).toBe('/');
});

test('an immediate 401 while the first page is still loading its code: one redirect to sign-in, Back is never blank', async ({ page }) => {
  // A returning user: the stored token exists before the application starts
  await page.addInitScript(token => {
    if (!sessionStorage.getItem('fixture-token-stored')) {
      sessionStorage.setItem('fixture-token-stored', 'yes');
      localStorage.setItem('token', token);
    }
  }, fixtureJwt('H24'));
  // The lazy route's code is held until the application has handled the 401 (it clears the token
  // first): the first navigation is provably still running when the answer arrives. No timer.
  let heldChunks = 0;
  await page.route(/\/(?!(?:main|runtime|polyfills|vendor|styles|scripts)\.)[\w.-]+\.js$/, async route => {
    heldChunks++;
    await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBeNull();
    await route.continue();
  });
  let apiCalls = 0;
  await page.route('**/api/**', route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    apiCalls++;
    return reply(route, 401, { status: 401, error: 'Unauthorized', message: 'Authentication is no longer valid' });
  });

  await page.goto('/tickets/new');

  await expect(message(page)).toContainText('Your session expired');
  await expect(page.locator('#username')).toBeVisible();
  expect(heldChunks).toBeGreaterThan(0);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/');
  expect(url.searchParams.get('sessionExpired')).toBe('true');
  expect(url.searchParams.get('returnUrl')).toBe('/tickets/new'); // the page being opened, not "/"
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  // No redirect or request loop: the count settles
  const settled = apiCalls;
  await page.waitForTimeout(1500);
  expect(apiCalls).toBe(settled);

  // Back returns to the protected address: without a session it shows the landing page, not a blank one
  // (the previous page stays on screen while the router runs the guard, so wait for its redirect)
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
  expect(new URL(page.url()).searchParams.get('returnUrl')).toBe('/tickets/new');
  await expect(page.locator('.landing-login')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
});

test('server errors, rate limits and lockouts are never reported as a wrong password', async ({ page }) => {
  const answers: Array<[number, object, string]> = [
    [500, { status: 500, message: 'Internal error' }, 'Internal error'],
    [429, { status: 429, message: 'Too many failed login attempts. Please try again later.' }, 'Too many failed login attempts'],
    [403, { status: 403, message: 'Access denied for this account.' }, 'Access denied for this account.'],
    [503, { status: 503, message: 'The verification code could not be sent.' }, 'could not be sent']
  ];
  let next = 0;
  await page.route('**/api/auth/login', route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    const [status, body] = answers[next++];
    return reply(route, status, body);
  });
  await openLogin(page);
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(password);
  for (const [, , expected] of answers) {
    await submitLogin(page).click();
    await expect(message(page)).toBeVisible();
    await expect(message(page)).not.toContainText('Invalid username or password.');
    if (expected !== 'could not be sent') {
      await expect(message(page)).toContainText(expected);
    }
  }
});

test('a double click sends a single sign-in request', async ({ page }) => {
  let logins = 0;
  await page.route('**/api/auth/login', async route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    logins++;
    await new Promise(resolve => setTimeout(resolve, 800));
    return reply(route, 401, { status: 401, message: 'Invalid username or password.' });
  });
  await openLogin(page);
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(password);
  await submitLogin(page).dblclick();
  await expect(message(page)).toContainText('Invalid username or password.');
  expect(logins).toBe(1);
});

test('values written by a password manager without input events are submitted unchanged', async ({ page }) => {
  let sent: { username?: string; password?: string } = {};
  await page.route('**/api/auth/login', route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    sent = route.request().postDataJSON();
    return reply(route, 401, { status: 401, message: 'Invalid username or password.' });
  });
  await openLogin(page);
  // Autofill sets .value directly; Angular's ngModel never sees an input event
  await page.evaluate(() => {
    (document.querySelector('#username') as HTMLInputElement).value = 'browser-fixture@example.test';
    (document.querySelector('#password') as HTMLInputElement).value = '  spaced password  ';
  });
  await submitLogin(page).click();
  await expect(message(page)).toContainText('Invalid username or password.');
  expect(sent).toEqual({ username: 'browser-fixture@example.test', password: '  spaced password  ' });
});

test('autocomplete hints let password managers tell sign-in, new password and code apart', async ({ page }) => {
  await openLogin(page);
  await expect(page.locator('#username')).toHaveAttribute('autocomplete', 'username');
  await expect(page.locator('#password')).toHaveAttribute('autocomplete', 'current-password');
  await page.goto('/reset-password?token=fixture-token');
  await expect(page.locator('#newPassword')).toHaveAttribute('autocomplete', 'new-password');
  await expect(page.locator('#confirmPassword')).toHaveAttribute('autocomplete', 'new-password');
});

test('after a reset, Back and Refresh do not reopen the used link and the code step still applies', async ({ page }) => {
  await page.route('**/api/**', route => reply(route, 200, {}));
  await page.route('**/api/auth/password-reset/reset', route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    return reply(route, 200, { message: 'Password updated successfully.' });
  });
  await page.route('**/api/auth/login', route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    // A reset never skips the e-mail code: the server answers with a challenge, no token
    return reply(route, 200, { token: null, twoFactorRequired: true, challengeId: 'c-1', maskedEmail: 'b***@example.test',
      codeExpiresInSeconds: 600, resendAvailableInSeconds: 60 });
  });
  await page.goto('/');
  await page.goto('/reset-password?token=fixture-token');
  await page.locator('#newPassword').fill(password);
  await page.locator('#confirmPassword').fill(password);
  await page.locator('form:has(#newPassword) button[type=submit]').click();
  await expect(page.locator('#password')).toBeVisible();
  await expect(page).not.toHaveURL(/token=/);

  await page.reload();
  await expect(page.locator('#newPassword')).toHaveCount(0);
  await page.goBack().catch(() => undefined);
  await expect(page).not.toHaveURL(/token=fixture-token/);

  await openLogin(page);
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(password);
  await submitLogin(page).click();
  await expect(page.locator('[data-testid=two-factor-form]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
});

test('signed-in Back button does not bounce between the login page and the workspace', async ({ page }) => {
  await page.route('**/api/**', route => reply(route, 200, {}));
  await storeTokenAfterStart(page, fixtureJwt());
  await page.goto('/forbidden');
  await page.goto('/');
  // The signed-in visit to "/" is replaced by the home route instead of stacking a history entry
  await expect.poll(() => new URL(page.url()).pathname).not.toBe('/');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/forbidden');
});

test.describe('warm browser context', () => {
  test('a stale token and device cookie from an earlier visit do not block a reset link', async ({ browser }) => {
    // First visit: leaves a JWT and a host-scoped cookie behind, like a real earlier session
    const first = await browser.newContext({ baseURL: 'http://localhost:4200' });
    const before = await first.newPage();
    await before.route('**/api/**', route => reply(route, 200, {}));
    await storeTokenAfterStart(before, fixtureJwt('EMPLOYEE', 0));
    await first.addCookies([{ name: 'projectum_device', value: 'old-device', domain: 'localhost', path: '/api/auth', httpOnly: true, sameSite: 'Strict' }]);
    const state = await first.storageState();
    await first.close();

    // Second visit reuses that state (warm context)
    const warm = await browser.newContext({ baseURL: 'http://localhost:4200', storageState: state });
    const page = await warm.newPage();
    let resetCalls = 0;
    let resetAuthorization: string | undefined;
    await page.route('**/api/**', route => reply(route, 200, {}));
    await page.route('**/api/auth/password-reset/reset', route => {
      if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
      resetCalls++;
      resetAuthorization = route.request().headers()['authorization'];
      return reply(route, 200, { message: 'Password updated successfully.' });
    });
    await page.goto('/reset-password?token=fixture-token');
    expect(new URL(page.url()).pathname).toBe('/reset-password');
    await page.locator('#newPassword').fill(password);
    await page.locator('#confirmPassword').fill(password);
    await page.locator('form:has(#newPassword) button[type=submit]').click();
    await expect(page.locator('#password')).toBeVisible();
    expect(resetCalls).toBe(1);
    expect(resetAuthorization).toBeUndefined();
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
    await warm.close();
  });
});
