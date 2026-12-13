import { Asset, DashboardOverview, Job } from '@/api/types';
import { formatCount } from '@/lib/utils';

// --- View Models ---

/** One figure in the overview's stats band. A figure with an href links to the list it counts. */
export interface StatFigure {
  label: string;
  value: string;
  href?: string;
}

export interface PlatformService {
  name: string;
  latencyMs: number;
  status: 'HEALTHY' | 'DEGRADED' | 'DOWN';
}

export interface DashboardOverviewViewModel {
  stats: {
    media: StatFigure;
    running: StatFigure;
    queued: StatFigure;
    successRate: StatFigure;
    failed: StatFigure;
  };
  systemHealth: PlatformService[];
  recentMedia: Asset[];
  recentRuns: Job[];
}

// --- Mapper ---

export function mapDashboardOverview(dto: DashboardOverview): DashboardOverviewViewModel {
  return {
    stats: {
      media: { label: 'Media', value: formatCount(dto.totalAssets ?? 0), href: '/media' },
      running: { label: 'Running', value: formatCount(dto.runningJobs ?? 0), href: '/runs?status=RUNNING' },
      // "Queued" counts runs that are queued or waiting to retry; the list filter takes one status, so it opens QUEUED.
      queued: { label: 'Queued', value: formatCount(dto.queuedJobs ?? 0), href: '/runs?status=QUEUED' },
      successRate: { label: 'Success rate', value: successRate(dto.completedJobs, dto.failedJobs) },
      failed: { label: 'Failed', value: formatCount(dto.failedJobs ?? 0), href: '/runs?status=FAILED' },
    },
    systemHealth: dto.systemHealth || [],
    recentMedia: dto.recentAssets || [],
    recentRuns: dto.recentJobs || [],
  };
}

const MISSING = '—';

// "0%" when no run has finished yet; an em dash when the API left out a count, so a gap never shows as "NaN%".
function successRate(completed: number | undefined, failed: number | undefined): string {
  if (!Number.isFinite(completed) || !Number.isFinite(failed)) return MISSING;
  const terminal = completed! + failed!;
  return terminal <= 0 ? '0%' : `${Math.round((completed! / terminal) * 100)}%`;
}
