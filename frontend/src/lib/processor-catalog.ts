import type { ProcessorContract, ProjectProcessorRelease } from '@/api/processors';
import { configProperties, mediaLabel, releaseKey as keyOf } from '@/lib/pipeline-definition';

export const CATEGORY_TITLES: Record<string, string> = {
  transform: 'Transform',
  compression: 'Optimize',
  metadata: 'Privacy',
  governance: 'Governance',
  validation: 'Validation',
};

export const categoryTitle = (category: string) => CATEGORY_TITLES[category] ?? category;

export type SortKey = 'name' | 'category' | 'input' | 'newest';
export const SORT_OPTIONS: ReadonlyArray<readonly [SortKey, string]> = [
  ['name', 'Name'], ['category', 'Category'], ['input', 'Input file type'], ['newest', 'Newest release'],
];

/** One processor with its recommended release (the published one), the others, and all of them. */
export type ProcessorProduct = { recommended: ProjectProcessorRelease; history: ProjectProcessorRelease[]; releases: ProjectProcessorRelease[] };

export const releaseKey = (release: ProjectProcessorRelease) => keyOf(release.processor.slug, release.processor.version);

/** The config values a new step starts with, as a ready-to-paste step. */
export function stepJson(processor: ProcessorContract) {
  const config = Object.fromEntries(Object.entries(configProperties(processor))
    .filter(([, property]) => property.default !== undefined)
    .map(([key, property]) => [key, property.default]));
  return JSON.stringify({ id: processor.slug.replaceAll('.', '-'), processor: processor.slug, version: processor.version, config }, null, 2);
}

export function byteLabel(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)} MB`;
  if (value >= 1_000) return `${Math.round(value / 1_000)} KB`;
  return `${value} B`;
}

function searchText(release: ProjectProcessorRelease) {
  const processor = release.processor;
  return [processor.displayName, processor.slug, processor.description, processor.publisher, processor.category,
    processor.version, processor.releaseNotes, ...processor.input.mimeTypes, ...processor.output.mimeTypes,
    ...Object.keys(configProperties(processor))].join(' ').toLowerCase();
}

/** Groups the releases by processor; the published release is the recommended one, or else the first. */
export function groupProducts(releases: ProjectProcessorRelease[]): ProcessorProduct[] {
  const bySlug = new Map<string, ProjectProcessorRelease[]>();
  releases.forEach((release) => bySlug.set(release.processor.slug, [...(bySlug.get(release.processor.slug) ?? []), release]));
  return [...bySlug.values()].map((items) => {
    const recommended = items.find((item) => item.processor.status === 'PUBLISHED') ?? items[0];
    return { recommended, history: items.filter((item) => item !== recommended), releases: items };
  });
}

export type CatalogFilters = { q: string; category: string; input: string; output: string; sort: string };

/** The products matching every filter (any of their releases may match), sorted. */
export function filterProducts(products: ProcessorProduct[], { q, category, input, output, sort }: CatalogFilters): ProcessorProduct[] {
  const needle = q.trim().toLowerCase();
  const name = (product: ProcessorProduct) => product.recommended.processor.displayName;
  return products.filter((product) => {
    const matchesQuery = !needle || product.releases.some((release) => searchText(release).includes(needle));
    const matchesCategory = !category || product.releases.some((release) => release.processor.category === category);
    const matchesInput = !input || product.releases.some((release) => release.processor.input.mimeTypes.includes(input));
    const matchesOutput = !output || product.releases.some((release) => release.processor.output.mimeTypes.includes(output));
    return matchesQuery && matchesCategory && matchesInput && matchesOutput;
  }).sort((left, right) => {
    const a = left.recommended.processor;
    const b = right.recommended.processor;
    if (sort === 'category') return a.category.localeCompare(b.category) || name(left).localeCompare(name(right));
    if (sort === 'newest') return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    if (sort === 'input') return mediaLabel(a.input.mimeTypes[0] ?? '').localeCompare(mediaLabel(b.input.mimeTypes[0] ?? ''));
    return name(left).localeCompare(name(right));
  });
}

/** The categories in first-seen order of the (already sorted) products. */
export const categoriesOf = (products: ProcessorProduct[]) => [...new Set(products.map((product) => product.recommended.processor.category))];

export const uniqueSorted = (values: string[]) => [...new Set(values)].sort();
