import { Suspense } from 'react';
import { dashboardQuery } from '@/api/queries';
import { Prefetch } from '@/components/data/Prefetch';
import { OverviewSkeleton } from '@/components/domain/SkeletonLoader';
import { serverFetch } from '@/lib/server-api';
import { OverviewView } from './OverviewView';

export default function OverviewPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Overview</h1>
      <Suspense fallback={<OverviewSkeleton />}>
        <Prefetch queries={[dashboardQuery(serverFetch)]}>
          <OverviewView />
        </Prefetch>
      </Suspense>
    </div>
  );
}
