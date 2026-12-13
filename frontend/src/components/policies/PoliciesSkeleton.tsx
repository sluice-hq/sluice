import { Skeleton } from '@/components/ui/skeleton';

/** What the editor's pane shows while its code loads: the shape of the fields, the flow strip and one step. */
export function EditorSkeleton() {
  return (
    <div aria-hidden="true" className="min-w-0 space-y-5 rounded-container border border-border bg-card p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
      <Skeleton className="h-16 w-full rounded-container" />
      <Skeleton className="h-8 w-28" />
      <Skeleton className="h-40 w-full rounded-container" />
    </div>
  );
}

/** The two panes before the pipeline list has arrived. */
export function PoliciesSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]" aria-busy="true">
      <Skeleton className="h-96 w-full rounded-container" />
      <EditorSkeleton />
      <span className="sr-only" role="status" aria-live="polite">Loading</span>
    </div>
  );
}
