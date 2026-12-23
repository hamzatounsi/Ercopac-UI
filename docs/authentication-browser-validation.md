# Authentication browser validation

Branch `fix/auth-browser-reliability` in both repositories (Ercopac-UI and Ercopac-Core). The server-side
session revocation design, migration and rollback are described in the backend repository:
`docs/authentication-session-revocation.md`.

## Reproduced failure path

Before this change, a successful reset left the prior JWT in `localStorage` and the old password in the login component. Opening a reset link while that JWT was present immediately navigated away from the reset form. Those values are origin scoped, which explains why a second browser or host could behave differently. The login component also labeled every response other than a few special cases as invalid credentials, including network and server errors. The backend reset writes the new BCrypt hash and revokes trusted devices; the next sign in must complete email 2FA.

Further causes found while completing the work:

- **JWTs survived a password reset on the server.** Clearing `localStorage` only helped the browser that performed the reset; every other browser kept a valid JWT until expiry (up to 12 hours). Fixed by the per-user `auth_version` session generation (backend).
- **Outstanding reset requests survived a reset.** A second pending request made the next login answer "waiting for admin approval" instead of signing in, which users read as "my new password is rejected". A successful password change now expires the user's other pending/approved requests.
- **Used or expired reset links answered HTTP 500** (unhandled `IllegalStateException`); they now answer 400 with "This password reset link is invalid or has expired".
- **Ticket WebSocket used a relative URL** (`new WebSocket('/ws/tickets')` in production, where `apiUrl` is `/api`). Older Safari/iOS, Firefox and Chromium versions throw on relative WebSocket URLs. The URL is now resolved against the page origin (`wss://` on HTTPS).
- **Ticket WebSocket accepted only `FRONTEND_BASE_URL` as Origin**, so live ticket updates failed on whichever of `projectumall.com` / `www.projectumall.com` was not configured. It now accepts the same origins as CORS.
- **Revoked sessions on the landing page**: the "session expired" message was set while the sign-in dialog was closed, so the user saw nothing. The dialog now opens with the message.
- **Back button bounce**: a signed-in user returning to `/` was redirected forward with a new history entry; Back then bounced. The redirect now replaces the entry.
- **Removed lazy chunks after a deployment** broke navigation in tabs left open. The app now reloads once (guarded by `sessionStorage`, at most once per minute, never when storage is unavailable) on a chunk-load error.
- **A missing hashed bundle was answered with `immutable, max-age=31536000`** (the header used `always`), so a browser could cache that 404 for a year. The header is now only sent on success.

## Canonical host rollout

Use `https://projectumall.com` as the proposed canonical public host. Before changing production, confirm both hosts serve the same deployment and API, and preserve the `www` host as an HTTPS redirect to the apex with the full path and query string. Set `FRONTEND_BASE_URL` to the canonical URL so reset emails point there. Keep both origins in CORS during transition for any direct API clients, then reduce the allowlist after observing traffic. The trusted-device cookie is host only and restricted to `/api/auth`; users changing hosts must complete 2FA once. Do not set a broad cookie Domain or relax SameSite. Test the redirect with a reset link and verify the query token does not appear in logs or referrers. This repository does not apply DNS, certificate, or edge redirect changes.

What was reviewed in code:

| Item | Finding |
| --- | --- |
| Frontend API base | `environment.prod.ts` uses the relative `/api`, so each host calls its own origin. No absolute production URL in shared frontend code (except the SEO `canonical` link in `index.html`, which already points to the apex). |
| WebSocket URL | Built from the page origin (`src/app/core/config/ws-url.ts`); the backend accepts `FRONTEND_BASE_URL` plus `app.cors.allowed-origins`. |
| Reset / admin e-mail links | Built only from `projectum.frontend-url` = `FRONTEND_BASE_URL` (trusted configuration). The request `Host` header is never used. |
| CORS | `app.cors.allowed-origins` (production default lists apex and `www`; staging sets only `FRONTEND_BASE_URL`). |
| Device cookie | `projectum_device`: HttpOnly, Secure (except dev), SameSite=Strict, Path=`/api/auth`, host-only (no Domain). |
| Forwarded headers | Nginx sets `X-Forwarded-For`/`-Proto`; the backend reads `X-Forwarded-For` only for rate limiting and audit, never for links. |

Transition for existing `www` users once the redirect is live (edge change, not part of this branch):

1. `www` localStorage (JWT, language, theme cache) is not visible on the apex. Users who used `www` sign in once on the apex; the saved profile restores language and theme from the server.
2. The trusted-device cookie is per host, so the first apex sign-in asks for the e-mail code once.
3. Existing `www` reset links keep working because the redirect keeps the path and query string (`/reset-password?token=...`); the token is single use either way. Keep `Referrer-Policy: no-referrer` on HTML so the token is not leaked.
4. After the redirect has been observed for a while, `https://www.projectumall.com` can be removed from `app.cors.allowed-origins` (it then also stops being accepted for the WebSocket).

## Cache and deployment checks

The Angular production build uses `outputHashing: all` and has no Angular service worker registration (all 27 JS/CSS outputs of the production build carry a 16-hex hash, e.g. `runtime.d4b1221c051f497e.js`). Policy, verified with `nginx:alpine` against both `nginx.conf` (production image) and `nginx.staging.conf` behind a stub backend:

| Request | Answer |
| --- | --- |
| `/`, `/reset-password?token=…` and every SPA route | `index.html`, `Cache-Control: no-cache`, `Referrer-Policy: no-referrer` |
| Existing hashed `*.js` / `*.css` | `Cache-Control: public, max-age=31536000, immutable` |
| Missing hashed `*.js` / `*.css` | plain `404` (no HTML fallback, no cache header) |
| `/assets/**` (translations, logos) | `Cache-Control: no-cache`; missing file is `404` |
| `/api/auth/**` | `Cache-Control: no-store` (Nginx overrides any upstream value) |
| other `/api/**` | backend value; Spring Security sends `no-cache, no-store, max-age=0, must-revalidate` (asserted in `PasswordResetSessionRevocationIntegrationTest`) |
| `/healthz` | `200 ok` |

Security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`) are repeated in every location that adds a header, because Nginx `add_header` in a location replaces the server-level ones. WebSocket proxying (`/ws/`, 3600 s), the 25 MB upload limit, timeouts, health check and the service-specific upstreams are preserved: production `projectum-backend:10000`, staging `backend:10000`.

Deploy the new assets before replacing `index.html`, retain the prior build's hashed chunks for an overlap period, and validate warm-cache navigation and a reload after deployment. A tab still on the old version that hits a removed chunk reloads itself once.

The production host may mount `/opt/projectum/deploy/production/nginx.conf` over the image's file, and the host reverse proxy `/etc/nginx/sites-enabled/projectumall.com` sits in front; neither is in these repositories. Diff the server file against `nginx.conf` before deploying (keep the server's tested values where they differ) and validate on the server:

```bash
# staging (frontend container)
docker compose -f /opt/projectum-staging/backend/deploy/staging/compose.staging.yml exec frontend nginx -t
# production frontend container (same compose project the deploy workflow uses)
cd /opt/projectum && docker compose exec projectum-frontend nginx -t
# host reverse proxy
sudo nginx -t
```

Local syntax check used for this branch (the upstream host names must resolve, hence `--add-host`):

```bash
docker run --rm --add-host backend:127.0.0.1 --add-host projectum-backend:127.0.0.1 \
  -v "$PWD/nginx.staging.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine nginx -t
```

## Automated tests

Mocked frontend tests (Playwright answers every `/api` call; they exercise the real Angular client in the Chromium, Firefox and WebKit engines): `e2e/auth.spec.ts` (Codex) and `e2e/auth-sessions.spec.ts` (revoked session, error classification, double submit, autofill without input events, autocomplete hints, Back/Refresh after a reset, Back-button bounce, warm context with a stale JWT and device cookie). Run with `npm run test:e2e`.

Real backend integration tests (Spring Boot on a random port, isolated in-memory H2, e-mail sender mocked): `PasswordResetSessionRevocationIntegrationTest` in Ercopac-Core covers JWT, trusted-device, pending 2FA, reset-link and WebSocket revocation, other users unaffected, legacy JWTs, expired and reused reset tokens, tenant isolation of approvals, concurrent revocations and `no-store` headers. There is no automated browser test against a real backend; the staging checklist below covers that.

## Staging checklist

Preparation (on the VPS; never `git reset --hard` over local changes):

1. Back up the staging database: `docker compose -f /opt/projectum-staging/backend/deploy/staging/compose.staging.yml exec -T db pg_dump -U projectum_staging -d projectum_staging > ~/backups/staging_$(date +%Y%m%d_%H%M%S).sql`, and check the file is not empty.
2. Record the current image tags for rollback: `docker image ls | grep projectum-staging` and tag them, e.g. `docker tag projectum-staging-backend:local projectum-staging-backend:pre-auth-fix` (same for the frontend).
3. In `/opt/projectum-staging/backend` and `/opt/projectum-staging/frontend`: `git status` and `git stash list`. Commit or `git stash` the server-local changes (AuthService.java, ProjectAccessService.java, Compose settings, Nginx optimizations), fetch `fix/auth-browser-reliability`, merge, and resolve conflicts by hand. **AuthService.java will conflict**: this branch changes `login`, `verifyTwoFactor` and `tokenResponse`; keep the server-local staging 2FA bypass only if it still issues tokens through `tokenResponse(user, authVersion)` and is gated as described in the backend runbook.
4. Keep `/opt/projectum-staging/.env`, `compose.mail.override.yml`, `secrets/staging-smtp-password` and `compose.auth-testing.override.yml` untouched. Compare `nginx.staging.conf` with the server copy before replacing it.
5. Database change is additive and applied by Hibernate at startup (`users.auth_version`, `login_challenges.auth_version`). Optionally apply `src/main/resources/migration/V34__add_session_auth_version.sql` first with `psql`.
6. Build and start, then check health: `docker compose ... ps` shows `healthy` for db, backend and frontend; `curl -fsS https://staging.projectumall.com/healthz`; backend `/actuator/health` is `UP`; `\d users` shows `auth_version bigint not null default 0`.
7. Nginx: `nginx -t` in the frontend container, then check headers: `curl -sI https://staging.projectumall.com/` (`no-cache`), a hashed `main.*.js` (`immutable`), `curl -sI https://staging.projectumall.com/main.0000000000000000.js` (`404`), `curl -si -X POST https://staging.projectumall.com/api/auth/login -H 'Content-Type: application/json' -d '{}'` (`no-store`).

Functional checks (fixture accounts and an isolated mail sink only; never real customers):

8. Sign in as the same fixture user in Chrome and in Firefox (two independent sessions). Request a reset, approve it as the fixture org admin, open the link in Chrome while still signed in there.
9. Set a password with leading and trailing spaces. Expected: Chrome lands on the sign-in form with no token stored; **Firefox's next API call returns 401 and it shows "Your session expired"**; any open ticket chat in Firefox disconnects and does not reconnect in a loop.
10. Old password fails ("Invalid username or password."); the exact new value works immediately; the e-mail code is required even in the browser that was trusted before.
11. Reuse the reset link: "This password reset link is invalid or has expired" (HTTP 400, not 500). Let a second approved link expire and try it: same message, password unchanged.
12. A second fixture user signed in during the reset stays signed in.
13. 2FA enabled: with the bypass override **not** loaded, confirm the code e-mail reaches the sink. With `compose.auth-testing.override.yml` loaded (`PROJECTUM_DEPLOYMENT_ENV=staging`, `PROJECTUM_SKIP_EMAIL_2FA=true`), confirm the bypass still works and that the issued JWT also dies after a reset.
14. Repeat 8 to 11 in Edge, Safari (macOS or iOS) and mobile Chrome; include autofill from the password manager, Back/Forward and Refresh on the reset page, and a tab left open across a frontend redeploy (it reloads once, no loop).
15. Verify the reset e-mail URL points to `https://staging.projectumall.com`.
16. Rollback (see backend runbook): restore the previous image tags; the new columns can stay. JWTs issued by the new version carry an extra claim that the old version ignores.

No production credentials, tokens, or password values should be recorded in test artifacts.
