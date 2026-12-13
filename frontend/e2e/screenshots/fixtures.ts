import { createHash } from 'node:crypto';
import type { PipelineDetail, PipelineSummary, PipelineVersion, PipelineDefinition } from '@/api/pipelines';
import type { ApiKeySummary } from '@/api/identity';
import type { ProcessorContract, ProjectProcessorRelease } from '@/api/processors';
import type { Asset, DashboardOverview, Job, Page, PublishedPipeline, RunDetails } from '@/api/types';

/**
 * Fixture world for the README screenshots: one small marketplace ("marketplace-prod") that moderates seller
 * listing photos with a published policy, "listing-photos". Every value is fixed, so the screenshots only change
 * when the pages do.
 *
 * Shapes are typed against what the pages fetch (`src/api/*`), so a drifting API type fails `tsc`, not a picture.
 *
 * What the real app would show differently:
 *  - Totals (1,284 assets, 1,237 decisions) are larger than the rows served. Only the newest page of each list
 *    exists here; pages after the first are not part of any screenshot.
 *  - Ids are derived from names with SHA-1, so they look random but never change.
 *  - The category scores follow Azure Content Safety's four severity steps (0, 2, 4, 6) and the reason codes follow
 *    the adapter's `<category>_severity_<n>` format for every category above zero.
 */

/** Newest fixture instant. Every timestamp is this minus a fixed offset. */
const NOW = Date.parse('2026-12-11T15:42:10Z');
const minutes = (value: number) => value * 60_000;
const hours = (value: number) => value * 3_600_000;
const iso = (offsetMs: number) => new Date(NOW - offsetMs).toISOString();

/** Stable UUID-shaped id for a name. */
export function fixtureId(name: string): string {
  const hex = createHash('sha1').update(`sluice-readme:${name}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const PROJECT_ID = fixtureId('project:marketplace-prod');
export const PROJECT_NAME = 'marketplace-prod';
export const PIPELINE_SLUG = 'listing-photos';
export const PROVIDER = 'azure-content-safety';
const MODEL_VERSION = 'api-2024-09-01';

export const session = {
  user: { id: fixtureId('user:maya'), email: 'maya.ortiz@marketplace.example', createdAt: '2026-09-02T09:14:00Z' },
  projects: [
    { id: PROJECT_ID, name: PROJECT_NAME, role: 'OWNER' },
    { id: fixtureId('project:marketplace-staging'), name: 'marketplace-staging', role: 'OWNER' },
  ],
  selectedProjectId: PROJECT_ID,
  emailVerified: true,
  emailVerificationRequired: false,
};

// ---------------------------------------------------------------------------------------------------------------
// Media and runs

type Decision = 'ALLOW' | 'REVIEW' | 'BLOCK';
type Severity = 0 | 2 | 4 | 6;
interface Scores { Hate: Severity; SelfHarm: Severity; Sexual: Severity; Violence: Severity }

interface Listing {
  filename: string;
  contentType: string;
  bytes: number;
  /** Minutes before NOW that the seller finished the upload. */
  ageMinutes: number;
  seller: string | null;
  listing: string | null;
  scores: Partial<Scores>;
  /** Set for a run that failed before moderation (no governance record). */
  technicalFailure?: { code: string; message: string };
}

const JPEG = 'image/jpeg';
const PNG = 'image/png';
const WEBP = 'image/webp';

// Newest first. Thresholds are the policy's: review at severity 4, block at 6.
const LISTINGS: Listing[] = [
  { filename: 'oak-dresser-front.jpg', contentType: JPEG, bytes: 2_526_208, ageMinutes: 3, seller: 'seller_4821', listing: 'listing_90412', scores: {} },
  { filename: 'oak-dresser-drawer-detail.jpg', contentType: JPEG, bytes: 1_948_672, ageMinutes: 4, seller: 'seller_4821', listing: 'listing_90412', scores: {} },
  { filename: 'swimwear-listing-07.jpg', contentType: JPEG, bytes: 1_174_528, ageMinutes: 11, seller: 'seller_2207', listing: 'listing_90409', scores: { Sexual: 4 } },
  { filename: 'vintage-camera-olympus-om1.jpg', contentType: JPEG, bytes: 3_219_456, ageMinutes: 19, seller: 'seller_1093', listing: 'listing_90406', scores: {} },
  { filename: 'ceramic-vase-blue-glaze.png', contentType: PNG, bytes: 4_593_664, ageMinutes: 26, seller: 'seller_3377', listing: 'listing_90404', scores: {} },
  { filename: 'IMG_5036.jpg', contentType: JPEG, bytes: 3_795_968, ageMinutes: 41, seller: 'seller_6150', listing: null, scores: { Sexual: 6 } },
  { filename: 'road-bike-trek-520-side.jpg', contentType: JPEG, bytes: 3_093_504, ageMinutes: 58, seller: 'seller_0842', listing: 'listing_90398', scores: {} },
  { filename: 'denim-jacket-levis-flat-lay.jpg', contentType: JPEG, bytes: 1_824_768, ageMinutes: 77, seller: 'seller_5518', listing: 'listing_90395', scores: {} },
  { filename: 'leather-boots-size-9.webp', contentType: WEBP, bytes: 651_264, ageMinutes: 95, seller: 'seller_2961', listing: 'listing_90391', scores: {} },
  {
    filename: 'listing-3392.gif', contentType: 'image/gif', bytes: 884_736, ageMinutes: 128, seller: 'seller_7034', listing: 'listing_90388', scores: {},
    technicalFailure: { code: 'unsupported_media_type', message: 'image/gif is not accepted by listing-photos v3.' },
  },
  { filename: 'swimsuit-red-onepiece.jpg', contentType: JPEG, bytes: 1_027_072, ageMinutes: 162, seller: 'seller_2207', listing: 'listing_90384', scores: { Sexual: 2 } },
  { filename: 'ps5-console-bundle.jpg', contentType: JPEG, bytes: 2_285_568, ageMinutes: 205, seller: 'seller_4410', listing: 'listing_90380', scores: {} },
  { filename: 'mid-century-lamp-teak.jpg', contentType: JPEG, bytes: 2_768_896, ageMinutes: 261, seller: 'seller_3377', listing: 'listing_90377', scores: {} },
  { filename: 'knife-collection-display.jpg', contentType: JPEG, bytes: 1_581_056, ageMinutes: 340, seller: 'seller_1581', listing: 'listing_90371', scores: { Violence: 4 } },
  { filename: 'IMG_4821.jpg', contentType: JPEG, bytes: 3_448_832, ageMinutes: 420, seller: 'seller_6150', listing: null, scores: { Sexual: 4 } },
  { filename: 'kids-bike-red-front.jpg', contentType: JPEG, bytes: 2_128_896, ageMinutes: 507, seller: 'seller_0319', listing: 'listing_90362', scores: {} },
  { filename: 'sofa-grey-3seater.jpg', contentType: JPEG, bytes: 3_514_368, ageMinutes: 640, seller: 'seller_5518', listing: 'listing_90357', scores: {} },
  { filename: 'boxing-gloves-everlast.jpg', contentType: JPEG, bytes: 1_753_088, ageMinutes: 735, seller: 'seller_0842', listing: 'listing_90352', scores: { Violence: 2 } },
  { filename: 'espresso-machine-delonghi.jpg', contentType: JPEG, bytes: 2_372_608, ageMinutes: 812, seller: 'seller_1093', listing: 'listing_90349', scores: {} },
  { filename: 'airsoft-rifle-replica.jpg', contentType: JPEG, bytes: 2_949_120, ageMinutes: 931, seller: 'seller_8826', listing: 'listing_90343', scores: { Violence: 6 } },
  // Older than the first page; only the Decisions list reaches this far, because the GIF never got a decision.
  { filename: 'bookshelf-walnut-angle.webp', contentType: WEBP, bytes: 778_240, ageMinutes: 1_046, seller: 'seller_3377', listing: 'listing_90338', scores: {} },
];

function fullScores(partial: Partial<Scores>): Scores {
  return { Hate: 0, SelfHarm: 0, Sexual: 0, Violence: 0, ...partial };
}

function decide(scores: Scores): Decision {
  const maximum = Math.max(...Object.values(scores));
  return maximum >= 6 ? 'BLOCK' : maximum >= 4 ? 'REVIEW' : 'ALLOW';
}

function reasonCodes(scores: Scores): string[] {
  return Object.entries(scores).filter(([, severity]) => severity > 0)
    .map(([category, severity]) => `${category.toLowerCase()}_severity_${severity}`);
}

export const assets: Asset[] = LISTINGS.map((item) => ({
  id: fixtureId(`asset:${item.filename}`),
  filename: item.filename,
  size: item.bytes,
  contentType: item.contentType,
  uploadStatus: 'COMPLETED',
  createdAt: iso(minutes(item.ageMinutes)),
  parentAssetId: null,
  producingJobId: null,
  externalSubjectId: item.seller,
  externalReference: item.listing,
}));

interface StepSpec { stepId: string; processor: string; version: string; ms: number }
const STEPS: StepSpec[] = [
  { stepId: 'validate', processor: 'mime-validation', version: '1.0.0', ms: 14 },
  { stepId: 'moderate', processor: 'governance.content-safety', version: '1.0.0', ms: 412 },
  { stepId: 'resize', processor: 'resize', version: '2.0.0', ms: 188 },
  { stepId: 'encode', processor: 'webp', version: '2.0.0', ms: 236 },
];

function buildRun(item: Listing, index: number): RunDetails {
  const asset = assets[index];
  const scores = fullScores(item.scores);
  const decision = item.technicalFailure ? null : decide(scores);
  // The run starts moments after the upload completes.
  const created = Date.parse(asset.createdAt) + 2_000 + (index % 5) * 400;
  const status = item.technicalFailure || decision === 'BLOCK' ? 'FAILED' : decision === 'REVIEW' ? 'REVIEW_REQUIRED' : 'COMPLETED';
  const executed = item.technicalFailure ? STEPS.slice(0, 1) : decision === 'ALLOW' ? STEPS : STEPS.slice(0, 2);
  let cursor = created + 1_100;
  const steps = executed.map((spec, position): RunDetails['steps'][number] => {
    const startedAt = new Date(cursor).toISOString();
    cursor += spec.ms;
    const failed = Boolean(item.technicalFailure) && position === executed.length - 1;
    const isEncode = spec.stepId === 'encode';
    return {
      id: fixtureId(`step:${item.filename}:${spec.stepId}`),
      stepId: spec.stepId, processor: spec.processor, version: spec.version,
      status: failed ? 'FAILED' : 'COMPLETED',
      createdAt: new Date(created).toISOString(), updatedAt: new Date(cursor).toISOString(),
      attempt: 1, startedAt, completedAt: new Date(cursor).toISOString(), durationMs: spec.ms,
      inputBytes: item.bytes, outputBytes: isEncode ? Math.round(item.bytes * 0.31) : item.bytes,
      inputMimeType: item.contentType, outputMimeType: isEncode ? WEBP : item.contentType,
      metadata: null, outputAssetId: null,
      error: failed ? item.technicalFailure! : null,
    };
  });
  const finished = new Date(cursor + 300).toISOString();
  const error = item.technicalFailure
    ?? (decision === 'BLOCK' ? { code: 'governance_blocked', message: 'Content was blocked by governance policy' } : null);
  return {
    id: fixtureId(`run:${item.filename}`),
    status,
    pipeline: { slug: PIPELINE_SLUG, version: 3 },
    inputAssetId: asset.id,
    steps,
    outputs: [],
    metrics: { queueWaitMs: 1_100, processingMs: cursor - created - 1_100, inputBytes: item.bytes, outputBytes: null, bytesSaved: null, compressionRatio: null },
    error,
    attempts: [{ attempt: 1, status, startedAt: new Date(created + 1_100).toISOString(), completedAt: finished, error, transientFailure: error ? false : null }],
    // The processor records its own policy revision, "1", independent of the pipeline version.
    governance: decision ? { decision, policyVersion: '1', provider: PROVIDER, modelVersion: MODEL_VERSION, categoryScores: scores, reasonCodes: reasonCodes(scores) } : null,
    createdAt: new Date(created).toISOString(),
    updatedAt: finished,
  };
}

export const runs: RunDetails[] = LISTINGS.map(buildRun)
  .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));

// Project-wide totals, larger than the rows above. Success rate is completed / (completed + failed) = 98%.
const TOTALS = { assets: 1_284, completed: 1_187, failed: 29, reviewRequired: 26, running: 3, queued: 2, decisions: 1_237 };
const totalRuns = TOTALS.completed + TOTALS.failed + TOTALS.reviewRequired + TOTALS.running + TOTALS.queued;

function pageOf<T>(content: T[], number: number, size: number, totalElements: number): Page<T> {
  const totalPages = Math.ceil(totalElements / size);
  return {
    content, pageable: {}, totalElements, totalPages, last: number >= totalPages - 1, size, number, sort: {},
    numberOfElements: content.length, first: number === 0, empty: content.length === 0,
  };
}

export const dashboard: DashboardOverview = {
  totalAssets: TOTALS.assets,
  totalJobs: totalRuns,
  runningJobs: TOTALS.running,
  queuedJobs: TOTALS.queued,
  completedJobs: TOTALS.completed,
  failedJobs: TOTALS.failed,
  recentAssets: assets.slice(0, 5),
  recentJobs: runs.slice(0, 5).map((run): Job => ({
    id: run.id, assetId: run.inputAssetId, status: run.status as Job['status'], createdAt: run.createdAt, updatedAt: run.updatedAt,
  })),
  systemHealth: [
    { name: 'PostgreSQL', latencyMs: 3, status: 'HEALTHY' },
    { name: 'RabbitMQ', latencyMs: 6, status: 'HEALTHY' },
    { name: 'Blob Storage', latencyMs: 14, status: 'HEALTHY' },
  ],
};

// ---------------------------------------------------------------------------------------------------------------
// Processors

type ReleaseSpec = Pick<ProcessorContract, 'slug' | 'version' | 'displayName' | 'description' | 'category' | 'releaseNotes'> & {
  input: Pick<ProcessorContract['input'], 'kind' | 'mimeTypes'>;
  output: Pick<ProcessorContract['output'], 'kind' | 'mimeTypes'>;
  configProperties: Record<string, unknown>;
  permissions: string[];
  enabled: boolean;
  publishedDaysAgo: number;
};

const IMAGE_TYPES = [JPEG, PNG, WEBP];
const RELEASES: ReleaseSpec[] = [
  {
    slug: 'mime-validation', version: '1.0.0', displayName: 'MIME Validation', category: 'validation',
    description: 'First-party Sluice MIME validation processor', releaseNotes: 'Initial built-in release',
    input: { kind: 'media', mimeTypes: ['*/*'] }, output: { kind: 'media', mimeTypes: ['*/*'] },
    configProperties: { allowedTypes: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', minLength: 1 } } },
    permissions: ['blob.read.input'], enabled: true, publishedDaysAgo: 120,
  },
  {
    slug: 'governance.content-safety', version: '1.0.0', displayName: 'Content Safety', category: 'governance',
    description: 'Normalizes local or Azure image moderation scores into ALLOW, REVIEW, or BLOCK',
    releaseNotes: 'Initial local-deterministic and Azure Content Safety provider contract',
    input: { kind: 'image', mimeTypes: IMAGE_TYPES }, output: { kind: 'image', mimeTypes: IMAGE_TYPES },
    configProperties: { reviewThreshold: { type: 'integer', minimum: 0, maximum: 6 }, blockThreshold: { type: 'integer', minimum: 1, maximum: 7 } },
    permissions: ['blob.read.input', 'network.azure-content-safety'], enabled: true, publishedDaysAgo: 96,
  },
  {
    slug: 'resize', version: '2.0.0', displayName: 'Image Resize', category: 'transform',
    description: 'Aspect-preserving bounded resize that retains the input format and alpha channel',
    releaseNotes: 'Adds max-bound configuration, no-upscale default, format preservation, alpha preservation, and strict image safety limits',
    input: { kind: 'image', mimeTypes: IMAGE_TYPES }, output: { kind: 'image', mimeTypes: IMAGE_TYPES },
    configProperties: {
      maxWidth: { type: 'integer', minimum: 1, maximum: 5000 },
      maxHeight: { type: 'integer', minimum: 1, maximum: 5000 },
      allowUpscale: { type: 'boolean' },
    },
    permissions: ['blob.read.input', 'blob.write.output'], enabled: true, publishedDaysAgo: 64,
  },
  {
    slug: 'resize', version: '1.0.0', displayName: 'Image Resize', category: 'transform',
    description: 'First-party Sluice image resize processor', releaseNotes: 'Initial built-in release',
    input: { kind: 'image', mimeTypes: ['image/*'] }, output: { kind: 'image', mimeTypes: ['image/*'] },
    configProperties: {}, permissions: ['blob.read.input', 'blob.write.output'], enabled: false, publishedDaysAgo: 120,
  },
  {
    slug: 'webp', version: '2.0.0', displayName: 'WebP Encoder', category: 'compression',
    description: 'Deterministic lossy WebP encoding with metadata removed by default',
    releaseNotes: 'Pinned webp-imageio 0.11.0, default quality 82, deterministic single-threaded settings, metadata stripping, and compression facts',
    input: { kind: 'image', mimeTypes: IMAGE_TYPES }, output: { kind: 'image', mimeTypes: [WEBP] },
    configProperties: { quality: { type: 'integer', minimum: 40, maximum: 95 } },
    permissions: ['blob.read.input', 'blob.write.output'], enabled: true, publishedDaysAgo: 64,
  },
  {
    slug: 'strip-metadata', version: '1.0.0', displayName: 'Strip Image Metadata', category: 'metadata',
    description: 'Removes EXIF, GPS, camera, comments, and color-profile metadata by decoding pixels and writing a clean image',
    releaseNotes: 'Initial deterministic metadata-removal release; color profiles are removed rather than copied without validation',
    input: { kind: 'image', mimeTypes: IMAGE_TYPES }, output: { kind: 'image', mimeTypes: IMAGE_TYPES },
    configProperties: {}, permissions: ['blob.read.input', 'blob.write.output'], enabled: true, publishedDaysAgo: 48,
  },
  {
    slug: 'checksum', version: '1.0.0', displayName: 'SHA-256 Checksum', category: 'validation',
    description: 'First-party Sluice SHA-256 checksum processor', releaseNotes: 'Initial built-in release',
    input: { kind: 'media', mimeTypes: ['*/*'] }, output: { kind: 'media', mimeTypes: ['*/*'] },
    configProperties: {}, permissions: ['blob.read.input'], enabled: false, publishedDaysAgo: 120,
  },
];

export const processorReleases: ProjectProcessorRelease[] = RELEASES.map((spec) => ({
  processor: {
    slug: spec.slug, version: spec.version, displayName: spec.displayName, description: spec.description, category: spec.category,
    input: { ...spec.input, maxBytes: 50_000_000, maxPixels: 40_000_000 },
    output: { ...spec.output, maxBytes: 50_000_000, maxPixels: 40_000_000 },
    limits: { timeoutSeconds: 30, memoryMb: 512, maxOutputBytes: 50_000_000 },
    configSchema: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', additionalProperties: false, properties: spec.configProperties },
    permissions: spec.permissions, status: 'PUBLISHED', releaseNotes: spec.releaseNotes, publisher: 'Sluice', visibility: 'PUBLIC',
    publishedAt: iso(hours(24 * spec.publishedDaysAgo)),
  },
  enabled: spec.enabled,
  enabledAt: spec.enabled ? iso(hours(24 * 60)) : null,
  updatedAt: spec.enabled ? iso(hours(24 * 60)) : null,
}));

// ---------------------------------------------------------------------------------------------------------------
// Policies (the API and the page call them pipelines)

const IMAGE_INPUT = { kind: 'image', mimeTypes: IMAGE_TYPES, maxBytes: 20_000_000, maxPixels: 40_000_000 };
const LIMITS = { maxSteps: 10, timeoutSeconds: 90, maxOutputBytes: 50_000_000 };

const listingPhotosDefinition: PipelineDefinition = {
  schemaVersion: '1',
  slug: PIPELINE_SLUG,
  input: IMAGE_INPUT,
  steps: [
    { id: 'validate', processor: 'mime-validation', version: '1.0.0', config: { allowedTypes: IMAGE_TYPES } },
    { id: 'moderate', processor: 'governance.content-safety', version: '1.0.0', config: { reviewThreshold: 4, blockThreshold: 6 } },
    { id: 'resize', processor: 'resize', version: '2.0.0', config: { maxWidth: 2048, maxHeight: 2048, allowUpscale: false } },
    { id: 'encode', processor: 'webp', version: '2.0.0', config: { quality: 82 } },
  ],
  limits: LIMITS,
};

const avatarDefinition: PipelineDefinition = {
  schemaVersion: '1',
  slug: 'seller-avatars',
  input: { ...IMAGE_INPUT, maxBytes: 5_000_000 },
  steps: [
    { id: 'validate', processor: 'mime-validation', version: '1.0.0', config: { allowedTypes: [JPEG, PNG] } },
    { id: 'moderate', processor: 'governance.content-safety', version: '1.0.0', config: { reviewThreshold: 2, blockThreshold: 4 } },
    { id: 'resize', processor: 'resize', version: '2.0.0', config: { maxWidth: 512, maxHeight: 512, allowUpscale: false } },
  ],
  limits: LIMITS,
};

const disputeDefinition: PipelineDefinition = {
  schemaVersion: '1',
  slug: 'dispute-evidence',
  input: IMAGE_INPUT,
  steps: [
    { id: 'validate', processor: 'mime-validation', version: '1.0.0', config: { allowedTypes: IMAGE_TYPES } },
    { id: 'strip', processor: 'strip-metadata', version: '1.0.0', config: {} },
  ],
  limits: LIMITS,
};

function version(slug: string, versionNumber: number, status: 'PUBLISHED' | 'DRAFT', definition: PipelineDefinition, createdDaysAgo: number): PipelineVersion {
  return {
    id: fixtureId(`pipeline-version:${slug}:${versionNumber}`), versionNumber, status, revision: 1, definition,
    validation: { valid: true, errors: [] },
    createdAt: iso(hours(24 * createdDaysAgo)),
    publishedAt: status === 'PUBLISHED' ? iso(hours(24 * createdDaysAgo - 2)) : null,
  };
}

interface PolicySpec {
  summary: PipelineSummary;
  /** Newest first. */
  versions: PipelineVersion[];
  draft: PipelineVersion | null;
  aliases: PipelineDetail['aliases'];
}

function summary(slug: string, name: string, description: string, draftVersion: number | null, stableVersion: number | null): PipelineSummary {
  return {
    id: fixtureId(`pipeline:${slug}`), slug, name, description, status: stableVersion === null ? 'DRAFT' : 'PUBLISHED',
    draftVersion, draftRevision: draftVersion === null ? null : 1, stableVersion,
  };
}

const listingVersions = [
  version(PIPELINE_SLUG, 3, 'PUBLISHED', listingPhotosDefinition, 9),
  version(PIPELINE_SLUG, 2, 'PUBLISHED', {
    ...listingPhotosDefinition,
    steps: listingPhotosDefinition.steps.map((step) => step.id === 'moderate' ? { ...step, config: { reviewThreshold: 4, blockThreshold: 7 } } : step),
  }, 31),
  version(PIPELINE_SLUG, 1, 'PUBLISHED', {
    ...listingPhotosDefinition,
    steps: listingPhotosDefinition.steps.filter((step) => step.id !== 'moderate'),
  }, 74),
];
const disputeDraft = version('dispute-evidence', 1, 'DRAFT', disputeDefinition, 2);

const policies: PolicySpec[] = [
  {
    summary: summary(PIPELINE_SLUG, 'Listing photos', 'Moderate and compress seller listing photos', null, 3),
    versions: listingVersions, draft: null, aliases: [{ alias: 'stable', versionNumber: 3 }],
  },
  {
    summary: summary('seller-avatars', 'Seller avatars', 'Profile pictures, stricter thresholds', null, 1),
    versions: [version('seller-avatars', 1, 'PUBLISHED', avatarDefinition, 52)], draft: null, aliases: [{ alias: 'stable', versionNumber: 1 }],
  },
  {
    summary: summary('dispute-evidence', 'Dispute evidence', 'Photos attached to buyer disputes', 1, null),
    versions: [disputeDraft], draft: disputeDraft, aliases: [],
  },
];

export const pipelineSummaries: PipelineSummary[] = policies.map((policy) => policy.summary);

export const publishedPipelines: PublishedPipeline[] = policies
  .filter((policy) => policy.summary.stableVersion !== null)
  .map((policy) => {
    const published = policy.versions.find((item) => item.versionNumber === policy.summary.stableVersion)!;
    return {
      id: policy.summary.id, slug: policy.summary.slug, name: policy.summary.name, description: policy.summary.description,
      versionId: published.id, versionNumber: published.versionNumber, expectedInputMimeType: JPEG,
      inputContract: { kind: 'image', mimeTypes: published.definition.input.mimeTypes, maxBytes: 20_000_000, maxPixels: 40_000_000, alphaSupported: true, animationSupported: false },
      uploadConstraints: { maxBytes: 20_000_000, allowedContentTypes: IMAGE_TYPES },
      contractUsable: true, contractIssue: null,
    };
  });

export function pipelineDetail(slug: string): PipelineDetail | null {
  const policy = policies.find((item) => item.summary.slug === slug);
  return policy ? { pipeline: policy.summary, draft: policy.draft, aliases: policy.aliases } : null;
}

export function pipelineHistory(slug: string): PipelineVersion[] | null {
  return policies.find((item) => item.summary.slug === slug)?.versions ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// API keys

export const apiKeys: ApiKeySummary[] = [
  { id: fixtureId('key:web-backend'), name: 'web-backend', createdAt: iso(hours(24 * 74)), lastUsedAt: iso(minutes(3)) },
  { id: fixtureId('key:mobile-app'), name: 'mobile-app', createdAt: iso(hours(24 * 41)), lastUsedAt: iso(minutes(12)) },
  { id: fixtureId('key:ci-smoke-test'), name: 'ci-smoke-test', createdAt: iso(hours(24 * 30)), lastUsedAt: iso(hours(26)) },
  { id: fixtureId('key:old-staging'), name: 'old-staging', createdAt: iso(hours(24 * 120)), lastUsedAt: iso(hours(24 * 63)), revokedAt: iso(hours(24 * 60)) },
];

// ---------------------------------------------------------------------------------------------------------------
// Routing

export interface MockResponse { status: number; body: unknown }

/**
 * Answers what the console pages fetch, by path under `/api/backend` (no prefix, no query) plus the query string.
 * Returns null for anything the screenshot pages should not be asking, which the spec treats as a failure.
 */
export function resolveBackend(method: string, path: string, query: URLSearchParams): MockResponse | null {
  if (method !== 'GET') return null;
  const ok = (body: unknown): MockResponse => ({ status: 200, body });
  const size = Number(query.get('size') ?? '20');
  const number = Number(query.get('page') ?? '0');

  if (path === '/dashboard') return ok(dashboard);
  if (path === '/assets') {
    // Only the first page exists; the screenshots never page.
    return ok(pageOf(number === 0 ? assets.slice(0, size) : [], number, size, TOTALS.assets));
  }
  if (path === '/runs') {
    const governanceOnly = query.get('governanceOnly') === 'true';
    const decision = query.get('decision');
    const matching = runs.filter((run) => (!governanceOnly || run.governance !== null)
      && (!decision || run.governance?.decision === decision)
      && (!query.get('status') || run.status === query.get('status')));
    const total = governanceOnly && !decision ? TOTALS.decisions : matching.length;
    return ok(pageOf(number === 0 ? matching.slice(0, size) : [], number, size, total));
  }
  if (path === '/pipelines') return ok(pipelineSummaries);
  if (path === '/pipelines/published') return ok(publishedPipelines);

  const pipelineMatch = /^\/pipelines\/([a-z0-9-]+)(\/versions)?$/.exec(path);
  if (pipelineMatch) {
    const body = pipelineMatch[2] ? pipelineHistory(pipelineMatch[1]) : pipelineDetail(pipelineMatch[1]);
    return body ? ok(body) : { status: 404, body: { detail: 'Pipeline not found' } };
  }

  const projectMatch = /^\/projects\/([^/]+)\/(api-keys|processor-releases)$/.exec(path);
  if (projectMatch && projectMatch[1] === PROJECT_ID) {
    return ok(projectMatch[2] === 'api-keys' ? apiKeys : processorReleases);
  }
  if (path === '/projects') return ok(session.projects);
  return null;
}
