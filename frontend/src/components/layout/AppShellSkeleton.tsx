import { Skeleton } from '@/components/ui/skeleton';

export function AppShellSkeleton() {
  return (
    <div className="min-h-screen bg-background" aria-busy="true">
      <aside className="fixed inset-y-0 hidden w-60 border-r border-sidebar-border bg-sidebar p-3 md:block">
        <Skeleton className="mx-2 mt-2 h-8 w-32" />
        <div className="mt-6 space-y-2">
          {Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-10 w-full" />)}
        </div>
      </aside>
      <div className="md:pl-60">
        <div className="h-14 border-b border-border" />
        <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 md:px-8 md:py-8">
          <Skeleton className="h-8 w-52" />
          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-36 w-full rounded-xl" />)}
          </div>
        </main>
      </div>
      <span className="sr-only" role="status" aria-live="polite">Loading Sluice</span>
    </div>
  );
}
