import { Suspense } from 'react';
import { runListQuery } from '@/api/queries';
import { Prefetch } from '@/components/data/Prefetch';
import { ListSkeleton } from '@/components/domain/SkeletonLoader';
import { serverFetch, toSearchParams } from '@/lib/server-api';
import { RunsView } from './RunsView';

export default async function RunsPage({ searchParams }: PageProps<'/runs'>) {
  const state = toSearchParams(await searchParams);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Runs</h1>
      <Suspense fallback={<ListSkeleton />}>
        {/* The Runs form stores from and to as ISO instants, so unlike Media and Decisions this list can always be prefetched. */}
        <Prefetch queries={[runListQuery(state, serverFetch)]}>
          <RunsView />
        </Prefetch>
      </Suspense>
    </div>
  );
}
