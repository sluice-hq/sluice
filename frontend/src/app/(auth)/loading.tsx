import { Skeleton } from '@/components/ui/skeleton';

export default function AuthLoading() {
  return (
    <main className="grid min-h-screen place-items-center bg-background p-6" aria-busy="true">
      <div className="w-full max-w-md space-y-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-64 max-w-full" />
        <Skeleton className="mt-8 h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
      <span className="sr-only" role="status" aria-live="polite">Loading</span>
    </main>
  );
}
