import { Suspense } from 'react';
import { projectProcessorReleasesQuery } from '@/api/queries';
import { Prefetch } from '@/components/data/Prefetch';
import { ListSkeleton } from '@/components/domain/SkeletonLoader';
import { ProcessorsView } from '@/components/processors/ProcessorsView';
import { serverFetch } from '@/lib/server-api';
import { serverSession } from '@/lib/session-data';

// The releases belong to the selected project, which only the session knows. Without it the browser fetches them.
async function ProcessorsData() {
  const projectId = await serverSession().then((session) => session.selectedProjectId, () => undefined);
  return (
    <Prefetch queries={projectId ? [projectProcessorReleasesQuery(projectId, serverFetch)] : []}>
      <ProcessorsView />
    </Prefetch>
  );
}

export default function ProcessorsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Processors</h1>
      <Suspense fallback={<ListSkeleton />}>
        <ProcessorsData />
      </Suspense>
    </div>
  );
}
