<p align="center">
  <img src="frontend/public/sluice-mark.svg" width="200" alt="Sluice logo">
</p>

<h1 align="center">Sluice</h1>

<p align="center">
  <strong>API-first media processing with an audit trail.</strong><br>
  Upload once, run a versioned pipeline, and keep a durable record of every step and decision.
</p>

<p align="center">
  <a href="https://github.com/sluice-hq/sluice/actions/workflows/ci.yml"><img src="https://github.com/sluice-hq/sluice/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/Java-17-orange.svg" alt="Java 17">
  <img src="https://img.shields.io/badge/Node.js-24_LTS-green.svg" alt="Node.js 24 LTS">
</p>

---

Your application uploads an image straight to object storage, asks Sluice to run a pipeline on it, and gets back the processed output plus a permanent record of what happened: which pipeline version ran, what each step found, and whether content was allowed, sent for review or blocked.

Pipelines are built from versioned processors (validate, resize, strip metadata, convert to WebP, content-safety checks) and are immutable once published, so every result can be traced back to exactly the code and settings that produced it. A Next.js dashboard manages projects, API keys, processors and pipelines and lets you inspect assets, runs and decisions.

> **Status:** the full product runs and is tested locally. The Azure deployment is defined in Terraform and validated offline, but **nothing has been deployed to Azure yet**. See [Deployment](#deployment).

## Screenshots

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.webp">
  <img src="docs/screenshots/overview-light.webp" alt="Sluice Overview page for the marketplace-prod project, showing totals, recent media and recent runs">
</picture>

<p><sub>Overview</sub></p>

<table>
  <tr>
    <td width="50%">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/decisions-dark.webp">
  <img src="docs/screenshots/decisions-light.webp" alt="Sluice Decisions page listing allowed, in review and blocked runs of the listing-photos policy">
</picture>
      <p><sub>Decisions</sub></p>
    </td>
    <td width="50%">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/media-dark.webp">
  <img src="docs/screenshots/media-light.webp" alt="Sluice Media page with filters and the uploaded listing photos">
</picture>
      <p><sub>Media</sub></p>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/policies-dark.webp">
  <img src="docs/screenshots/policies-light.webp" alt="Sluice Policies page with the listing-photos pipeline open, showing its flow from input types through four steps to a WebP output">
</picture>
      <p><sub>Policies</sub></p>
    </td>
    <td width="50%">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/processors-dark.webp">
  <img src="docs/screenshots/processors-light.webp" alt="Sluice Processors page with filters and processors grouped by category">
</picture>
      <p><sub>Processors</sub></p>
    </td>
  </tr>
</table>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/landing-dark.webp">
  <img src="docs/screenshots/landing-light.webp" alt="Sluice landing page">
</picture>

<p><sub>Landing page</sub></p>

The images are generated from fixture data with no backend running. See [frontend/README.md](frontend/README.md).

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Using the API](#using-the-api)
- [Processors](#processors)
- [Configuration](#configuration)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security](#security)
- [Repository layout](#repository-layout)
- [License](#license)

## Features

**Processing**
- Versioned processor releases with typed input/output contracts and configuration schemas.
- Pipeline drafts with revision checks, immutable published versions, and aliases such as `stable`.
- Asynchronous runs with a transactional outbox, automatic retries and stuck-run recovery.
- Per-step facts and output provenance stored durably in PostgreSQL.

**Integration**
- Direct-to-storage uploads with short-lived scoped URLs, verified on completion.
- Run status by polling, Server-Sent Events, or signed webhooks (retried for about five hours).
- Optional `externalSubjectId` / `externalReference` fields to link assets to records in your own system.
- Generated OpenAPI contract and a typed [reference client](examples/marketplace/README.md).

**Content governance**
- `ALLOW`, `REVIEW` or `BLOCK` decisions stored with their evidence.
- Deterministic local provider for testing; Azure AI Content Safety adapter for hosted use (not yet verified live).

**Dashboard**
- Projects, one-time API-key reveal, processor catalogue and per-project enablement.
- Guided and JSON pipeline authoring with starter flows, a test console and an API quick start.
- Searchable asset, run and governance views.

**Accounts and operations**
- Email verification and password recovery with single-use, expiring links.
- Prometheus and Grafana locally; Application Insights on Azure.

## Quick start

**You need:** Java 17, Node.js 24 LTS with npm, and Docker Desktop running.

```powershell
.\scripts\start-local.ps1
```

This starts PostgreSQL, RabbitMQ, Azurite, Prometheus, Grafana, the API and the dashboard, then prints their addresses:

| Service | Address |
|---|---|
| Dashboard | [http://localhost:3000/signup](http://localhost:3000/signup) |
| API | http://localhost:8080/api/v1 |
| OpenAPI contract | http://localhost:8080/api/v1/openapi.json (needs an API key) |
| Grafana | http://localhost:3001 |

Run the end-to-end demo once the stack is up:

```powershell
.\scripts\demo-local.ps1
```

It creates a demo account and API key, publishes a listing-image pipeline, uploads a synthetic 1400×900 PNG, and checks the WebP output, metadata removal, governance decision and a real signed webhook (received on host port 8787). The input is deliberately unoptimised, so its size savings are illustrative, not a benchmark.

Stop everything (data volumes are kept):

```powershell
.\scripts\stop-local.ps1
```

<details>
<summary><strong>Run the parts yourself for development</strong></summary>

Start the infrastructure from the repository root:

```powershell
docker compose up -d
```

Then run the API and dashboard in separate terminals:

```powershell
cd backend
.\gradlew.bat bootRun
```

```powershell
cd frontend
npm ci
npm run dev
```

To try the release images instead, build and start the separate API, worker and dashboard containers:

```powershell
docker compose --profile app up -d --build --wait frontend worker
```

In this setup the **API** handles HTTP, outbox dispatch, webhook delivery, migrations, the processor catalogue and retry/stuck-run recovery. The **worker** has no HTTP server and no migrations; it consumes the queue and runs pipelines. Keeping recovery on the API lets a worker scaled to zero be woken by a newly published retry. Stop it with `docker compose --profile app down`.

</details>

## How it works

```mermaid
flowchart LR
    App[Developer application] -->|API key| API[Spring Boot API]
    Browser[Dashboard browser] -->|HttpOnly session cookie| BFF[Next.js BFF]
    BFF -->|Server-side JWT and project context| API
    API -->|Run and outbox transaction| DB[(PostgreSQL)]
    DB --> Dispatcher[Outbox dispatcher]
    Dispatcher --> Queue[Broker: RabbitMQ locally / Service Bus on Azure]
    Queue --> Worker[Processing worker]
    API -->|Scoped URLs and verification| Blob[Azure Blob Storage / Azurite]
    App -->|Direct upload with scoped URL| Blob
    Worker --> Blob
    Worker --> DB
```

1. The API saves each run and its queue event in one PostgreSQL transaction, so an accepted run is never lost between the database and the queue.
2. The outbox dispatcher publishes pending work to the broker.
3. Workers download the input, run each pipeline step, store outputs and record results. A failed run is retried at most three times, including runs whose worker was lost; files that can't be decoded fail at once as `invalid_media`.
4. The API streams status changes to subscribers and sends a signed webhook when the run ends.

The dashboard's backend-for-frontend keeps the JWT on the server; the browser only holds an HttpOnly session cookie.

| Concern | Local | Azure target |
|---|---|---|
| API and worker | One process, or separate containers | Separate Azure Container Apps |
| Dashboard | Next.js | Azure Container App |
| Database | PostgreSQL 16 | Azure Database for PostgreSQL Flexible Server |
| Media storage | Azurite | Private Azure Blob Storage |
| Queue | RabbitMQ | Azure Service Bus |
| Content governance | Deterministic local provider | Azure AI Content Safety |
| Account email | In-memory capture | Azure Communication Services Email |
| Monitoring | Actuator, Prometheus, Grafana | Azure Monitor and Application Insights |

On Azure, Service Bus uses Managed Identity, peek-lock settlement, duplicate detection keyed by the outbox event, dead-lettering and queue-driven worker scaling. Swapping brokers does not change the run state machine.

## Using the API

Create a project and reveal an API key in the dashboard, then authenticate requests with:

```http
X-API-Key: sl_live_<one-time-secret>
```

The upload-and-run flow:

1. `POST /api/v1/uploads` with an `Idempotency-Key` and `filename`, `contentType`, `size` → returns an asset ID and a write-only upload URL.
2. `PUT` the file bytes to that URL.
3. `POST /api/v1/uploads/{assetId}/complete` with an `Idempotency-Key` to verify the upload.
4. `POST /api/v1/runs` with a pipeline slug, an alias or version, and `inputAssetId`.
5. Follow the run: poll `GET /api/v1/runs/{id}`, subscribe to `/api/v1/runs/{id}/events`, or wait for the webhook.

<details>
<summary><strong>PowerShell example</strong></summary>

```powershell
$api = "http://localhost:8080/api/v1"
$headers = @{ "X-API-Key" = $env:SLUICE_API_KEY }
$body = @{ filename = "photo.png"; contentType = "image/png"; size = (Get-Item .\photo.png).Length; externalSubjectId = "user_123"; externalReference = "avatar_2026_08" } | ConvertTo-Json
$upload = Invoke-RestMethod -Method Post -Uri "$api/uploads" -Headers ($headers + @{ "Idempotency-Key" = "upload-create-001" }) -ContentType "application/json" -Body $body

Invoke-WebRequest -Method Put -Uri $upload.uploadUrl -Headers @{ "x-ms-blob-type" = "BlockBlob"; "Content-Type" = "image/png" } -InFile .\photo.png
Invoke-RestMethod -Method Post -Uri "$api/uploads/$($upload.assetId)/complete" -Headers ($headers + @{ "Idempotency-Key" = "upload-complete-001" })

$runBody = @{ pipeline = "product-images"; alias = "stable"; inputAssetId = $upload.assetId } | ConvertTo-Json
$run = Invoke-RestMethod -Method Post -Uri "$api/runs" -Headers ($headers + @{ "Idempotency-Key" = "run-create-001" }) -ContentType "application/json" -Body $runBody
Invoke-RestMethod -Method Get -Uri "$api/runs/$($run.id)" -Headers $headers
Invoke-RestMethod -Method Get -Uri "$api/assets?externalSubjectId=user_123&externalReference=avatar_2026_08" -Headers $headers
```

</details>

<details>
<summary><strong>Searching assets and decisions, external references, processor enablement</strong></summary>

**External references.** `externalSubjectId` and `externalReference` are optional opaque IDs scoped to your project. They are returned on input and derived assets and can be used as exact filters on `GET /api/v1/assets`. They are not credentials: use stable internal IDs such as `user_123`, never usernames, emails, tokens or other personal or secret values.

**Asset search.** `GET /api/v1/assets` is paginated and accepts a case-insensitive `filename` search, exact `status`, a MIME family such as `mediaType=image`, an inclusive `createdFrom`, an exclusive `createdBefore`, and the external-reference filters. Results are ordered by `createdAt DESC, id DESC` by default. To change the order, repeat `sort` with a unique tie-breaker, for example `sort=filename,asc&sort=id,asc`.

**Governance search.** `GET /api/v1/runs?governanceOnly=true` returns only runs with a governance decision and accepts exact `decision`, pipeline `slug`, inclusive `from` and exclusive `to`. If a pipeline has several governance steps, `decision` is the result of the last one.

**Processor enablement.** A project manager must enable the exact processor releases a new pipeline will use: `GET /api/v1/projects/{projectId}/processor-releases`, then `PUT` or `DELETE` `.../{slug}/versions/{version}`. Disabling a release does not break pipeline versions that are already published.

</details>

The signed-in dashboard also serves the OpenAPI contract through its authenticated proxy.

## Processors

| Processor | What it does |
|---|---|
| `mime-validation` | Detects the real content type and checks it against exact or wildcard MIME rules. |
| `metadata` | Rejects unreadable images and records dimensions and file size. |
| `checksum` | Records a SHA-256 digest of any file. |
| `resize` | Resizes images within bounds, keeping the aspect ratio. |
| `strip-metadata` | Rewrites JPEG, PNG and WebP images without EXIF, GPS, camera, comment or colour-profile data. |
| `webp` | Produces deterministic WebP output with bounded quality settings. |
| `governance.content-safety` | Records an `ALLOW`, `REVIEW` or `BLOCK` decision from the configured provider. |

Each pipeline step pins an exact processor release.

> **About content governance:** the local provider is a deterministic test double so every decision path can be tested offline. It is **not** a real harmful-content classifier. The Azure adapter accepts static JPEG, PNG and WebP images up to 4,000,000 bytes, with each side between 50 and 2048 pixels, and treats incomplete results as a failure rather than an approval. Its opt-in live test has not yet been run against Azure.

## Configuration

[`.env.example`](.env.example) documents every setting with safe defaults. Local defaults in [`application.properties`](backend/src/main/resources/application.properties) match `docker-compose.yml`, so the local stack needs no configuration. Never commit populated secrets.

<details>
<summary><strong>Main settings</strong></summary>

| Variable | Purpose | Default or expectation |
|---|---|---|
| `API_BASE_URL` | API address used by the dashboard BFF | `http://localhost:8080/api/v1` |
| `SLUICE_PUBLIC_API_BASE_URL` | API address shown in the dashboard Quick Start | `http://localhost:8080/api/v1` |
| `SLUICE_DASHBOARD_URL` | Trusted dashboard origin for public auth protection | `http://localhost:3000` |
| `SLUICE_SECURE_COOKIES` | HTTPS-only dashboard cookies | `false` only for local HTTP; omit in production |
| `SLUICE_STORAGE_PUBLIC_BASE_URL`, `SLUICE_STORAGE_INTERNAL_BASE_URL` | Map Blob addresses when the browser and containers see different hosts | Set only by the Compose `app` profile |
| `SLUICE_RUNTIME_MODE` | `all`, `api` or `worker` | `all` from source; release images pick `api` or `worker` |
| `SLUICE_MESSAGING_PROVIDER` | `rabbit` or `servicebus` | `rabbit` locally; `servicebus` in production |
| `AZURE_SERVICE_BUS_FULLY_QUALIFIED_NAMESPACE`, `AZURE_SERVICE_BUS_QUEUE_NAME` | Hosted queue | Set by Terraform |
| `AZURE_SERVICE_BUS_MAX_AUTO_LOCK_RENEW_DURATION` | Longest message-lock renewal (ISO-8601) | `PT15M` |
| `AZURE_CLIENT_ID` | Managed Identity for the Azure SDK | Separate send-only API and receive-only worker identities |
| `SLUICE_DB_URL`, `SLUICE_DB_USERNAME`, `SLUICE_DB_PASSWORD` | PostgreSQL connection | Compose defaults |
| `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_CONTAINER_NAME` | Blob storage | Azurite; container `assets` |
| `SLUICE_JWT_SECRET` | Dashboard session signing secret | Replace outside local development |
| `SLUICE_CORS_ALLOWED_ORIGINS` | Allowed dashboard origin | `http://localhost:3000` |
| `SLUICE_GOVERNANCE_PROVIDER` | `local` or `azure` | `local` |
| `AZURE_CONTENT_SAFETY_ENDPOINT`, `AZURE_CONTENT_SAFETY_API_KEY` | Azure governance credentials | Needed by the worker only when the provider is `azure` |
| `SLUICE_MEDIA_*`, `SLUICE_IMAGE_*` | Upload and image-processing limits | See `.env.example` |
| `SLUICE_AUTH_REGISTRATION_MODE`, `SLUICE_AUTH_REGISTRATION_ALLOWED_EMAILS` | Who can sign up: `open` or an exact email `allowlist` | Open from source; production requires `allowlist` |
| `SLUICE_REQUIRE_VERIFIED_EMAIL` | Block dashboard features, and the API keys of a project whose owner is unverified, until the email is verified | `false` locally; `true` in production |
| `SLUICE_TRUSTED_PROXY_HOPS` | Number of proxies that append to `X-Forwarded-For`, used to find the real client address | `0` locally; `1` on Azure Container Apps |
| `SLUICE_PROXY_TOKEN` | Shared secret that lets the dashboard pass the browser's address to the API | Set by Compose locally and Key Vault on Azure; empty disables it |
| `SLUICE_RECOVERY_ZOMBIE_STALE_AFTER` | How long a run may stay running before recovery treats its worker as lost (ISO-8601) | `PT1H` |
| `SLUICE_WEBHOOK_ENCRYPTION_PROVIDER`, `AZURE_KEY_VAULT_URL` | Encryption for webhook signing secrets: `local` key ring or `azure` Key Vault | `local`; production uses `azure` |

Release images use the strict `production` Spring profile by default, so Azure must supply database, storage, JWT, CORS, email and governance settings. The worker image disables Flyway; migrations run only from the API. Compose selects a local profile so its development credentials can't be mistaken for hosted ones.

</details>

## Testing

| What | Command | Run from |
|---|---|---|
| Backend unit and integration tests (Testcontainers PostgreSQL) | `.\gradlew.bat test --console=plain` | `backend` |
| End-to-end processing with real PostgreSQL, RabbitMQ and Azurite | `.\gradlew.bat externalIntegrationTest --console=plain` | `backend` |
| Frontend lint and production build | `npm run lint`, then `npm run build` | `frontend` |
| Frontend unit tests (Vitest) | `npm test` | `frontend` |
| JavaScript size per page, after a build | `npm run budget` | `frontend` |
| Browser tests (needs the local stack running) | `npx playwright install chromium`, then `npm run test:e2e` | `frontend` |
| Reference client | `frontend/node_modules/.bin/tsc.cmd --project examples/marketplace/tsconfig.json`, then `node --test examples/marketplace/client.test.ts` | repository root |
| Whitespace check before committing | `git diff --check` | repository root |

The browser tests cover every page, with an accessibility scan of each, plus sign-in and sessions, CSRF rejection, project switching, API keys, processor enablement, guided and JSON pipeline authoring, upload/run/output, asset and governance search, and responsive navigation.

CI runs the backend (including the real-dependency integration test) and frontend checks in parallel, then builds and inspects the three release images and runs the browser and API smoke tests against the Compose `app` profile.

<details>
<summary><strong>Live Azure tests (opt-in, may cost money)</strong></summary>

Ordinary test runs never contact Azure. To check a configured Content Safety resource, set `SLUICE_RUN_LIVE_AZURE_TESTS=true` and run `.\gradlew.bat liveAzureTest --console=plain` from `backend`.

With a verified sender and `SLUICE_EMAIL_SMOKE_RECIPIENT` set, `.\gradlew.bat liveAzureEmailTest --console=plain` checks that Azure Communication Services accepts an email. Acceptance is not delivery: confirm the inbox and the real verification and recovery links separately.

</details>

## Deployment

Sluice ships three non-root release images: the API, the worker and the standalone dashboard. CI builds all three and checks their runtime users and bundled license files.

The [Azure Terraform configuration](infra/terraform/README.md) defines Container Registry, Container Apps, private PostgreSQL, Blob Storage, Service Bus, Key Vault with managed identities, monitoring and budget alerts, plus optional Content Safety and Communication Services Email. Manual GitHub Actions workflows publish images by digest through OIDC and run a reviewed Terraform plan/apply behind a protected environment.

- [Deployment runbook](infra/terraform/DEPLOYMENT.md): setup, provider checks, rollback and teardown.
- [Shipping checklist](SHIP_CHECKLIST.md): what is done in code and what still needs a live release.

**Not yet verified live:** no Azure resources have been created. Managed Identity, Key Vault, Service Bus scaling, real moderation, email delivery, telemetry and rollback all still need a live run. The workflows stay inactive until the account, identities, environment protections, secrets and remote state are configured. Budget alerts notify but do not stop spending.

<details>
<summary><strong>Telemetry details</strong></summary>

The API and worker images bundle a checksum-pinned Application Insights Java agent, attached only when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set; local images run without it. Hosted telemetry distinguishes the API and worker roles. The dashboard relies on container logs and has no browser or Node telemetry SDK. The Service Bus health signal reflects the last publish and stays unknown until the first one.

</details>

## Security

- **Tenant isolation.** All data is scoped to a project in the auth context and in every query.
- **Sessions.** The dashboard keeps its JWT server-side behind an HttpOnly, SameSite cookie. Signed-out visits to dashboard pages are redirected on the server. State-changing requests need a matching CSRF header and cookie, and public auth endpoints reject requests that don't come from the dashboard.
- **API keys.** 256 bits of randomness, shown once, stored only as SHA-256 hashes, project-scoped and revocable. When verified email is required, a project's keys stop working while its owner is unverified. Keys do not yet have scopes or expiry dates.
- **Sign-up and verification.** Production sign-up uses an exact email allowlist (empty means no new accounts) and blocks dashboard features until the email is verified, so an allowlisted address can't be claimed by someone without access to its inbox. Login runs a password check even for unknown emails, so timing doesn't reveal which accounts exist.
- **Account emails.** Verification and recovery links are single-use and expiring, looked up by hash, and queued in an encrypted PostgreSQL outbox with bounded retries. A password reset signs out earlier sessions.
- **Rate limits.** Auth endpoints limit each client and each account, with redacted audit records. The client address comes only from trusted proxy hops or the dashboard's token-authenticated header, never from a forgeable `X-Forwarded-For` entry. IPv6 clients share one limit per `/64`, and flooding the limiter cannot release a client that is already blocked.
- **Storage.** Blob containers are private; uploads and downloads use short-lived scoped URLs.
- **Uploads.** Image dimensions are checked from the header before decoding, so a small file that claims huge dimensions can't exhaust memory, and only a few image verifications run at once.
- **Webhooks.** Payloads are signed and signing secrets are envelope-encrypted, with the key held in Azure Key Vault in production.

**Known limits:**
- Webhook targets are checked against private addresses, but the HTTP client resolves the hostname again, which leaves a DNS-rebinding gap. Use trusted accounts until resolution is pinned or outbound traffic goes through an enforcing proxy.
- Public self-service sign-up stays off in production until shared abuse controls and capacity quotas exist.
- Not supported: custom processor code, processing remote URLs, arbitrary graphs, quotas, request-cost enforcement and third-party marketplace submissions.
- Processor time and memory values are budgets, not isolation: built-in processors share the worker process and image time checks are cooperative.

## Repository layout

```text
backend/               Spring Boot API and worker, Flyway migrations, Dockerfile, tests
frontend/              Next.js dashboard and BFF, Dockerfile, Playwright tests
demo/                  Pipeline and media fixture for the local demo
examples/marketplace/  Typed API client, sample fixture and webhook integration
monitoring/            Prometheus and Grafana provisioning
infra/terraform/       Azure infrastructure, examples and offline plan tests
scripts/               Start, stop and demo scripts for the local stack
docker-compose.yml     Local dependencies, monitoring and the optional app profile
.env.example           Reference for every setting
```

## License

Sluice is licensed under the [Apache License 2.0](LICENSE).

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists direct backend and frontend dependencies with their versions, licenses, sources and required attribution. The notice is embedded in the backend JAR, and the frontend build ships it alongside the original license files of every direct runtime dependency.
