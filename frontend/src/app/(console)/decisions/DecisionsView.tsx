'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { DECISION_PAGE_SIZE, decisionFiltersFrom, decisionListQuery, pageFrom } from '@/api/queries';
import { AppliedFilters } from '@/components/domain/AppliedFilters';
import { EmptyState } from '@/components/domain/EmptyState';
import { ListFooter } from '@/components/domain/ListFooter';
import { SavedViews } from '@/components/domain/SavedViews';
import { TableSkeleton } from '@/components/domain/SkeletonLoader';
import { StatusBadge, statusLabel } from '@/components/domain/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LocalTime } from '@/components/ui/local-time';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ROW_LINK_ATTRIBUTE, useRowNavigation } from '@/hooks/useRowNavigation';
import { formatCount } from '@/lib/utils';

const DECISIONS = ['ALLOW', 'REVIEW', 'BLOCK'];
const fieldLabel = 'grid gap-1.5 text-xs font-medium text-muted-foreground';

export function DecisionsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [filterError, setFilterError] = useState('');
  const tableRef = useRef<HTMLDivElement>(null);
  useRowNavigation(tableRef);

  const page = pageFrom(searchParams);
  const filterQuery = searchParams.toString();
  const filters = decisionFiltersFrom(searchParams);
  const hasFilters = Object.values(filters).some(Boolean);
  const hasQueryState = hasFilters || page > 0;
  const { data: pageData, isLoading, error } = useQuery(decisionListQuery(searchParams));

  const navigate = (params: URLSearchParams) => {
    setFilterError('');
    const query = params.toString();
    router.push(query ? `/decisions?${query}` : '/decisions');
  };

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const rawFrom = String(form.get('from') ?? '');
    const rawTo = String(form.get('to') ?? '');
    if (rawFrom && rawTo && rawFrom > rawTo) {
      setFilterError('Created from must not be after Created through.');
      return;
    }
    setFilterError('');
    const params = new URLSearchParams();
    const decision = String(form.get('decision') ?? '').trim();
    const pipeline = String(form.get('pipeline') ?? '').trim();
    if (decision) params.set('decision', decision);
    if (pipeline) params.set('pipeline', pipeline);
    if (rawFrom) params.set('from', rawFrom);
    if (rawTo) params.set('to', rawTo);
    navigate(params);
  };

  const resetFilters = () => { setFilterError(''); router.push('/decisions'); };
  const removeFilter = (name: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete(name);
    params.delete('page');
    navigate(params);
  };
  const returnToFirstPage = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('page');
    navigate(params);
  };
  const goToPage = (nextPage: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('page', String(nextPage));
    navigate(params);
  };
  const runHref = (runId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('returnTo', 'decisions');
    return `/runs/${runId}?${params.toString()}`;
  };
  const activeFilters = [
    filters.decision ? ['decision', `Decision: ${statusLabel(filters.decision)}`] as const : null,
    filters.pipeline ? ['pipeline', `Pipeline: ${filters.pipeline}`] as const : null,
    filters.from ? ['from', `From: ${filters.from}`] as const : null,
    filters.to ? ['to', `Through: ${filters.to}`] as const : null,
  ].filter((entry) => entry !== null);

  return (
    <div className="space-y-6">
      <form key={filterQuery} onSubmit={applyFilters} className="space-y-4 rounded-container border border-border bg-card p-4" aria-label="Filter decisions">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          <div className="grid gap-1.5">
            <label htmlFor="decision-filter" className="block text-xs font-medium text-muted-foreground">Decision</label>
            <NativeSelect id="decision-filter" name="decision" defaultValue={filters.decision}>
              <option value="">Any decision</option>
              {DECISIONS.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
            </NativeSelect>
          </div>
          <label className={fieldLabel}>
            Pipeline slug
            <Input name="pipeline" defaultValue={filters.pipeline} placeholder="product-images" maxLength={100} />
          </label>
          <label className={fieldLabel}>
            Created from
            <Input type="date" name="from" defaultValue={filters.from} />
          </label>
          <label className={fieldLabel}>
            Created through
            <Input type="date" name="to" defaultValue={filters.to} />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <Button type="submit"><Search aria-hidden="true" />Apply filters</Button>
            <Button type="button" variant="outline" onClick={resetFilters} disabled={!hasQueryState}>Reset</Button>
          </div>
        </div>
        {filterError ? <p role="alert" className="text-sm text-destructive">{filterError}</p> : null}
        <AppliedFilters filters={activeFilters} onRemove={removeFilter} label="Applied decision filters" />
      </form>

      <SavedViews page="decisions" />

      {error ? (
        <EmptyState title="Could not load decisions" description={error.message} action={<Button variant="outline" onClick={resetFilters}>Reset filters</Button>} />
      ) : isLoading ? (
        <TableSkeleton />
      ) : !pageData?.content.length ? (
        <EmptyState
          title={page > 0 ? 'No decisions on this page' : hasFilters ? 'No decisions match these filters' : 'No decisions yet'}
          description={page > 0 ? 'Return to the first page or adjust the filters.' : hasFilters ? 'Try removing a filter or broadening the created-date range.' : 'Decisions appear after a run of a pipeline that includes governance.content-safety.'}
          action={page > 0
            ? <Button variant="outline" onClick={returnToFirstPage}>Return to first page</Button>
            : hasFilters ? <Button variant="outline" onClick={resetFilters}>Reset filters</Button> : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-container border border-border bg-card">
          <div ref={tableRef}>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-4">Run</TableHead>
                  <TableHead>Pipeline</TableHead>
                  <TableHead>Decision</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead className="pr-4">Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageData.content.map((run) => (
                  <TableRow key={run.id} className="focus-within:bg-muted">
                    <TableCell className="px-4 font-mono text-xs">
                      <Link className="text-link hover:text-link-hover hover:underline" href={runHref(run.id)} {...{ [ROW_LINK_ATTRIBUTE]: '' }}>{run.id}</Link>
                    </TableCell>
                    <TableCell>{run.pipeline ? <>{run.pipeline.slug} <span className="font-mono text-xs text-muted-foreground">v{run.pipeline.version}</span></> : 'Not available'}</TableCell>
                    <TableCell>{run.governance ? <StatusBadge status={run.governance.decision} /> : 'Not available'}</TableCell>
                    <TableCell>{run.governance?.provider ?? 'Not available'}</TableCell>
                    <TableCell className="pr-4 whitespace-nowrap text-muted-foreground"><LocalTime value={run.createdAt} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ListFooter
            summary={`Showing ${formatCount(page * DECISION_PAGE_SIZE + 1)}-${formatCount(page * DECISION_PAGE_SIZE + pageData.numberOfElements)} of ${formatCount(pageData.totalElements)} decisions`}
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
