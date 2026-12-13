import { Skeleton } from '@/components/ui/skeleton';

export function StatsBandSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-container border border-border bg-border sm:grid-cols-5" aria-hidden="true">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="bg-card px-5 py-4 last:col-span-2 sm:last:col-span-1">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="mt-3 h-9 w-20" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton() {
  return (
    <div className="space-y-3 rounded-container border border-border bg-card p-4" aria-hidden="true">
      <Skeleton className="h-6 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

/** What a list page shows while its data streams in: the filter bar's footprint, then a table. */
export function ListSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <Skeleton className="h-36 w-full rounded-container" />
      <TableSkeleton />
      <span className="sr-only" role="status" aria-live="polite">Loading</span>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <StatsBandSkeleton />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <TableSkeleton />
        <TableSkeleton />
      </div>
      <span className="sr-only" role="status" aria-live="polite">Loading</span>
    </div>
  );
}

export function AssetDetailsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center space-x-4">
        <Skeleton className="size-12 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
      <Skeleton className="h-[400px] w-full rounded-container" />
    </div>
  );
}
