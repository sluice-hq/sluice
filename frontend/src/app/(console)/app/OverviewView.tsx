'use client';

import { useRef } from 'react';
import { EmptyState } from '@/components/domain/EmptyState';
import { OnboardingChecklist } from '@/components/domain/OnboardingChecklist';
import { RecentMedia, RecentRuns } from '@/components/domain/RecentPanels';
import { OverviewSkeleton } from '@/components/domain/SkeletonLoader';
import { ServiceStrip } from '@/components/domain/ServiceStrip';
import { StatsBand } from '@/components/domain/StatsBand';
import { useDashboardOverview } from '@/hooks/useDashboardOverview';
import { useRowNavigation } from '@/hooks/useRowNavigation';
import { mapDashboardOverview } from '@/lib/dashboard-mapper';

export function OverviewView() {
  const { data, isLoading, error } = useDashboardOverview();
  const panels = useRef<HTMLDivElement>(null);
  // One listener for both panels, so J and K continue from the last media row into the first run row.
  useRowNavigation(panels);

  if (error) {
    return <EmptyState title="Could not load the dashboard" description="The API did not answer. Check that it is running, then reload." />;
  }
  const dashboard = data ? mapDashboardOverview(data) : null;

  return (
    <div className="space-y-6">
      <OnboardingChecklist />
      {isLoading || !dashboard ? <OverviewSkeleton /> : (
        <>
          <StatsBand figures={Object.values(dashboard.stats)} />
          <div ref={panels} className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <RecentMedia media={dashboard.recentMedia} />
            <RecentRuns runs={dashboard.recentRuns} />
          </div>
          <ServiceStrip services={dashboard.systemHealth} />
        </>
      )}
    </div>
  );
}
