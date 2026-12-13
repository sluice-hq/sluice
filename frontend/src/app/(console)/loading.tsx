import { MetricsSkeleton, TableSkeleton } from '@/components/domain/SkeletonLoader';

export default function ConsoleLoading() {
  return (
    <div className="space-y-8" aria-busy="true">
      <MetricsSkeleton />
      <TableSkeleton />
      <span className="sr-only" role="status" aria-live="polite">Loading</span>
    </div>
  );
}
