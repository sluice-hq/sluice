'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, type FormEvent } from 'react';
import { pageFrom, runFiltersFrom, runListQuery, RUN_PAGE_SIZE } from '@/api/queries';
import type { RunDetails } from '@/api/types';
import { EmptyState } from '@/components/domain/EmptyState';
import { ListFooter } from '@/components/domain/ListFooter';
import { SavedViews } from '@/components/domain/SavedViews';
import { TableSkeleton } from '@/components/domain/SkeletonLoader';
import { StatusBadge, statusLabel } from '@/components/domain/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LocalTime, useHydrated } from '@/components/ui/local-time';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ROW_LINK_ATTRIBUTE, useRowNavigation } from '@/hooks/useRowNavigation';
import { pauseWhenHidden } from '@/lib/polling';
import { formatBytes, formatCount, formatDuration } from '@/lib/utils';

const RUN_STATUSES = ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'REVIEW_REQUIRED', 'RETRY_WAIT'];
const terminalStatuses = new Set(['COMPLETED', 'FAILED', 'REVIEW_REQUIRED']);
const fieldLabel = 'grid gap-1.5 text-xs font-medium text-muted-foreground';

function toDateTimeLocalValue(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const part = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
}

function terminalSummary(run: RunDetails): string {
  if (run.error) return `${run.error.code}: ${run.error.message}`;
  const facts = [
    run.metrics.processingMs == null ? null : formatDuration(run.metrics.processingMs),
    run.metrics.bytesSaved == null ? null : `Saved ${formatBytes(run.metrics.bytesSaved)}`,
    run.metrics.compressionRatio == null ? null : `Output ${(run.metrics.compressionRatio * 100).toFixed(1)}% of input`,
  ].filter((fact): fact is string => fact != null);
  return facts.length ? facts.join(', ') : terminalStatuses.has(run.status) ? 'Not available' : 'In progress';
}

export function RunsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tableRef = useRef<HTMLDivElement>(null);
  useRowNavigation(tableRef);
  // The from and to fields show local time, which the server cannot know. They stay empty until the browser has hydrated.
  const hydrated = useHydrated();

  const page = pageFrom(searchParams);
  const filterQuery = searchParams.toString();
  const filters = runFiltersFrom(searchParams);
  const hasFilters = Object.values(filters).some(Boolean);
  const { data: pageData, isLoading, error } = useQuery({
    ...runListQuery(searchParams),
    refetchInterval: (query) => query.state.data?.content.some((run) => !terminalStatuses.has(run.status)) ? 2000 : false,
    ...pauseWhenHidden,
  });

  const updateFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    ['status', 'pipeline', 'from', 'to'].forEach((key) => {
      const value = String(form.get(key) ?? '').trim();
      if (value) params.set(key, key === 'from' || key === 'to' ? new Date(value).toISOString() : value);
    });
    const query = params.toString();
    router.push(query ? `/runs?${query}` : '/runs');
  };
  const resetFilters = () => router.push('/runs');
  const returnToFirstPage = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('page');
    const query = params.toString();
    router.push(query ? `/runs?${query}` : '/runs');
  };
  const goToPage = (nextPage: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('page', String(nextPage));
    router.push(`/runs?${params.toString()}`);
  };

  return (
    <div className="space-y-6">
      <form key={filterQuery} onSubmit={updateFilters} className="grid gap-3 rounded-container border border-border bg-card p-4 sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto]" aria-label="Filter runs">
        <label className={fieldLabel}>
          Status
          <NativeSelect name="status" aria-label="Status" defaultValue={filters.status}>
            <option value="">Any status</option>
            {RUN_STATUSES.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
          </NativeSelect>
        </label>
        <label className={fieldLabel}>
          Pipeline slug
          <Input name="pipeline" aria-label="Pipeline slug" defaultValue={filters.pipeline} placeholder="product-images" />
        </label>
        <label className={fieldLabel}>
          From
          <Input key={hydrated ? 'local' : 'server'} type="datetime-local" name="from" aria-label="From" defaultValue={hydrated && filters.from ? toDateTimeLocalValue(filters.from) : ''} />
        </label>
        <label className={fieldLabel}>
          To
          <Input key={hydrated ? 'local' : 'server'} type="datetime-local" name="to" aria-label="To" defaultValue={hydrated && filters.to ? toDateTimeLocalValue(filters.to) : ''} />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <Button type="submit">Apply</Button>
          <Button type="button" variant="outline" onClick={resetFilters} disabled={!hasFilters && page === 0}>Reset</Button>
        </div>
      </form>

      <SavedViews page="runs" />

      {error ? (
        <EmptyState title="Could not load runs" description={error.message} action={<Button variant="outline" onClick={resetFilters}>Reset filters</Button>} />
      ) : isLoading ? (
        <TableSkeleton />
      ) : !pageData?.content?.length ? (
        <EmptyState
          title={page > 0 ? 'No runs on this page' : hasFilters ? 'No runs match these filters' : 'No runs found'}
          description={page > 0 ? 'Return to the first page or adjust the filters.' : hasFilters ? 'Try broadening the filters or reset them.' : 'Runs appear after an API upload or a pipeline test.'}
          action={page > 0
            ? <Button variant="outline" onClick={returnToFirstPage}>Return to first page</Button>
            : hasFilters ? <Button variant="outline" onClick={resetFilters}>Reset filters</Button> : <Link href="/media/upload"><Button variant="outline">Upload media</Button></Link>}
        />
      ) : (
        <div className="overflow-hidden rounded-container border border-border bg-card">
          <div ref={tableRef}>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-4">Pipeline</TableHead>
                  <TableHead>Input media</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Terminal summary</TableHead>
                  <TableHead className="pr-4">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageData.content.map((run) => (
                  <TableRow key={run.id} className="focus-within:bg-muted">
                    <TableCell className="px-4">
                      <Link
                        href={filterQuery ? `/runs/${run.id}?${filterQuery}` : `/runs/${run.id}`}
                        className="font-medium text-link hover:text-link-hover hover:underline"
                        {...{ [ROW_LINK_ATTRIBUTE]: '' }}
                      >
                        {run.pipeline?.slug ?? 'Not available'} <span className="font-mono text-xs text-muted-foreground">{run.pipeline?.version != null ? `v${run.pipeline.version}` : 'Not available'}</span>
                      </Link>
                      <p className="mt-0.5 whitespace-nowrap font-mono text-xs text-muted-foreground">{run.id}</p>
                    </TableCell>
                    <TableCell className="max-w-44 font-mono text-xs">
                      {run.inputAssetId
                        ? <Link href={`/media/${run.inputAssetId}`} title={run.inputAssetId} className="block truncate text-muted-foreground hover:text-link hover:underline">{run.inputAssetId}</Link>
                        : <span className="text-muted-foreground">Not available</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground"><LocalTime value={run.createdAt} /></TableCell>
                    <TableCell className="min-w-48 max-w-sm text-muted-foreground">{terminalSummary(run)}</TableCell>
                    <TableCell className="pr-4"><StatusBadge status={run.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ListFooter
            summary={`Showing ${formatCount(page * RUN_PAGE_SIZE + 1)}-${formatCount(page * RUN_PAGE_SIZE + pageData.numberOfElements)} of ${formatCount(pageData.totalElements)} runs`}
            first={pageData.first}
            last={pageData.last}
            onPrevious={() => goToPage(page - 1)}
            onNext={() => goToPage(page + 1)}
          />
        </div>
      )}
    </div>
  );
}
