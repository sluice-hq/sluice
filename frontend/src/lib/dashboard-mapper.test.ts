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
  it('maps the counters to the five stats with their labels and the list each one opens', () => {
    const { stats } = mapDashboardOverview(overview());
    expect(stats.media).toEqual({ label: 'Media', value: '1,234', href: '/media' });
    expect(stats.running).toEqual({ label: 'Running', value: '2', href: '/runs?status=RUNNING' });
    // Queued adds QUEUED and RETRY_WAIT, which no single status filter lists, so it does not link.
    expect(stats.queued).toEqual({ label: 'Queued', value: '3' });
    expect(stats.queued).not.toHaveProperty('href');
    // The success rate is a ratio, so there is no list behind it.
    expect(stats.successRate).toEqual({ label: 'Success rate', value: '90%' });
    expect(stats.failed).toEqual({ label: 'Failed', value: '1', href: '/runs?status=FAILED' });
  });

  it('groups thousands in every count, the same on the server and in the browser', () => {
    const { stats } = mapDashboardOverview(overview({ runningJobs: 12_345, queuedJobs: 1_000, failedJobs: 4_567_890 }));
    expect(stats.running.value).toBe('12,345');
    expect(stats.queued.value).toBe('1,000');
    expect(stats.failed.value).toBe('4,567,890');
  });

  it('keeps the old names out of the labels', () => {
    const labels = Object.values(mapDashboardOverview(overview()).stats).map((stat) => stat.label).join(' ');
    expect(labels).not.toMatch(/asset|job/i);
  });

  it('passes the recent lists and the health services through unchanged', () => {
    const dto = overview();
    const mapped = mapDashboardOverview(dto);
    expect(mapped.recentMedia).toBe(dto.recentAssets);
    expect(mapped.recentRuns).toBe(dto.recentJobs);
    expect(mapped.systemHealth).toBe(dto.systemHealth);
  });

  it('falls back to empty lists when the API omits them', () => {
    const dto = overview({
      recentAssets: undefined as unknown as Asset[],
      recentJobs: undefined as unknown as Job[],
      systemHealth: undefined as unknown as DashboardOverview['systemHealth'],
    });
    const mapped = mapDashboardOverview(dto);
    expect(mapped.recentMedia).toEqual([]);
    expect(mapped.recentRuns).toEqual([]);
    expect(mapped.systemHealth).toEqual([]);
  });

  it('shows zero for empty counters', () => {
    const { stats } = mapDashboardOverview(overview({ totalAssets: 0, runningJobs: 0, queuedJobs: 0, failedJobs: 0, completedJobs: 0 }));
    expect(stats.media.value).toBe('0');
    expect(stats.running.value).toBe('0');
    expect(stats.queued.value).toBe('0');
    expect(stats.failed.value).toBe('0');
  });

  it('reports a 0% success rate when no run has finished (not 100%, not NaN)', () => {
    expect(mapDashboardOverview(overview({ completedJobs: 0, failedJobs: 0 })).stats.successRate.value).toBe('0%');
  });

  it('rounds the success rate to a whole percent over completed and failed runs only', () => {
    const rate = (completedJobs: number, failedJobs: number) =>
      mapDashboardOverview(overview({ completedJobs, failedJobs, runningJobs: 50, queuedJobs: 50 })).stats.successRate.value;
    expect(rate(1, 2)).toBe('33%');
    expect(rate(2, 1)).toBe('67%');
    expect(rate(5, 0)).toBe('100%');
    expect(rate(0, 5)).toBe('0%');
    expect(rate(1, 199)).toBe('1%'); // 0.5% rounds up
  });

  it('shows a dash, never "NaN%", when a count is missing', () => {
    const rate = (dto: Partial<DashboardOverview>) => mapDashboardOverview(overview(dto)).stats.successRate.value;
    expect(rate({ completedJobs: undefined as unknown as number })).toBe('\u2014');
    expect(rate({ failedJobs: undefined as unknown as number })).toBe('\u2014');
    expect(rate({ completedJobs: null as unknown as number, failedJobs: 4 })).toBe('\u2014');
    expect(rate({ completedJobs: Number.NaN })).toBe('\u2014');
  });

  it('never renders "NaN" in any stat, whatever the API leaves out', () => {
    const empty = mapDashboardOverview({} as DashboardOverview);
    const values = Object.values(empty.stats).map((stat) => stat.value);
    expect(values.join(' ')).not.toContain('NaN');
    expect(empty.stats.successRate.value).toBe('\u2014');
  });

  it('treats a negative terminal total like zero rather than dividing by it', () => {
    expect(mapDashboardOverview(overview({ completedJobs: -3, failedJobs: 3 })).stats.successRate.value).toBe('0%');
  });

  it('shows a missing plain counter as 0', () => {
    const dto = overview({ totalAssets: undefined as unknown as number, runningJobs: undefined as unknown as number });
    const { stats } = mapDashboardOverview(dto);
    expect(stats.media.value).toBe('0');
    expect(stats.running.value).toBe('0');
  });

  it('does not use totalJobs for any card', () => {
    const a = mapDashboardOverview(overview({ totalJobs: 1 }));
    const b = mapDashboardOverview(overview({ totalJobs: 9999 }));
    expect(a).toEqual(b);
  });
});
