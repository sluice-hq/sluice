# Sluice dashboard

The dashboard is part of the Sluice monorepo. Use the repository-root [README](../README.md) for prerequisites, Docker startup, backend configuration, authentication, API usage, and verification commands.

From this directory:

```powershell
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The Next.js backend-for-frontend proxies authenticated API requests to the Spring Boot backend using `API_BASE_URL`.

Unit tests need no running services:

```powershell
npm test
```

With the complete local application running, execute the browser golden path from this directory:

```powershell
npx playwright install chromium
npm run test:e2e
```

Authenticated state-changing proxy requests use the `X-Sluice-CSRF` double-submit token in addition to the HttpOnly session cookie.

## README screenshots

`npm run build`, then `npm run screenshots` rewrites `../docs/screenshots` from fixture data (no backend); set `SCREENSHOT_BROWSER_CHANNEL=msedge` to use an installed browser instead of bundled Chromium.
The fixtures are in `e2e/screenshots/fixtures.ts`, and `npm run test:e2e` does not run this spec.
