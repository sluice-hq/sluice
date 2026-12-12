import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test as base } from '@playwright/test';

/** Where the setup project stores the shared user's cookies and the ids it created. */
export const AUTH_DIR = resolve(process.cwd(), 'e2e', '.auth');
export const AUTH_STATE = resolve(AUTH_DIR, 'user.json');
export const SEED_FILE = resolve(AUTH_DIR, 'seed.json');

export interface Seed {
  email: string;
  password: string;
  projectId: string;
  projectName: string;
  apiBaseUrl: string;
  pipelineSlug: string;
  pipelineName: string;
  /** Uploaded source image (completed, not produced by a run). */
  assetId: string;
  assetFilename: string;
  /** Completed run of the governed pipeline, with one WebP output. */
  runId: string;
  outputAssetId: string;
  outputFilename: string;
}

export function readSeed(): Seed {
  try {
    return JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed;
  } catch {
    throw new Error(`Missing ${SEED_FILE}. Run through "npm run test:e2e" so the setup project creates the shared user first.`);
  }
}

/** `test` with a `seed` fixture describing the shared user and its data. */
export const test = base.extend<{ seed: Seed }>({
  // Playwright requires a destructuring pattern as the first argument; the callback is named "provide" so
  // the React hooks lint rule does not mistake it for React's use().
  seed: async ({}, provide) => { await provide(readSeed()); },
});

export { expect } from '@playwright/test';
