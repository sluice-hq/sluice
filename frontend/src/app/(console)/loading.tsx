import { TableSkeleton } from '@/components/domain/SkeletonLoader';

export default function ConsoleLoading() {
  return (
    <div className="space-y-6" aria-busy="true">
      <TableSkeleton />
      <span className="sr-only" role="status" aria-live="polite">Loading</span>
    </div>
  );
}
