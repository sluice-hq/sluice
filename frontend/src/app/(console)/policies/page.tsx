import { Suspense } from 'react';
import { pipelineListQuery } from '@/api/queries';
import { Prefetch } from '@/components/data/Prefetch';
import { PoliciesSkeleton } from '@/components/policies/PoliciesSkeleton';
import { PoliciesView } from '@/components/policies/PoliciesView';
import { serverFetch } from '@/lib/server-api';

export default function PoliciesPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Policies</h1>
      <Suspense fallback={<PoliciesSkeleton />}>
        <Prefetch queries={[pipelineListQuery(serverFetch)]}>
          <PoliciesView />
        </Prefetch>
      </Suspense>
    </div>
  );
}
