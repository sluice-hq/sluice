import { describe, expect, it } from 'vitest';
import type { ProjectProcessorRelease } from '@/api/processors';
import { byteLabel, categoriesOf, categoryTitle, filterProducts, groupProducts, stepJson } from '@/lib/processor-catalog';

function release(slug: string, version: string, over: Partial<ProjectProcessorRelease['processor']> = {}, enabled = true): ProjectProcessorRelease {
  return {
    enabled, enabledAt: null, updatedAt: null,
    processor: {
      slug, version, displayName: slug.toUpperCase(), description: `Does ${slug}`, category: 'transform',
      input: { kind: 'image', mimeTypes: ['image/png'], maxBytes: 1, maxPixels: 1 },
      output: { kind: 'image', mimeTypes: ['image/webp'], maxBytes: 1, maxPixels: 1 },
      limits: { timeoutSeconds: 1, memoryMb: 1, maxOutputBytes: 1 },
      configSchema: { properties: { quality: { type: 'integer', default: 82 }, mode: { type: 'string' } } },
      permissions: [], status: 'PUBLISHED', releaseNotes: '', publisher: 'Sluice', visibility: 'PUBLIC', publishedAt: '2026-01-01T00:00:00Z', ...over,
    },
  };
}

const none = { q: '', category: '', input: '', output: '', sort: 'name' };

describe('groupProducts', () => {
  it('recommends the published release and keeps the others as history', () => {
    const [product] = groupProducts([
      release('resize', '1.0.0', { status: 'DEPRECATED' }),
      release('resize', '2.0.0'),
    ]);
    expect(product.recommended.processor.version).toBe('2.0.0');
    expect(product.history.map((item) => item.processor.version)).toEqual(['1.0.0']);
    expect(product.releases).toHaveLength(2);
  });
  it('falls back to the first release when none is published', () => {
    const [product] = groupProducts([release('a', '1.0.0', { status: 'DEPRECATED' }), release('a', '0.9.0', { status: 'DRAFT' })]);
    expect(product.recommended.processor.version).toBe('1.0.0');
  });
});

describe('filterProducts', () => {
  const products = groupProducts([
    release('webp', '2.0.0', { displayName: 'WebP Encoder', category: 'compression', publishedAt: '2026-03-01T00:00:00Z' }),
    release('check', '1.0.0', { displayName: 'Checksum', category: 'validation', input: { kind: 'media', mimeTypes: ['*/*'], maxBytes: 1, maxPixels: 1 }, publishedAt: '2026-02-01T00:00:00Z' }),
    release('resize', '2.0.0', { displayName: 'Image Resize', publishedAt: '2026-01-15T00:00:00Z' }),
  ]);
  const names = (list: typeof products) => list.map((product) => product.recommended.processor.displayName);

  it('sorts by name by default', () => {
    expect(names(filterProducts(products, none))).toEqual(['Checksum', 'Image Resize', 'WebP Encoder']);
  });
  it('sorts by category, newest and input type', () => {
    expect(names(filterProducts(products, { ...none, sort: 'category' }))).toEqual(['WebP Encoder', 'Image Resize', 'Checksum']);
    expect(names(filterProducts(products, { ...none, sort: 'newest' }))).toEqual(['WebP Encoder', 'Checksum', 'Image Resize']);
    expect(names(filterProducts(products, { ...none, sort: 'input' }))[0]).toBe('Checksum');
  });
  it('searches names, descriptions and config keys', () => {
    expect(names(filterProducts(products, { ...none, q: ' ENCODER ' }))).toEqual(['WebP Encoder']);
    expect(names(filterProducts(products, { ...none, q: 'quality' }))).toHaveLength(3);
    expect(filterProducts(products, { ...none, q: 'nothing like this' })).toEqual([]);
  });
  it('combines category, input and output filters', () => {
    expect(names(filterProducts(products, { ...none, category: 'validation' }))).toEqual(['Checksum']);
    expect(names(filterProducts(products, { ...none, input: 'image/png' }))).toEqual(['Image Resize', 'WebP Encoder']);
    expect(filterProducts(products, { ...none, category: 'validation', output: 'image/png' })).toEqual([]);
  });
  it('matches a product when an older release matches', () => {
    const grouped = groupProducts([release('a', '2.0.0'), release('a', '1.0.0', { status: 'DEPRECATED', output: { kind: 'image', mimeTypes: ['image/gif'], maxBytes: 1, maxPixels: 1 } })]);
    expect(filterProducts(grouped, { ...none, output: 'image/gif' })).toHaveLength(1);
  });
});

describe('categories and labels', () => {
  it('lists each category once, in order of appearance', () => {
    const products = groupProducts([release('a', '1.0.0', { category: 'metadata' }), release('b', '1.0.0'), release('c', '1.0.0', { category: 'metadata' })]);
    expect(categoriesOf(products)).toEqual(['metadata', 'transform']);
  });
  it('names the known categories and passes others through', () => {
    expect(categoryTitle('compression')).toBe('Optimize');
    expect(categoryTitle('other')).toBe('other');
  });
  it('formats byte budgets', () => {
    expect(byteLabel(50_000_000)).toBe('50 MB');
    expect(byteLabel(1_500_000)).toBe('1.5 MB');
    expect(byteLabel(4_000)).toBe('4 KB');
    expect(byteLabel(12)).toBe('12 B');
  });
});

describe('stepJson', () => {
  it('writes a step with the declared defaults and a dash-separated id', () => {
    const { processor } = release('governance.content-safety', '1.0.0');
    expect(JSON.parse(stepJson(processor))).toEqual({
      id: 'governance-content-safety', processor: 'governance.content-safety', version: '1.0.0', config: { quality: 82 },
    });
  });
});
