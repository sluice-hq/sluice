import { Suspense } from 'react';
import { decisionListQuery, needsBrowserTimeZone } from '@/api/queries';
import { Prefetch } from '@/components/data/Prefetch';
import { ListSkeleton } from '@/components/domain/SkeletonLoader';
import { serverFetch, toSearchParams } from '@/lib/server-api';
import { DecisionsView } from './DecisionsView';

export default async function DecisionsPage({ searchParams }: PageProps<'/decisions'>) {
  const state = toSearchParams(await searchParams);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Decisions</h1>
      <Suspense fallback={<ListSkeleton />}>
        {/* Day filters become instants in the browser's time zone, which the server does not know, so those load in the browser. */}
        <Prefetch queries={needsBrowserTimeZone(state) ? [] : [decisionListQuery(state, serverFetch)]}>
          <DecisionsView />
        </Prefetch>
      </Suspense>
    </div>
  );
}
