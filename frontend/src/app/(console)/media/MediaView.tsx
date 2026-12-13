'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { assetFiltersFrom, assetListQuery, ASSET_PAGE_SIZE, pageFrom } from '@/api/queries';
import { AppliedFilters } from '@/components/domain/AppliedFilters';
import { EmptyState } from '@/components/domain/EmptyState';
import { ListFooter } from '@/components/domain/ListFooter';
import { SavedViews } from '@/components/domain/SavedViews';
import { TableSkeleton } from '@/components/domain/SkeletonLoader';
import { StatusBadge } from '@/components/domain/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LocalTime } from '@/components/ui/local-time';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ROW_LINK_ATTRIBUTE, useRowNavigation } from '@/hooks/useRowNavigation';
import { pauseWhenHidden } from '@/lib/polling';
import { formatBytes, formatCount } from '@/lib/utils';

const STATUS_OPTIONS = [['PENDING', 'Pending'], ['COMPLETED', 'Completed']] as const;
const TYPE_OPTIONS = [['image', 'Images'], ['video', 'Videos'], ['application', 'Documents']] as const;
const labelFor = (options: ReadonlyArray<readonly [string, string]>, value: string) => options.find(([key]) => key === value)?.[1] ?? value;
const fieldLabel = 'grid gap-1.5 text-xs font-medium text-muted-foreground';

export function MediaView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [filterError, setFilterError] = useState('');
  const tableRef = useRef<HTMLDivElement>(null);
  useRowNavigation(tableRef);

  const page = pageFrom(searchParams);
  const filterQuery = searchParams.toString();
  const filters = assetFiltersFrom(searchParams);
  const hasFilters = Object.values(filters).some(Boolean);
  const { data: pageData, isLoading, error } = useQuery({
    ...assetListQuery(searchParams),
    refetchInterval: (query) => query.state.data?.content.some((asset) => asset.uploadStatus === 'PENDING') ? 3000 : false,
    ...pauseWhenHidden,
  });

  const navigate = (params: URLSearchParams) => {
    const query = params.toString();
    router.push(query ? `/media?${query}` : '/media');
  };

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const from = String(form.get('from') ?? '');
    const to = String(form.get('to') ?? '');
    if (from && to && from > to) {
      setFilterError('From date must not be after To date.');
      return;
    }
    setFilterError('');
    const params = new URLSearchParams();
    ['q', 'status', 'type', 'from', 'to', 'externalSubjectId', 'externalReference'].forEach((name) => {
      const value = String(form.get(name) ?? '').trim();
      if (value) params.set(name, value);
    });
    navigate(params);
  };

  const resetFilters = () => { setFilterError(''); router.push('/media'); };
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
  const activeFilters = [
    filters.filename ? ['q', `Filename: ${filters.filename}`] as const : null,
    filters.status ? ['status', `Status: ${labelFor(STATUS_OPTIONS, filters.status)}`] as const : null,
    filters.mediaType ? ['type', `Type: ${labelFor(TYPE_OPTIONS, filters.mediaType)}`] as const : null,
    filters.from ? ['from', `From: ${filters.from}`] as const : null,
    filters.to ? ['to', `To: ${filters.to}`] as const : null,
    filters.externalSubjectId ? ['externalSubjectId', `Subject: ${filters.externalSubjectId}`] as const : null,
    filters.externalReference ? ['externalReference', `Reference: ${filters.externalReference}`] as const : null,
  ].filter((entry) => entry !== null);

  return (
    <div className="space-y-6">
      <form key={filterQuery} onSubmit={applyFilters} className="space-y-4 rounded-container border border-border bg-card p-4" aria-label="Filter media">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className={fieldLabel}>
            Filename
            <Input name="q" defaultValue={filters.filename} placeholder="Search filenames" maxLength={255} />
          </label>
          <label className={fieldLabel}>
            Status
            <NativeSelect name="status" defaultValue={filters.status}>
              <option value="">Any status</option>
              {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </NativeSelect>
          </label>
          <label className={fieldLabel}>
            Media family
            <NativeSelect name="type" defaultValue={filters.mediaType}>
              <option value="">Any media</option>
              {TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </NativeSelect>
          </label>
          <label className={fieldLabel}>
            External subject ID
            <Input name="externalSubjectId" defaultValue={filters.externalSubjectId} placeholder="user_123" maxLength={128} />
          </label>
          <label className={fieldLabel}>
            External reference
            <Input name="externalReference" defaultValue={filters.externalReference} placeholder="avatar_2026_08" maxLength={255} />
          </label>
          <label className={fieldLabel}>
            Created from
            <Input type="date" name="from" defaultValue={filters.from} />
          </label>
          <label className={fieldLabel}>
            Created through
            <Input type="date" name="to" defaultValue={filters.to} />
          </label>
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2 xl:col-span-1">
            <Button type="submit"><Search aria-hidden="true" />Apply filters</Button>
            <Button type="button" variant="outline" onClick={resetFilters} disabled={!hasFilters}>Reset</Button>
          </div>
        </div>
        {filterError ? <p role="alert" className="text-sm text-destructive">{filterError}</p> : null}
        <AppliedFilters filters={activeFilters} onRemove={removeFilter} label="Applied media filters" />
      </form>

      <SavedViews page="media" />

      {error ? (
        <EmptyState title="Could not load media" description={error.message} action={<Button variant="outline" onClick={resetFilters}>Reset filters</Button>} />
      ) : isLoading ? (
        <TableSkeleton />
      ) : !pageData?.content?.length ? (
        <EmptyState
          title={page > 0 ? 'No media on this page' : hasFilters ? 'No media matches these filters' : 'No media found'}
          description={page > 0 ? 'Return to the first page or adjust the filters.' : hasFilters ? 'Try removing a filter or broadening your search.' : 'Media appears here after an API upload or a pipeline test.'}
          action={
            page > 0
              ? <Button variant="outline" onClick={returnToFirstPage}>Return to first page</Button>
              : hasFilters
                ? <Button variant="outline" onClick={resetFilters}>Reset filters</Button>
                : <Link href="/media/upload"><Button variant="outline">Test your first pipeline</Button></Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-container border border-border bg-card">
          <div ref={tableRef}>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-4">Filename</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Application reference</TableHead>
                  <TableHead>Uploaded</TableHead>
                  <TableHead className="pr-4">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageData.content.map((asset) => (
                  <TableRow key={asset.id} className="focus-within:bg-muted">
                    <TableCell className="w-full min-w-40 max-w-0 px-4">
                      <Link href={`/media/${asset.id}`} title={asset.filename} className="block truncate font-medium text-link hover:text-link-hover hover:underline" {...{ [ROW_LINK_ATTRIBUTE]: '' }}>{asset.filename}</Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatBytes(asset.size)}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{asset.contentType}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {asset.externalSubjectId || asset.externalReference
                        ? <><p className="font-mono text-xs">{asset.externalSubjectId ?? 'No subject'}</p><p className="mt-0.5 font-mono text-xs">{asset.externalReference ?? 'No reference'}</p></>
                        : 'Not provided'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground"><LocalTime value={asset.createdAt} /></TableCell>
                    <TableCell className="pr-4"><StatusBadge status={asset.uploadStatus} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ListFooter
            summary={`Showing ${formatCount(page * ASSET_PAGE_SIZE + 1)}-${formatCount(page * ASSET_PAGE_SIZE + pageData.numberOfElements)} of ${formatCount(pageData.totalElements)} media`}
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
