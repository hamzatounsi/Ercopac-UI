import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

const email = 'browser-fixture@example.test';
const oldPassword = 'Old fixture password 123';
const newPassword = ' New fixture password 456 ';
const resetToken = 'fixture-reset-token';

function fixtureJwt(role = 'EMPLOYEE'): string {
  const payload = { sub: email, userId: 7, roles: [role], exp: Math.floor(Date.now() / 1000) + 3600 };
  return `fixture.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.fixture`;
}

/**
 * Stores a token in a browser that already shows the landing page. page.goto resolves on the load
 * event, before Angular has started: a token written then is read by the starting page itself.
 */
async function storeTokenAfterStart(page: Page, token: string) {
  await page.goto('/');
  await expect(page.locator('.landing-login')).toBeVisible();
  await page.evaluate(value => localStorage.setItem('token', value), token);
}

async function reply(route: Route, status: number, body: object) {
  await route.fulfill({ status, json: body, headers: {
    'Access-Control-Allow-Origin': 'http://localhost:4200',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'content-type,authorization',
    'Access-Control-Allow-Methods': 'POST,OPTIONS'
  } });
}

test('reset clears existing browser state and the new password reaches login', async ({ page }) => {
  let currentPassword = oldPassword;
  let loginRequests = 0;
  await page.route('**/api/**', route => reply(route, 200, {}));
  await page.route('**/api/auth/password-reset/reset', async route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    const body = route.request().postDataJSON();
    expect(body.token).toBe(resetToken);
    currentPassword = body.newPassword;
    await reply(route, 200, { message: 'Password updated successfully.' });
  });
  await page.route('**/api/auth/login', async route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    loginRequests++;
    const body = route.request().postDataJSON();
    await reply(route, body.username === email && body.password === currentPassword ? 200 : 401,
      body.password === currentPassword
        ? { token: null, twoFactorRequired: true, challengeId: 'fixture-challenge', maskedEmail: 'b***@example.test', codeExpiresInSeconds: 600, resendAvailableInSeconds: 60 }
        : { code: 'UNAUTHORIZED' }
    );
  });
  await page.route('**/api/auth/2fa/verify', async route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 200, {});
    expect(route.request().postDataJSON()).toEqual({ challengeId: 'fixture-challenge', code: '123456' });
    await reply(route, 200, { token: fixtureJwt(), roles: ['EMPLOYEE'] });
  });

  await storeTokenAfterStart(page, fixtureJwt());
  await page.goto(`/reset-password?token=${resetToken}`);
  expect(await page.evaluate(() => location.pathname)).toBe('/reset-password');
  await expect(page.locator('#newPassword')).toBeVisible();
  await page.locator('#newPassword').fill(newPassword);
  await page.locator('#confirmPassword').fill(newPassword);
  await page.locator('form:has(#newPassword) button[type=submit]').click();
  await expect(page.locator('#password')).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  await expect(page).not.toHaveURL(/token=/);

  await page.locator('#username').fill(email);
  await page.locator('#password').fill(oldPassword);
  await page.locator('form:has(#password) button[type=submit]').click();
  await expect(page.locator('.login-card .message')).toContainText('Invalid username or password.');
  await page.locator('#password').fill(newPassword);
  await page.locator('form:has(#password) button[type=submit]').click();
  await expect(page.locator('[data-testid=two-factor-form]')).toBeVisible();
  expect(loginRequests).toBe(2);
  await page.locator('#twoFactorCode').fill('123456');
  await page.locator('form.two-factor-form button[type=submit]').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).not.toBeNull();
  await page.reload();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).not.toBeNull();
});

test('network failure is not called an incorrect password', async ({ page }) => {
  await page.route('**/api/auth/login', route => route.abort());
  await page.goto('/');
  await page.locator('.landing-login').click();
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(oldPassword);
  await page.locator('form:has(#password) button[type=submit]').click();
  await expect(page.locator('.login-card .message')).toContainText('The server cannot be reached.');
  await expect(page.locator('.login-card .message')).not.toContainText('Invalid username or password.');
});

test('logout clears the token in the current browser context', async ({ page }) => {
  await page.route('**/api/**', route => reply(route, 200, {}));
  await storeTokenAfterStart(page, fixtureJwt());
  await page.goto('/forbidden');
  await page.locator('app-forbidden button.secondary').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBeNull();
});

test('login and reset forms stay usable at a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/reset-password?token=${resetToken}`);
  await expect(page.locator('#newPassword')).toBeVisible();
  await page.locator('#newPassword').fill(newPassword);
  await page.locator('#confirmPassword').fill(newPassword);
  await expect(page.locator('form:has(#newPassword) button[type=submit]')).toBeEnabled();
  await page.goto('/');
  await page.locator('.landing-login').click();
  await expect(page.locator('#username')).toBeVisible();
  await expect(page.locator('#password')).toBeVisible();
});
