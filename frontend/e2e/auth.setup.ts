import { expect, test as setup } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AUTH_DIR, AUTH_STATE, SEED_FILE, type Seed } from './support/seed';
import { backend, demoDir, expectOk, sampleImage, signUp, uniqueCredentials } from './support/session';

/**
 * Creates the one user, project, pipeline, asset and completed run that the other specs share, and stores the
 * user's cookies. Set E2E_REUSE_SEED=1 to keep an earlier user while iterating on a spec against the same
 * stack (it saves a sign-up, and the API only allows 5 per 15 minutes).
 */
setup('create the shared signed-in user and its data', async ({ request }) => {
  setup.setTimeout(300_000);
  if (process.env.E2E_REUSE_SEED === '1' && existsSync(AUTH_STATE) && existsSync(SEED_FILE)) {
    const reusable = await request.get('/api/session', { headers: { cookie: cookieHeader() } });
    if (reusable.ok()) return;
  }
  mkdirSync(AUTH_DIR, { recursive: true });

  const credentials = uniqueCredentials('shared');
  const session = await signUp(request, credentials);
  const projectId = session.selectedProjectId;

  for (const [slug, version] of [['mime-validation', '1.0.0'], ['governance.content-safety', '1.0.0'], ['resize', '2.0.0'], ['webp', '2.0.0']]) {
    await expectOk(
      await backend(request, 'PUT', `/projects/${projectId}/processor-releases/${encodeURIComponent(slug)}/versions/${version}`),
      `Enabling ${slug}@${version}`,
    );
  }

  const suffix = Date.now().toString();
  const definition = JSON.parse(readFileSync(resolve(demoDir, 'pipeline.json'), 'utf8'));
  definition.slug = `seeded-governed-${suffix}`;
  const pipelineName = `Seeded governed ${suffix}`;
  const created = await backend(request, 'POST', '/pipelines', { data: { name: pipelineName, description: 'Created by the e2e setup', definition } });
  await expectOk(created, 'Creating the pipeline');
  const detail = await created.json() as { pipeline: { slug: string }; draft: { revision: number } };
  const pipelineSlug = detail.pipeline.slug;
  await expectOk(await backend(request, 'POST', `/pipelines/${pipelineSlug}/publish`, { data: { revision: detail.draft.revision } }), 'Publishing the pipeline');

  const image = sampleImage();
  const assetFilename = `seeded-${suffix}.png`;
  const upload = await backend(request, 'POST', '/uploads', {
    headers: { 'Idempotency-Key': `seed-upload-${suffix}` },
    data: { filename: assetFilename, contentType: 'image/png', size: image.length },
  });
  await expectOk(upload, 'Requesting the upload URL');
  const { assetId, uploadUrl } = await upload.json() as { assetId: string; uploadUrl: string };
  const stored = await request.put(uploadUrl, { headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': 'image/png' }, data: image });
  expect(stored.status()).toBe(201);
  await expectOk(await backend(request, 'POST', `/uploads/${assetId}/complete`, { headers: { 'Idempotency-Key': `seed-complete-${suffix}` } }), 'Completing the upload');

  const started = await backend(request, 'POST', '/runs', {
    headers: { 'Idempotency-Key': `seed-run-${suffix}` },
    data: { pipeline: pipelineSlug, alias: 'stable', inputAssetId: assetId },
  });
  await expectOk(started, 'Starting the run');
  const runId = (await started.json() as { id: string }).id;
  await expect.poll(async () => (await (await backend(request, 'GET', `/runs/${runId}`)).json()).status, {
    timeout: 180_000, intervals: [1_000, 2_000, 3_000],
  }).toBe('COMPLETED');
  const run = await (await backend(request, 'GET', `/runs/${runId}`)).json() as { outputs: Array<{ id: string; filename: string }> };
  expect(run.outputs).toHaveLength(1);

  const seed: Seed = {
    email: credentials.email, password: credentials.password, projectId, projectName: credentials.projectName,
    apiBaseUrl: session.apiBaseUrl, pipelineSlug, pipelineName, assetId, assetFilename, runId,
    outputAssetId: run.outputs[0].id, outputFilename: run.outputs[0].filename,
  };
  writeFileSync(SEED_FILE, JSON.stringify(seed, null, 2));
  await request.storageState({ path: AUTH_STATE });
});

function cookieHeader(): string {
  const state = JSON.parse(readFileSync(AUTH_STATE, 'utf8')) as { cookies: Array<{ name: string; value: string }> };
  return state.cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
}
