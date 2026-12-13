import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Asset, Job } from '@/api/types';
import { RecentMedia, RecentRuns } from '@/components/domain/RecentPanels';
import { ServiceStrip } from '@/components/domain/ServiceStrip';
import { StatsBand } from '@/components/domain/StatsBand';

afterEach(cleanup);

describe('StatsBand', () => {
  it('links the counts to their lists and leaves the success rate as plain text', () => {
    render(<StatsBand figures={[
      { label: 'Media', value: '1,234', href: '/media' },
      { label: 'Failed', value: '3', href: '/runs?status=FAILED' },
      { label: 'Success rate', value: '90%' },
    ]} />);
    expect(screen.getByRole('link', { name: 'Media 1,234' }).getAttribute('href')).toBe('/media');
    expect(screen.getByRole('link', { name: 'Failed 3' }).getAttribute('href')).toBe('/runs?status=FAILED');
    expect(screen.queryByRole('link', { name: /Success rate/ })).toBeNull();
    expect(screen.getByText('90%')).toBeTruthy();
  });
});

describe('ServiceStrip', () => {
  it('uses colour only for a service that is not healthy', () => {
    render(<ServiceStrip services={[
      { name: 'API', latencyMs: 12, status: 'HEALTHY' },
      { name: 'Queue', latencyMs: 300, status: 'DEGRADED' },
      { name: 'Storage', latencyMs: 0, status: 'DOWN' },
    ]} />);
    expect(screen.getByText('Healthy').className).toContain('text-muted-foreground');
    expect(screen.getByText('Degraded').className).toContain('text-review');
    expect(screen.getByText('Down').className).toContain('text-review');
    expect(screen.getByText('12 ms')).toBeTruthy();
  });

  it('renders nothing without services', () => {
    expect(render(<ServiceStrip services={[]} />).container.firstChild).toBeNull();
  });
});

const asset = (filename: string): Asset => ({
  id: `id-${filename}`, filename, size: 2048, contentType: 'image/png', uploadStatus: 'COMPLETED', createdAt: '2026-01-01T00:00:00Z',
  parentAssetId: null, producingJobId: null, externalSubjectId: null, externalReference: null,
});
const run = (id: string): Job => ({ id, assetId: 'a', status: 'RUNNING', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' });

describe('recent panels', () => {
  it('lists media with a link, a title for long names, and a View all link', () => {
    const long = `${'very-long-name-'.repeat(8)}.png`;
    render(<RecentMedia media={[asset(long)]} />);
    const link = screen.getByRole('link', { name: long });
    expect(link.getAttribute('href')).toBe(`/media/id-${long}`);
    expect(link.getAttribute('title')).toBe(long);
    expect(link.hasAttribute('data-row-link')).toBe(true);
    expect(screen.getByRole('link', { name: 'View all' }).getAttribute('href')).toBe('/media');
    expect(screen.getByRole('columnheader', { name: 'Uploaded' })).toBeTruthy();
  });

  it('lists runs by short id with their status', () => {
    render(<RecentRuns runs={[run('0123456789abcdef')]} />);
    expect(screen.getByRole('link', { name: '01234567' }).getAttribute('href')).toBe('/runs/0123456789abcdef');
    expect(screen.getByText('Running')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View all' }).getAttribute('href')).toBe('/runs');
  });

  it('shows a plain line when empty', () => {
    render(<><RecentMedia media={[]} /><RecentRuns runs={[]} /></>);
    expect(screen.getByText('No media yet')).toBeTruthy();
    expect(screen.getByText('No runs yet')).toBeTruthy();
  });

  it('shows at most five rows', () => {
    render(<RecentMedia media={Array.from({ length: 8 }, (_, index) => asset(`f${index}.png`))} />);
    expect(screen.getAllByRole('row')).toHaveLength(6);
  });
});
