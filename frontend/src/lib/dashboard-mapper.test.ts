import { describe, expect, it } from 'vitest';
import type { Asset, DashboardOverview, Job } from '@/api/types';
import { mapDashboardOverview } from '@/lib/dashboard-mapper';

const asset: Asset = {
  id: 'asset-1', filename: 'a.png', size: 10, contentType: 'image/png', uploadStatus: 'COMPLETED',
  createdAt: '2026-01-01T00:00:00Z', parentAssetId: null, producingJobId: null,
  externalSubjectId: null, externalReference: null,
};
const job: Job = { id: 'job-1', assetId: 'asset-1', status: 'COMPLETED', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };

function overview(overrides: Partial<DashboardOverview> = {}): DashboardOverview {
  return {
    totalAssets: 1234, totalJobs: 20, runningJobs: 2, queuedJobs: 3, completedJobs: 9, failedJobs: 1,
    recentAssets: [asset], recentJobs: [job],
    systemHealth: [{ name: 'API', latencyMs: 12, status: 'HEALTHY' }],
    ...overrides,
  };
}

describe('mapDashboardOverview', () => {
  it('maps the counters to the five KPI cards with their fixed titles and descriptions', () => {
    const { kpis } = mapDashboardOverview(overview());
    expect(kpis.assets).toEqual({ title: 'Assets', value: (1234).toLocaleString(), description: 'Stored in this project' });
    expect(kpis.jobsRunning).toEqual({ title: 'Jobs Running', value: '2', description: 'Currently processing' });
    expect(kpis.successRate).toEqual({ title: 'Success Rate', value: '90%', description: 'Across terminal runs' });
    expect(kpis.queueDepth).toEqual({ title: 'Queue Depth', value: '3', description: 'Queued or waiting to retry' });
    // The view-model key is "failedToday" but the card says "Failed Runs" and counts every failure in the project.
    expect(kpis.failedToday).toEqual({ title: 'Failed Runs', value: '1', description: 'Across this project' });
  });

  it('passes the recent lists and the health services through unchanged', () => {
    const dto = overview();
    const mapped = mapDashboardOverview(dto);
    expect(mapped.recentAssets).toBe(dto.recentAssets);
    expect(mapped.recentJobs).toBe(dto.recentJobs);
    expect(mapped.systemHealth).toBe(dto.systemHealth);
  });

  it('falls back to empty lists when the API omits them', () => {
    const dto = overview({
      recentAssets: undefined as unknown as Asset[],
      recentJobs: undefined as unknown as Job[],
      systemHealth: undefined as unknown as DashboardOverview['systemHealth'],
    });
    const mapped = mapDashboardOverview(dto);
    expect(mapped.recentAssets).toEqual([]);
    expect(mapped.recentJobs).toEqual([]);
    expect(mapped.systemHealth).toEqual([]);
  });

  it('shows zero for empty counters', () => {
    const { kpis } = mapDashboardOverview(overview({ totalAssets: 0, runningJobs: 0, queuedJobs: 0, failedJobs: 0, completedJobs: 0 }));
    expect(kpis.assets.value).toBe('0');
    expect(kpis.jobsRunning.value).toBe('0');
    expect(kpis.queueDepth.value).toBe('0');
    expect(kpis.failedToday.value).toBe('0');
  });

  it('reports a 0% success rate when no run has finished (not 100%, not NaN)', () => {
    expect(mapDashboardOverview(overview({ completedJobs: 0, failedJobs: 0 })).kpis.successRate.value).toBe('0%');
  });

  it('rounds the success rate to a whole percent over completed and failed runs only', () => {
    const rate = (completedJobs: number, failedJobs: number) =>
      mapDashboardOverview(overview({ completedJobs, failedJobs, runningJobs: 50, queuedJobs: 50 })).kpis.successRate.value;
    expect(rate(1, 2)).toBe('33%');
    expect(rate(2, 1)).toBe('67%');
    expect(rate(5, 0)).toBe('100%');
    expect(rate(0, 5)).toBe('0%');
    expect(rate(1, 199)).toBe('1%'); // 0.5% rounds up
  });

  it('shows a dash, never "NaN%", when a count is missing', () => {
    const rate = (dto: Partial<DashboardOverview>) => mapDashboardOverview(overview(dto)).kpis.successRate.value;
    expect(rate({ completedJobs: undefined as unknown as number })).toBe('\u2014');
    expect(rate({ failedJobs: undefined as unknown as number })).toBe('\u2014');
    expect(rate({ completedJobs: null as unknown as number, failedJobs: 4 })).toBe('\u2014');
    expect(rate({ completedJobs: Number.NaN })).toBe('\u2014');
  });

  it('never renders "NaN" in any card, whatever the API leaves out', () => {
    const empty = mapDashboardOverview({} as DashboardOverview);
    const values = Object.values(empty.kpis).map((kpi) => kpi.value);
    expect(values.join(' ')).not.toContain('NaN');
    expect(empty.kpis.successRate.value).toBe('\u2014');
  });

  it('treats a negative terminal total like zero rather than dividing by it', () => {
    expect(mapDashboardOverview(overview({ completedJobs: -3, failedJobs: 3 })).kpis.successRate.value).toBe('0%');
  });

  it('shows a missing plain counter as 0', () => {
    const dto = overview({ totalAssets: undefined as unknown as number, runningJobs: undefined as unknown as number });
    const { kpis } = mapDashboardOverview(dto);
    expect(kpis.assets.value).toBe('0');
    expect(kpis.jobsRunning.value).toBe('0');
  });

  it('does not use totalJobs for any card', () => {
    const a = mapDashboardOverview(overview({ totalJobs: 1 }));
    const b = mapDashboardOverview(overview({ totalJobs: 9999 }));
    expect(a).toEqual(b);
  });
});
