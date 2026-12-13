import { describe, expect, it } from 'vitest';
import type { PipelineDefinition, PipelineSummary } from '@/api/pipelines';
import type { ProcessorContract } from '@/api/processors';
import {
  acceptsAll, buildTemplateSteps, comparePipelineSummaries, configDefaults, emptyDefinition, filterPipelines, groupBySlug, mediaLabels,
  mediaTypeMatches, nextStepId, pipelineFlow, reorder, stepInputs, type ProcessorMap,
} from '@/lib/pipeline-definition';

function processor(slug: string, version: string, input: string[], output: string[], properties: Record<string, unknown> = {}): ProcessorContract {
  return {
    slug, version, displayName: `Name of ${slug}`, description: '', category: 'transform',
    input: { kind: 'image', mimeTypes: input, maxBytes: 1, maxPixels: 1 },
    output: { kind: 'image', mimeTypes: output, maxBytes: 1, maxPixels: 1 },
    limits: { timeoutSeconds: 1, memoryMb: 1, maxOutputBytes: 1 },
    configSchema: { properties }, permissions: [], status: 'PUBLISHED', releaseNotes: '', publisher: 'Sluice', visibility: 'PUBLIC', publishedAt: '',
  };
}

const summary = (id: string, slug: string, name: string, draftVersion: number | null, stableVersion: number | null): PipelineSummary => ({
  id, slug, name, description: null, status: 'DRAFT', draftVersion, draftRevision: null, stableVersion,
});

const step = (id: string, processorSlug: string, version = '1.0.0') => ({ id, processor: processorSlug, version, config: {} });

describe('mediaTypeMatches', () => {
  it('matches equal types ignoring case and spaces', () => {
    expect(mediaTypeMatches(' Image/PNG ', 'image/png')).toBe(true);
    expect(mediaTypeMatches('image/png', 'image/jpeg')).toBe(false);
  });
  it('treats */* and family wildcards as accepting', () => {
    expect(mediaTypeMatches('video/mp4', '*/*')).toBe(true);
    expect(mediaTypeMatches('*/*', 'image/png')).toBe(true);
    expect(mediaTypeMatches('image/webp', 'image/*')).toBe(true);
    expect(mediaTypeMatches('video/mp4', 'image/*')).toBe(false);
  });
  it('never matches an empty type', () => {
    expect(mediaTypeMatches('', '*/*')).toBe(false);
  });
});

describe('stepInputs', () => {
  const map: ProcessorMap = new Map([
    ['webp@1.0.0', processor('webp', '1.0.0', ['image/png', 'image/jpeg'], ['image/webp'])],
    ['check@1.0.0', processor('check', '1.0.0', ['*/*'], ['*/*'])],
    ['meta@1.0.0', processor('meta', '1.0.0', ['image/*'], ['image/*'])],
    ['webp-only@1.0.0', processor('webp-only', '1.0.0', ['image/webp'], ['image/webp'])],
  ]);
  const run = (steps: PipelineDefinition['steps']) => stepInputs({ ...emptyDefinition, input: { ...emptyDefinition.input, mimeTypes: ['image/jpeg'] }, steps }, map);
  it('returns the output of a processor that fixes it', () => {
    expect(run([step('a', 'webp')])).toEqual({ inputs: [['image/jpeg']], output: ['image/webp'] });
  });
  it('passes what the step received through when every output is a wildcard', () => {
    expect(run([step('a', 'check')]).output).toEqual(['image/jpeg']);
  });
  it('keeps the encoder output through a wildcard step, so a WebP-only step stays compatible', () => {
    const result = run([step('a', 'webp'), step('b', 'meta'), step('c', 'webp-only')]);
    expect(result.inputs).toEqual([['image/jpeg'], ['image/webp'], ['image/webp']]);
    expect(result.output).toEqual(['image/webp']);
    expect(pipelineFlow({ ...emptyDefinition, input: { ...emptyDefinition.input, mimeTypes: ['image/jpeg'] }, steps: [step('a', 'webp'), step('b', 'meta'), step('c', 'webp-only')] }, map).steps.map((item) => item.compatible))
      .toEqual([true, true, true]);
  });
  it('leaves the types unchanged for an unknown release or an incompatible step', () => {
    expect(run([step('a', 'ghost')]).output).toEqual(['image/jpeg']);
    expect(run([step('a', 'webp-only')]).output).toEqual(['image/jpeg']);
  });
});

describe('configDefaults', () => {
  it('collects only the properties that declare a default', () => {
    const release = processor('webp', '1.0.0', [], [], { quality: { type: 'integer', default: 82 }, mode: { type: 'string' }, lossless: { type: 'boolean', default: false } });
    expect(configDefaults(release)).toEqual({ quality: 82, lossless: false });
  });
  it('is empty without properties', () => {
    expect(configDefaults(processor('x', '1.0.0', [], []))).toEqual({});
  });
});

describe('buildTemplateSteps', () => {
  const releases = groupBySlug([
    processor('mime-validation', '1.0.0', ['*/*'], ['*/*']),
    processor('webp', '2.0.0', ['image/png'], ['image/webp'], { quality: { default: 82 } }),
    processor('webp', '1.0.0', ['image/png'], ['image/webp']),
  ]);
  it('numbers the steps and pins the first release of each processor', () => {
    expect(buildTemplateSteps(['mime-validation', 'webp'], releases)).toEqual([
      { id: 'step-1', processor: 'mime-validation', version: '1.0.0', config: {} },
      { id: 'step-2', processor: 'webp', version: '2.0.0', config: { quality: 82 } },
    ]);
  });
  it('returns null when a processor has no enabled release', () => {
    expect(buildTemplateSteps(['mime-validation', 'resize'], releases)).toBeNull();
  });
});

describe('reorder', () => {
  const definition: PipelineDefinition = { ...emptyDefinition, steps: [step('a', 'p'), step('b', 'q'), step('c', 'r')] };
  it('swaps two steps without changing the original', () => {
    expect(reorder(definition, 1, 0).steps.map((item) => item.id)).toEqual(['b', 'a', 'c']);
    expect(reorder(definition, 1, 2).steps.map((item) => item.id)).toEqual(['a', 'c', 'b']);
    expect(definition.steps.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('nextStepId', () => {
  const definition: PipelineDefinition = { ...emptyDefinition, steps: [step('a', 'p')] };
  it('numbers by position', () => {
    expect(nextStepId(definition)).toBe('step-2');
    expect(nextStepId(emptyDefinition)).toBe('step-1');
  });
  it('prefixes the processor slug for a handoff, with dots as hyphens', () => {
    expect(nextStepId(emptyDefinition, 'resize')).toBe('resize-1');
    expect(nextStepId(definition, 'governance.content-safety')).toBe('governance-content-safety-2');
  });
});

describe('pipeline list helpers', () => {
  const items = [
    summary('3', 'b-slug', 'beta', null, 1),
    summary('1', 'a-slug', 'Alpha', 2, null),
    summary('2', 'c-slug', 'alpha', 1, 1),
  ];
  it('orders by name, then slug, then id, ignoring case', () => {
    expect(items.toSorted(comparePipelineSummaries).map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(comparePipelineSummaries(items[0], items[0])).toBe(0);
  });
  it('filters by name or slug text', () => {
    expect(filterPipelines(items, '  C-SLUG ', 'all').map((item) => item.id)).toEqual(['2']);
    expect(filterPipelines(items, 'alpha', 'all').map((item) => item.id)).toEqual(['1', '2']);
  });
  it('filters by draft and published state', () => {
    expect(filterPipelines(items, '', 'draft').map((item) => item.id)).toEqual(['1', '2']);
    expect(filterPipelines(items, '', 'published').map((item) => item.id)).toEqual(['2', '3']);
  });
});

describe('mediaLabels', () => {
  it('shortens known types, keeps others and drops duplicates', () => {
    expect(mediaLabels(['image/jpeg', 'image/png', 'image/jpeg'])).toBe('JPEG, PNG');
    expect(mediaLabels(['application/x-custom'])).toBe('application/x-custom');
    expect(mediaLabels([])).toBe('None');
  });
});

describe('pipelineFlow', () => {
  const map: ProcessorMap = new Map([
    ['check@1.0.0', processor('check', '1.0.0', ['*/*'], ['*/*'])],
    ['webp@1.0.0', processor('webp', '1.0.0', ['image/png', 'image/jpeg'], ['image/webp'])],
    ['pdf@1.0.0', processor('pdf', '1.0.0', ['application/pdf'], ['application/pdf'])],
  ]);
  const definition = (steps: PipelineDefinition['steps']): PipelineDefinition => ({ ...emptyDefinition, steps });

  it('is just input and output without steps', () => {
    expect(pipelineFlow(definition([]), map)).toEqual({ input: ['image/jpeg', 'image/png'], steps: [], output: ['image/jpeg', 'image/png'] });
  });
  it('follows the types through each step', () => {
    const flow = pipelineFlow(definition([step('a', 'check'), step('b', 'webp')]), map);
    expect(flow.steps).toEqual([
      { id: 'a', name: 'Name of check', compatible: true },
      { id: 'b', name: 'Name of webp', compatible: true },
    ]);
    expect(flow.output).toEqual(['image/webp']);
  });
  it('flags a step that cannot take what precedes it', () => {
    const flow = pipelineFlow(definition([step('a', 'webp'), step('b', 'pdf')]), map);
    expect(flow.steps.map((item) => item.compatible)).toEqual([true, false]);
  });
  it('shows the slug of a release that is not in the catalog and does not flag it', () => {
    const flow = pipelineFlow(definition([step('a', 'ghost', '9.9.9')]), map);
    expect(flow.steps).toEqual([{ id: 'a', name: 'ghost', compatible: true }]);
    expect(flow.output).toEqual(['image/jpeg', 'image/png']);
  });
});

describe('acceptsAll', () => {
  it('needs every arriving type to be accepted, as the backend validator does', () => {
    expect(acceptsAll(['image/jpeg', 'image/png'], ['image/*'])).toBe(true);
    expect(acceptsAll(['image/jpeg', 'image/gif'], ['image/jpeg', 'image/png'])).toBe(false);
  });
});
