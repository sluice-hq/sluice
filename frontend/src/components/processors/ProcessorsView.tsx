'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { disableProcessorRelease, enableProcessorRelease, type ProjectProcessorRelease } from '@/api/processors';
import { projectProcessorReleasesQuery } from '@/api/queries';
import { sessionQuery } from '@/api/session';
import { AppliedFilters } from '@/components/domain/AppliedFilters';
import { EmptyState } from '@/components/domain/EmptyState';
import { TableSkeleton } from '@/components/domain/SkeletonLoader';
import { ActionStatus, type ActionStatusKind } from '@/components/ui/action-status';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { mediaLabel } from '@/lib/pipeline-definition';
import {
  categoriesOf, categoryTitle, filterProducts, groupProducts, releaseKey, SORT_OPTIONS, stepJson, uniqueSorted,
} from '@/lib/processor-catalog';
import { ProcessorCard } from '@/components/processors/ProcessorCard';

const fieldLabel = 'grid gap-1.5 text-xs font-medium text-muted-foreground';
const typeOption = (value: string) => `${mediaLabel(value)} (${value})`;

export function ProcessorsView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState('');
  const [feedbackKind, setFeedbackKind] = useState<ActionStatusKind>('success');
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);

  const session = useQuery(sessionQuery);
  const projectId = session.data?.selectedProjectId ?? '';
  const catalog = useQuery({ ...projectProcessorReleasesQuery(projectId), enabled: !!projectId });
  const releases = useMemo(() => catalog.data ?? [], [catalog.data]);

  const mutation = useMutation({
    mutationFn: async ({ release, enable }: { release: ProjectProcessorRelease; enable: boolean }) => {
      if (enable) await enableProcessorRelease(projectId, release.processor.slug, release.processor.version);
      else await disableProcessorRelease(projectId, release.processor.slug, release.processor.version);
    },
    onMutate: (variables) => {
      setFeedbackKind('pending');
      setFeedback(`${variables.enable ? 'Enabling' : 'Disabling'} ${variables.release.processor.displayName} v${variables.release.processor.version}...`);
    },
    onSuccess: async (_, variables) => {
      setConfirmingKey(null);
      setFeedbackKind('success');
      setFeedback(`${variables.release.processor.displayName} v${variables.release.processor.version} ${variables.enable ? 'enabled for this project.' : 'disabled for new authoring. Published pipelines remain unchanged.'}`);
      await queryClient.invalidateQueries({ queryKey: ['project-processor-releases', projectId] });
    },
    onError: (error) => {
      setFeedbackKind('error');
      setFeedback(error instanceof Error ? error.message : 'The processor setting could not be changed.');
    },
  });

  const q = searchParams.get('q') ?? '';
  const category = searchParams.get('category') ?? '';
  const input = searchParams.get('input') ?? '';
  const output = searchParams.get('output') ?? '';
  const sort = searchParams.get('sort') ?? 'name';

  function setParam(name: string, value: string) {
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(name, value); else next.delete(name);
    const query = next.toString();
    router.replace(`${pathname}${query ? `?${query}` : ''}`, { scroll: false });
  }
  const reset = () => router.replace(pathname, { scroll: false });

  const products = useMemo(() => groupProducts(releases), [releases]);
  const filtered = useMemo(() => filterProducts(products, { q, category, input, output, sort }), [products, q, category, input, output, sort]);
  const categories = uniqueSorted(releases.map((release) => release.processor.category));
  const inputTypes = uniqueSorted(releases.flatMap((release) => release.processor.input.mimeTypes));
  const outputTypes = uniqueSorted(releases.flatMap((release) => release.processor.output.mimeTypes));
  const activeFilters = [
    q ? ['q', `Search: ${q}`] as const : null,
    category ? ['category', `Category: ${categoryTitle(category)}`] as const : null,
    input ? ['input', `Accepts: ${mediaLabel(input)}`] as const : null,
    output ? ['output', `Produces: ${mediaLabel(output)}`] as const : null,
  ].filter((entry) => entry !== null);
  const pendingKey = mutation.isPending ? releaseKey(mutation.variables.release) : undefined;

  async function copy(release: ProjectProcessorRelease) {
    try {
      await navigator.clipboard.writeText(stepJson(release.processor));
      setFeedbackKind('success');
      setFeedback(`Copied ${release.processor.displayName} v${release.processor.version} step JSON.`);
    } catch {
      setFeedbackKind('error');
      setFeedback('Clipboard unavailable. Select the example and copy it manually.');
    }
  }

  const loading = session.isLoading || catalog.isLoading;
  const failed = session.isError || catalog.isError;
  const actions = {
    projectId, pendingKey, confirmingKey,
    onEnable: (release: ProjectProcessorRelease) => mutation.mutate({ release, enable: true }),
    onAskDisable: (release: ProjectProcessorRelease) => setConfirmingKey(releaseKey(release)),
    onCancelDisable: () => setConfirmingKey(null),
    onDisable: (release: ProjectProcessorRelease) => mutation.mutate({ release, enable: false }),
    onCopy: copy,
  };

  return (
    <div className="space-y-6">
      <section aria-label="Processor discovery" className="space-y-3 rounded-container border border-border bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
          <label className={fieldLabel}>
            Search processors
            <Input type="search" value={q} onChange={(event) => setParam('q', event.target.value)} placeholder="Name, file type, setting" />
          </label>
          <label className={fieldLabel}>
            Category
            <NativeSelect value={category} onChange={(event) => setParam('category', event.target.value)}>
              <option value="">All categories</option>
              {categories.map((value) => <option key={value} value={value}>{categoryTitle(value)}</option>)}
            </NativeSelect>
          </label>
          <label className={fieldLabel}>
            Accepted input
            <NativeSelect value={input} onChange={(event) => setParam('input', event.target.value)}>
              <option value="">Any input</option>
              {inputTypes.map((value) => <option key={value} value={value}>{typeOption(value)}</option>)}
            </NativeSelect>
          </label>
          <label className={fieldLabel}>
            Produced output
            <NativeSelect value={output} onChange={(event) => setParam('output', event.target.value)}>
              <option value="">Any output</option>
              {outputTypes.map((value) => <option key={value} value={value}>{typeOption(value)}</option>)}
            </NativeSelect>
          </label>
          <label className={fieldLabel}>
            Sort by
            <NativeSelect value={sort} onChange={(event) => setParam('sort', event.target.value === 'name' ? '' : event.target.value)}>
              {SORT_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </NativeSelect>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="mr-auto text-sm text-muted-foreground">{filtered.length} of {products.length} processors</p>
          <AppliedFilters filters={activeFilters} onRemove={(name) => setParam(name, '')} label="Applied processor filters" />
          {(activeFilters.length > 0 || sort !== 'name') && <Button type="button" size="sm" variant="ghost" onClick={reset}>Reset filters</Button>}
        </div>
      </section>

      {feedback && <ActionStatus kind={feedbackKind} message={feedback} className="rounded-container border border-border bg-card p-3" />}
      {loading && <TableSkeleton />}
      {failed && !loading && <ActionStatus kind="error" message="The project processor catalog could not be loaded. Try again once the API is available." className="rounded-container border border-block-line bg-block-subtle p-4" />}
      {!projectId && !session.isLoading && !session.isError && <EmptyState title="Select a project" description="Select a project before managing processor releases." />}
      {projectId && catalog.isSuccess && products.length === 0 && <EmptyState title="No processors yet" description="Processors appear here once a release is published." />}
      {products.length > 0 && filtered.length === 0 && (
        <EmptyState title="No processors match these filters" description="Remove a filter to see more." action={<Button type="button" onClick={reset}>Reset filters</Button>} />
      )}
      {categoriesOf(filtered).map((group) => (
        <section key={group} aria-labelledby={`category-${group}`} className="space-y-3">
          <h2 id={`category-${group}`} className="text-lg font-semibold">{categoryTitle(group)}</h2>
          <div className="space-y-3">
            {filtered.filter((product) => product.recommended.processor.category === group).map((product) => (
              <ProcessorCard key={product.recommended.processor.slug} product={product} actions={actions} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
