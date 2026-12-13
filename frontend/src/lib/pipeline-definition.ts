import type { PipelineDefinition, PipelineSummary } from '@/api/pipelines';
import type { ProcessorContract } from '@/api/processors';
import { slugFromName } from '@/lib/slug';

export type PipelineStep = PipelineDefinition['steps'][number];
export type ProcessorMap = Map<string, ProcessorContract>;
export type PipelineStateFilter = 'all' | 'draft' | 'published';

export const DEFAULT_NAME = 'My pipeline';
export const MAX_STEPS = 10;

export const emptyDefinition: PipelineDefinition = {
  schemaVersion: '1', slug: slugFromName(DEFAULT_NAME),
  input: { kind: 'image', mimeTypes: ['image/jpeg', 'image/png'], maxBytes: 50000000, maxPixels: 40000000 },
  steps: [],
  limits: { maxSteps: 10, timeoutSeconds: 90, maxOutputBytes: 50000000 },
};

export type StarterTemplate = {
  id: string;
  name: string;
  slugs: string[];
  flow: string;
  output: string;
};

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'webp-delivery',
    name: 'WebP delivery',
    slugs: ['mime-validation', 'webp'],
    flow: 'Validate MIME → Encode WebP',
    output: 'WebP image',
  },
  {
    id: 'resize-webp',
    name: 'Resize + WebP',
    slugs: ['mime-validation', 'resize', 'webp'],
    flow: 'Validate MIME → Resize image → Encode WebP',
    output: 'Resized WebP image',
  },
];

export const releaseKey = (slug: string, version: string) => `${slug}@${version}`;

export function comparePipelineSummaries(left: PipelineSummary, right: PipelineSummary) {
  const leftName = left.name.toLowerCase();
  const rightName = right.name.toLowerCase();
  if (leftName !== rightName) return leftName < rightName ? -1 : 1;
  const leftSlug = left.slug.toLowerCase();
  const rightSlug = right.slug.toLowerCase();
  if (leftSlug !== rightSlug) return leftSlug < rightSlug ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/** The pipelines whose name or slug contains the search text and that match the state, in list order. */
export function filterPipelines(pipelines: PipelineSummary[], search: string, state: PipelineStateFilter): PipelineSummary[] {
  const query = search.trim().toLowerCase();
  return pipelines
    .filter((item) => !query || item.name.toLowerCase().includes(query) || item.slug.toLowerCase().includes(query))
    .filter((item) => state === 'all'
      || (state === 'draft' && item.draftVersion !== null)
      || (state === 'published' && item.stableVersion !== null))
    .toSorted(comparePipelineSummaries);
}

export function mediaTypeMatches(actualMimeType: string, acceptedMimeType: string) {
  const actual = actualMimeType.trim().toLowerCase();
  const accepted = acceptedMimeType.trim().toLowerCase();
  if (!actual || !accepted) return false;
  if (actual === '*/*' || accepted === '*/*') return true;
  if (accepted.endsWith('/*')) return actual.startsWith(accepted.slice(0, -1));
  return actual === accepted;
}

/** True when every type arriving can enter a processor that accepts `accepted`, as the backend validator requires. */
export function acceptsAll(arriving: string[], accepted: string[]) {
  return arriving.every((actual) => accepted.some((type) => mediaTypeMatches(actual, type)));
}

/**
 * The media types arriving at each step and what leaves the last one, walked like the backend's PipelineValidator:
 * a step with a known, compatible release hands on its own output types, or what it received when every output type
 * is a wildcard; an unknown or incompatible step leaves the types unchanged.
 */
export function stepInputs(definition: PipelineDefinition, processorMap: ProcessorMap): { inputs: string[][]; output: string[] } {
  let current = definition.input.mimeTypes;
  const inputs = definition.steps.map((step) => {
    const arriving = current;
    const release = processorMap.get(releaseKey(step.processor, step.version));
    if (release && acceptsAll(arriving, release.input.mimeTypes)) {
      const output = release.output.mimeTypes;
      current = output.length > 0 && output.every((mimeType) => mimeType.includes('*')) ? arriving : output;
    }
    return arriving;
  });
  return { inputs, output: current };
}

export type SchemaControl = { type?: string; description?: string; enum?: unknown[]; minimum?: number; maximum?: number; default?: unknown };

export function configProperties(processor: ProcessorContract) {
  return (processor.configSchema.properties ?? {}) as Record<string, SchemaControl>;
}

export function configDefaults(processor: ProcessorContract) {
  return Object.fromEntries(Object.entries(configProperties(processor))
    .filter(([, schema]) => schema.default !== undefined).map(([key, schema]) => [key, schema.default]));
}

/** Template steps pinned to the first release listed for each slug, or null when a slug has no release. */
export function buildTemplateSteps(slugs: string[], releases: Map<string, ProcessorContract[]>): PipelineStep[] | null {
  const steps = slugs.map((slug, index) => {
    const release = releases.get(slug)?.[0];
    return { id: `step-${index + 1}`, processor: slug, version: release?.version ?? '', config: release ? configDefaults(release) : {} };
  });
  return steps.every((step) => step.version) ? steps : null;
}

/** A copy of the definition with the step at `from` moved to `to` (swapped, as the move buttons step by one). */
export function reorder(definition: PipelineDefinition, from: number, to: number): PipelineDefinition {
  const steps = [...definition.steps];
  [steps[from], steps[to]] = [steps[to], steps[from]];
  return { ...definition, steps };
}

/** The id for a step added at the end: `step-3`, or `resize-3` for a step handed over from the Processors page. */
export function nextStepId(definition: PipelineDefinition, processorSlug?: string) {
  const position = definition.steps.length + 1;
  return processorSlug ? `${processorSlug.replaceAll('.', '-')}-${position}` : `step-${position}`;
}

export function groupBySlug(processors: ProcessorContract[]) {
  const bySlug = new Map<string, ProcessorContract[]>();
  processors.forEach((item) => bySlug.set(item.slug, [...(bySlug.get(item.slug) ?? []), item]));
  return bySlug;
}

const MEDIA_LABELS: Record<string, string> = {
  'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP', 'image/gif': 'GIF', 'application/pdf': 'PDF', 'video/mp4': 'MP4',
  '*/*': 'Any type', 'image/*': 'Any image',
};

export const mediaLabel = (mime: string) => MEDIA_LABELS[mime.trim().toLowerCase()] ?? mime;

export function mediaLabels(mimeTypes: string[]) {
  return mimeTypes.length === 0 ? 'None' : [...new Set(mimeTypes.map(mediaLabel))].join(', ');
}

export type FlowStep = { id: string; name: string; compatible: boolean };
export type PipelineFlowModel = { input: string[]; steps: FlowStep[]; output: string[] };

/** The chain the strip draws: what goes in, each step with whether it can take what precedes it, and what comes out. */
export function pipelineFlow(definition: PipelineDefinition, processorMap: ProcessorMap): PipelineFlowModel {
  const input = definition.input.mimeTypes;
  const { inputs, output } = stepInputs(definition, processorMap);
  const steps = definition.steps.map((step, index): FlowStep => {
    const release = processorMap.get(releaseKey(step.processor, step.version));
    const compatible = !release || acceptsAll(inputs[index], release.input.mimeTypes);
    return { id: step.id, name: release?.displayName ?? step.processor, compatible };
  });
  return { input, steps, output };
}
