<p align="center">
  <img src="frontend/public/sluice-mark.svg" width="160" alt="Sluice logo">
</p>

<h1 align="center">Sluice</h1>

<p align="center">
  Image processing and moderation for apps that accept user uploads.
</p>

<p align="center">
  <a href="https://github.com/sluice-hq/sluice/actions/workflows/ci.yml"><img src="https://github.com/sluice-hq/sluice/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/Java-17-orange.svg" alt="Java 17">
  <img src="https://img.shields.io/badge/Node.js-24_LTS-green.svg" alt="Node.js 24 LTS">
</p>

If your app lets people upload images, every upload needs the same work before you can show it: check that the file really is the type it claims to be, resize it, remove location and camera data, convert it to a web format, and decide whether it is safe to publish. Sluice does that work as a separate service.

Your app uploads the file straight to storage and asks Sluice to run a pipeline on it. Sluice returns the processed image and keeps a record of the run: which pipeline version ran, what each step found, and whether the image was allowed, sent for review or blocked. A dashboard lets you build pipelines, review decisions and look up any upload.

> [!NOTE]
> Sluice runs and is tested locally. The Azure setup is written in Terraform and checked offline, but it has not been deployed yet. See [Deployment](#deployment).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.webp">
  <img src="docs/screenshots/overview-light.webp" width="100%" alt="Sluice Overview page for the marketplace-prod project, showing totals, recent media and recent runs">
</picture>

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Screenshots](#screenshots)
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

**Pipelines**
- Build a pipeline from ready-made steps: file type check, resize, metadata removal, WebP conversion, checksum and content safety.
- Every step pins an exact processor version, and a published pipeline version never changes. Your app calls an alias such as `stable`, and you move the alias when you publish a new version.
- Edit a pipeline in a form or as JSON. The editor shows which file types reach each step and flags a step that cannot accept them.

**Runs**
- Workers process runs in the background. A failed run is retried up to three times, and a run whose worker stopped responding is picked up again. Files that cannot be decoded fail straight away.
- An accepted run is never lost between the database and the queue: the run and its queue message are saved in the same transaction.
- Follow a run by polling, through a live event stream (Server-Sent Events) or with a signed webhook. Webhook deliveries are retried for about five hours.

**Moderation**
- Each content safety step records `ALLOW`, `REVIEW` or `BLOCK` along with the category scores and the provider that decided.
- Azure AI Content Safety for hosted use. For development and tests there is a predictable local stand-in, which is not a real classifier.

**Integration**
- Files go from your app straight to storage through a short-lived upload URL, so large files never pass through the API.
- Tag uploads with your own IDs (`externalSubjectId`, `externalReference`) and search by them later.
- An OpenAPI contract and a small TypeScript [example client](examples/marketplace/README.md).

**Dashboard**
- Pages for the overview, decisions, media, runs, pipelines (under Policies), processors, code samples (under Developers), and API keys and project settings (under Settings).
- Light and dark themes, and a layout that works on phones.

## Quick start

### Run everything in Docker

You need Docker. On Windows and macOS that means Docker Desktop.

```sh
docker compose --profile app up -d --build --wait frontend worker
```

The first build takes a few minutes. When it finishes, open [localhost:3000/signup](http://localhost:3000/signup) and create an account. Locally, sign-up is open and emails are not sent.

| Service | Address |
|---|---|
| Dashboard | http://localhost:3000 |
| API | http://localhost:8080/api/v1 |
| OpenAPI contract | http://localhost:8080/api/v1/openapi.json (needs an API key) |

To see a whole run from start to finish, run the demo. It needs Node.js 24.

```sh
node examples/marketplace/demo.ts
```

The demo creates a throwaway account and project, publishes a pipeline (content safety, resize, WebP), and uploads a generated 1400×900 PNG. It then waits for the run, downloads the WebP and checks that the metadata is gone. Last, it receives the signed webhook on port 8787. The PNG is deliberately uncompressed, so the size saving it prints is not a benchmark.

Stop the stack with `docker compose --profile app down`. Your data stays in Docker volumes; add `-v` to delete it.

### Run from source on Windows

You need Java 17, Node.js 24 and Docker Desktop. One script starts PostgreSQL, RabbitMQ, Azurite, Prometheus and Grafana in Docker, and runs the API and dashboard from source:

```powershell
.\scripts\start-local.ps1
.\scripts\demo-local.ps1   # optional
.\scripts\stop-local.ps1
```

Grafana is at http://localhost:3001.

<details>
<summary><strong>Run each part yourself (any OS)</strong></summary>

Start the databases, queue, storage emulator and monitoring:

```sh
docker compose up -d
```

Then run the API and the dashboard in two terminals. On Windows, use `.\gradlew.bat` instead of `./gradlew`.

```sh
cd backend
./gradlew bootRun
```

```sh
cd frontend
npm ci
npm run dev
```

</details>

## Screenshots

The images are generated from fixture data with no backend running; see [frontend/README.md](frontend/README.md) to regenerate them.

**Decisions**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/decisions-dark.webp">
  <img src="docs/screenshots/decisions-light.webp" width="100%" alt="Sluice Decisions page listing allowed, in review and blocked runs of the listing-photos policy">
</picture>

**Media**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/media-dark.webp">
  <img src="docs/screenshots/media-light.webp" width="100%" alt="Sluice Media page with filters and the uploaded listing photos">
</picture>

**Policies**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/policies-dark.webp">
  <img src="docs/screenshots/policies-light.webp" width="100%" alt="Sluice Policies page with the listing-photos pipeline open, showing its flow from input types through four steps to a WebP output">
</picture>

**Processors**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/processors-dark.webp">
  <img src="docs/screenshots/processors-light.webp" width="100%" alt="Sluice Processors page with filters and processors grouped by category">
</picture>

**Landing page**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/landing-dark.webp">
  <img src="docs/screenshots/landing-light.webp" width="100%" alt="Sluice landing page">
</picture>

## How it works

```mermaid
flowchart TB
    App[Your application]
    Browser[Dashboard in the browser] -->|session cookie| Next[Next.js server]
    App -->|API key| API[Sluice API]
    Next -->|sign-in token| API
    App -->|upload with a short-lived URL| Blob[(Blob Storage)]
    API -->|run and queue message in one transaction| DB[(PostgreSQL)]
    API -->|outbox dispatcher| Queue[RabbitMQ or Service Bus]
    Queue --> Worker[Worker]
    Worker -->|read input, write outputs| Blob
    Worker -->|results| DB
```

1. The API saves a new run and its queue message in one PostgreSQL transaction (the outbox pattern).
2. A dispatcher in the API reads pending messages and publishes them to the queue.
3. A worker downloads the input, runs each step, stores the outputs and records what every step found.
4. The API streams status changes to anyone subscribed and sends a signed webhook when the run ends.

The dashboard never hands its sign-in token to the browser. The Next.js server keeps it, and the browser only holds an HttpOnly session cookie.

The release images split the backend in two. The **API** serves HTTP, runs database migrations, dispatches the outbox, delivers webhooks and recovers stuck runs. The **worker** has no HTTP server; it only takes runs from the queue and processes them. Because recovery lives in the API, a worker that has scaled to zero is woken by the retry it publishes. Running from source, one process does both.

| | Local | Azure |
|---|---|---|
| API and worker | One process, or separate containers | Separate Container Apps |
| Dashboard | Next.js | Container App |
| Database | PostgreSQL 16 | Azure Database for PostgreSQL Flexible Server |
| File storage | Azurite | Private Blob Storage |
| Queue | RabbitMQ | Service Bus |
| Content safety | Local stand-in | Azure AI Content Safety |
| Account email | Kept in memory | Azure Communication Services Email |
| Monitoring | Actuator, Prometheus, Grafana | Azure Monitor and Application Insights |

On Azure, Service Bus connects with a managed identity, drops duplicate messages, moves poison messages to a dead-letter queue, and scales the workers with queue length. The run logic is the same whichever queue is used.

## Using the API

Create a project in the dashboard, then create an API key on the Settings page. The key is shown once. Send it with every request:

```http
X-API-Key: sl_live_...
```

A run takes six calls:

| Step | Request | Notes |
|---|---|---|
| 1 | `POST /api/v1/uploads` | Send `filename`, `contentType` and `size`. Returns `assetId` and a write-only `uploadUrl`. |
| 2 | `PUT {uploadUrl}` | Upload the bytes straight to storage. |
| 3 | `POST /api/v1/uploads/{assetId}/complete` | Sluice checks the stored file. |
| 4 | `POST /api/v1/runs` | Send `pipeline` (a slug), `alias` or `version`, and `inputAssetId`. |
| 5 | `GET /api/v1/runs/{id}` | Repeat until `status` is `COMPLETED`, `REVIEW_REQUIRED` or `FAILED`. Or subscribe to `GET /api/v1/runs/{id}/events`, or use a webhook. |
| 6 | `GET /api/v1/runs/{id}/outputs`, then `GET /api/v1/assets/{id}/download` | Returns a short-lived `downloadUrl` for each output. |

Send an `Idempotency-Key` header on the `POST` requests (required on step 1) so a retried request does not create a second upload or run.

<details>
<summary><strong>Example with curl</strong></summary>

Needs `curl`, `jq` and `uuidgen`. Replace `listing-photos` with the slug of one of your published pipelines.

```sh
API=http://localhost:8080/api/v1
KEY=sl_live_...
FILE=photo.png

# 1. Ask for an upload URL
UPLOAD=$(curl -sS -X POST "$API/uploads" \
  -H "X-API-Key: $KEY" -H "Idempotency-Key: $(uuidgen)" -H "Content-Type: application/json" \
  -d "{\"filename\": \"$FILE\", \"contentType\": \"image/png\", \"size\": $(wc -c < "$FILE")}")
ASSET_ID=$(jq -r .assetId <<< "$UPLOAD")

# 2. Upload the file straight to storage
curl -sS -X PUT "$(jq -r .uploadUrl <<< "$UPLOAD")" \
  -H "x-ms-blob-type: BlockBlob" -H "Content-Type: image/png" --upload-file "$FILE"

# 3. Tell Sluice the upload is finished
curl -sS -X POST "$API/uploads/$ASSET_ID/complete" -H "X-API-Key: $KEY" -H "Idempotency-Key: $(uuidgen)"

# 4. Start a run
RUN_ID=$(curl -sS -X POST "$API/runs" \
  -H "X-API-Key: $KEY" -H "Idempotency-Key: $(uuidgen)" -H "Content-Type: application/json" \
  -d "{\"pipeline\": \"listing-photos\", \"alias\": \"stable\", \"inputAssetId\": \"$ASSET_ID\"}" | jq -r .id)

# 5. Check the status and the moderation decision
curl -sS "$API/runs/$RUN_ID" -H "X-API-Key: $KEY" | jq '{status, governance}'

# 6. Download the first output once the run is COMPLETED
OUTPUT_ID=$(curl -sS "$API/runs/$RUN_ID/outputs" -H "X-API-Key: $KEY" | jq -r '.[0].id')
curl -sS -o output.webp "$(curl -sS "$API/assets/$OUTPUT_ID/download" -H "X-API-Key: $KEY" | jq -r .downloadUrl)"
```

The Developers page in the dashboard has the same flow in curl, JavaScript and Python, filled in with your project's details.

</details>

<details>
<summary><strong>Webhooks</strong></summary>

Register an endpoint with `POST /api/v1/webhook-endpoints` and a `callbackUrl`. The response has an `id` and a `secret`; the secret is shown only once. To get a webhook for a run, add `"callback": {"webhookEndpointId": "<id>"}` when you create it.

Each delivery has three headers: `X-Sluice-Event-Id`, `X-Sluice-Timestamp` (Unix seconds) and `X-Sluice-Signature`. To check a delivery:

1. Base64-decode the secret to get the key.
2. Compute HMAC-SHA256 over the timestamp, a full stop, and the raw request body: `{timestamp}.{body}`.
3. Compare `v1=` plus the hex digest with `X-Sluice-Signature`, using a constant-time comparison.
4. Reject the delivery if the timestamp is more than five minutes from now.

Verify the raw body before parsing it as JSON. A delivery can arrive more than once, so use the event ID to skip repeats.

</details>

<details>
<summary><strong>Searching media and decisions, your own IDs, enabling processors</strong></summary>

**Your own IDs.** `externalSubjectId` and `externalReference` are optional IDs from your system, such as `user_123` or `listing_90412`. They are copied to every output and can be used as exact filters on `GET /api/v1/assets`. Use internal IDs, never names, email addresses or secrets.

**Searching media.** `GET /api/v1/assets` is paginated and accepts a case-insensitive `filename` search, an exact `status`, a file family such as `mediaType=image`, `createdFrom` (inclusive), `createdBefore` (exclusive) and your own IDs. Results are newest first. To sort differently, repeat `sort` and end with a unique field, for example `sort=filename,asc&sort=id,asc`.

**Searching decisions.** `GET /api/v1/runs?governanceOnly=true` returns only runs that have a moderation decision. It accepts `decision`, the pipeline `slug`, `from` (inclusive) and `to` (exclusive). If a pipeline has more than one content safety step, `decision` is the result of the last one.

**Enabling processors.** A new pipeline can only use processor versions that its project has enabled. List them with `GET /api/v1/projects/{projectId}/processor-releases`, then `PUT` or `DELETE` `.../{slug}/versions/{version}` to enable or disable one. The dashboard's Processors page does the same. Disabling a version does not break pipeline versions that are already published.

</details>

## Processors

| Processor | What it does |
|---|---|
| `mime-validation` | Reads the file's real type from its contents and checks it against a list such as `image/png` or `image/*`. |
| `metadata` | Rejects images that cannot be read, and records their dimensions and file size. |
| `checksum` | Records a SHA-256 hash of any file. |
| `resize` | Shrinks images to fit within a maximum width and height, keeping the aspect ratio. |
| `strip-metadata` | Rewrites JPEG, PNG and WebP images without EXIF, GPS, camera, comment or colour profile data. |
| `webp` | Converts images to WebP at a set quality. The same input always gives the same output. |
| `governance.content-safety` | Records an `ALLOW`, `REVIEW` or `BLOCK` decision from the configured provider. |

> [!IMPORTANT]
> The local content safety provider exists so that every decision path can be tested offline. It does not detect harmful content. The Azure provider accepts still JPEG, PNG and WebP images up to 4,000,000 bytes, with each side between 50 and 2048 pixels. If Azure returns an incomplete result, the step fails instead of allowing the image. Its opt-in live test has not been run against Azure yet.

## Configuration

Nothing needs configuring to run locally: the defaults in [`application.properties`](backend/src/main/resources/application.properties) match `docker-compose.yml`. [`.env.example`](.env.example) lists every setting with a safe default. Never commit real secrets.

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

Run each command from the folder in the last column. On Windows, use `.\gradlew.bat` instead of `./gradlew`.

| What | Command | Folder |
|---|---|---|
| Backend unit and integration tests (Testcontainers) | `./gradlew test` | `backend` |
| Processing end to end with real PostgreSQL, RabbitMQ and Azurite | `./gradlew externalIntegrationTest` | `backend` |
| Frontend lint and production build | `npm run lint`, then `npm run build` | `frontend` |
| Frontend unit tests (Vitest) | `npm test` | `frontend` |
| JavaScript size of each page, after a build | `npm run budget` | `frontend` |
| Browser tests, with the local stack running | `npx playwright install chromium`, then `npm run test:e2e` | `frontend` |
| Example client | `frontend/node_modules/.bin/tsc --project examples/marketplace/tsconfig.json`, then `node --test examples/marketplace/client.test.ts` | repository root |

The browser tests open every page and scan each one for accessibility problems. They also cover sign-in and sessions, CSRF protection, switching projects, API keys, enabling processors, building pipelines in the form and in JSON, uploading and running, searching media and decisions, and the navigation on small screens.

CI runs the backend tests (including the one against real services) and the frontend checks in parallel. It then builds the three release images, inspects them, and runs the browser and API smoke tests against them.

<details>
<summary><strong>Live Azure tests (opt-in, may cost money)</strong></summary>

Normal test runs never contact Azure. To check a configured Content Safety resource, set `SLUICE_RUN_LIVE_AZURE_TESTS=true` and run `./gradlew liveAzureTest` from `backend`.

With a verified sender and `SLUICE_EMAIL_SMOKE_RECIPIENT` set, `./gradlew liveAzureEmailTest` checks that Azure Communication Services accepts an email. Accepted is not the same as delivered, so check the inbox and try the verification and reset links yourself.

</details>

## Deployment

Sluice ships three release images: the API, the worker and the dashboard. None of them run as root. CI builds all three and checks their users and bundled license files.

The [Terraform configuration](infra/terraform/README.md) describes the Azure setup: Container Registry, Container Apps, private PostgreSQL, Blob Storage, Service Bus, Key Vault with managed identities, monitoring and budget alerts, plus optional Content Safety and email. Two manual GitHub Actions workflows publish the images by digest (signing in to Azure with OIDC) and apply a reviewed Terraform plan behind a protected environment.

- [Deployment runbook](infra/terraform/DEPLOYMENT.md): setup, provider checks, rollback and teardown.
- [Shipping checklist](SHIP_CHECKLIST.md): what is done in code and what still needs a live release.

**Not verified live yet.** No Azure resources have been created, so managed identities, Key Vault, Service Bus scaling, real moderation, email delivery, telemetry and rollback all still need a real run. The workflows do nothing until the Azure account, identities, environment protections, secrets and Terraform state are set up. Budget alerts send a notice; they do not stop spending.

<details>
<summary><strong>Telemetry</strong></summary>

The API and worker images include the Application Insights Java agent (its checksum is pinned). It is only attached when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set, so local containers run without it. Telemetry from the API and the worker is labelled separately. The dashboard only writes container logs. The Service Bus health check reports the result of the last publish, and stays unknown until the first one.

</details>

## Security

- **Projects are isolated.** Every request is tied to one project, and every database query is filtered by it.
- **Dashboard sessions.** The sign-in token stays on the Next.js server behind an HttpOnly, SameSite cookie. Signed-out visits to dashboard pages are redirected before any page is sent. Requests that change data need a matching CSRF header and cookie, and the sign-in and sign-up endpoints only accept requests from the dashboard.
- **API keys.** 256 random bits, shown once and stored only as a SHA-256 hash. Each key belongs to one project and can be revoked. When verified email is required, a project's keys stop working until its owner verifies. Keys cannot yet be limited to certain actions or set to expire.
- **Sign-up.** In production only addresses on an exact allowlist can sign up (an empty list means nobody can), and the dashboard stays locked until the email is verified. Sign-in takes the same time for unknown and known addresses, so it does not reveal which accounts exist.
- **Account emails.** Verification and password reset links work once and expire. They are stored as hashes and sent from an encrypted outbox with limited retries. Resetting a password signs out other sessions.
- **Rate limits.** Sign-in and related endpoints are limited per client and per account, and the audit records leave out personal data. The client's address is taken only from trusted proxies or from a header the dashboard sends with a shared secret, never from a forgeable `X-Forwarded-For`. IPv6 clients share one limit per `/64`.
- **Storage.** Blob containers are private. Every upload and download uses a short-lived URL that works for one file.
- **Uploads.** Image dimensions are read from the file header before decoding, so a small file that claims to be enormous cannot use up memory. Only a few images are checked at the same time.
- **Webhooks.** Every delivery is signed. Signing secrets are encrypted at rest, with the key in Azure Key Vault in production.

**Known gaps**
- Webhook URLs are checked against private network addresses, but the hostname is looked up again when the request is sent, which leaves room for DNS rebinding. Only let trusted accounts add webhooks until the address is pinned or outbound traffic goes through a filtering proxy.
- Public self-service sign-up stays off in production until there are shared abuse controls and usage quotas.
- Not supported yet: custom processor code, processing files from remote URLs, pipelines that branch, quotas, cost limits and a public processor marketplace.
- Processor time and memory limits are budgets, not isolation. Built-in processors share the worker process, and the time checks for images rely on the processor stopping itself.

## Repository layout

```text
backend/               Spring Boot API and worker, database migrations, Dockerfile, tests
frontend/              Next.js dashboard, Dockerfile, Playwright tests
demo/                  Pipeline and image used by the local demo
examples/marketplace/  TypeScript example client and webhook receiver
monitoring/            Prometheus and Grafana setup
infra/terraform/       Azure infrastructure, examples and offline plan tests
scripts/               PowerShell scripts that start, stop and demo the local stack
docker-compose.yml     Local services, monitoring and the optional app profile
.env.example           Every setting, with defaults
```

## License

Sluice is licensed under the [Apache License 2.0](LICENSE).

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists the direct backend and frontend dependencies with their versions, licenses and sources. The backend JAR includes this file, and the dashboard image ships it together with the original license files of every direct runtime dependency.
