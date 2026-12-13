import { queryOptions } from '@tanstack/react-query';
import { fetchApi } from './client';
import { assetsPath, type AssetFilters } from './assets';
import { governanceRunsPath, runsPath, type GovernanceRunFilters, type RunFilters } from './runs';
import type { PipelineSummary } from './pipelines';
import type { ProjectProcessorRelease } from './processors';
import type { Asset, DashboardOverview, Page, RunDetails } from './types';

/**
 * Query definitions shared by the browser and the server. A console page prefetches a query on the server
 * (see components/data/Prefetch) and the browser picks it up under the same key, so the first view arrives with
 * its data and TanStack Query keeps it fresh from there. The server passes its own fetcher, because the browser
 * one calls the relative /api/backend proxy.
 */
export type Fetcher = <T>(endpoint: string) => Promise<T>;

const browserFetch: Fetcher = (endpoint) => fetchApi(endpoint);

/** Where a list page reads its state: the URL query, from useSearchParams in the browser or searchParams on the server. */
export type QueryState = Pick<URLSearchParams, 'get' | 'toString'>;

export const ASSET_PAGE_SIZE = 20;
export const RUN_PAGE_SIZE = 20;
export const DECISION_PAGE_SIZE = 20;

export function pageFrom(state: QueryState): number {
  const requested = Number(state.get('page') ?? '0');
  return Number.isSafeInteger(requested) && requested >= 0 ? requested : 0;
}

/**
 * Date filters on Media and Decisions are calendar days, turned into instants in the browser's time zone. The
 * server does not know that zone, so it must not prefetch those lists; the browser fetches them as before.
 */
export function needsBrowserTimeZone(state: QueryState): boolean {
  return Boolean(state.get('from') || state.get('to'));
}

export function dashboardQuery(fetcher: Fetcher = browserFetch) {
  return queryOptions({
    queryKey: ['dashboard'],
    queryFn: () => fetcher<DashboardOverview>('/dashboard'),
  });
}

export function assetFiltersFrom(state: QueryState): AssetFilters {
  return {
    filename: state.get('q') ?? '',
    status: state.get('status') ?? '',
    mediaType: state.get('type') ?? '',
    from: state.get('from') ?? '',
    to: state.get('to') ?? '',
    externalSubjectId: state.get('externalSubjectId') ?? '',
    externalReference: state.get('externalReference') ?? '',
  };
}

export function assetListQuery(state: QueryState, fetcher: Fetcher = browserFetch) {
  const page = pageFrom(state);
  const filters = assetFiltersFrom(state);
  return queryOptions({
    queryKey: ['assets', page, ASSET_PAGE_SIZE, state.toString()],
    queryFn: () => fetcher<Page<Asset>>(assetsPath(page, ASSET_PAGE_SIZE, filters)),
  });
}

export function runFiltersFrom(state: QueryState): RunFilters {
  // The Runs form stores from/to as ISO instants already, so this list is safe to prefetch on the server.
  return {
    status: state.get('status') ?? '',
    pipeline: state.get('pipeline') ?? '',
    from: state.get('from') ?? '',
    to: state.get('to') ?? '',
  };
}

export function runListQuery(state: QueryState, fetcher: Fetcher = browserFetch) {
  const page = pageFrom(state);
  const filters = runFiltersFrom(state);
  return queryOptions({
    queryKey: ['runs', page, RUN_PAGE_SIZE, state.toString()],
    queryFn: () => fetcher<Page<RunDetails>>(runsPath(page, RUN_PAGE_SIZE, filters)),
  });
}

export function decisionFiltersFrom(state: QueryState): GovernanceRunFilters {
  return {
    decision: state.get('decision') ?? '',
    pipeline: state.get('pipeline') ?? '',
    from: state.get('from') ?? '',
    to: state.get('to') ?? '',
  };
}

export function decisionListQuery(state: QueryState, fetcher: Fetcher = browserFetch) {
  const page = pageFrom(state);
  const filters = decisionFiltersFrom(state);
  return queryOptions({
    queryKey: ['runs', 'governance', page, DECISION_PAGE_SIZE, state.toString()],
    queryFn: () => fetcher<Page<RunDetails>>(governanceRunsPath(page, DECISION_PAGE_SIZE, filters)),
  });
}

export function pipelineListQuery(fetcher: Fetcher = browserFetch) {
  return queryOptions({
    queryKey: ['pipelines'],
    queryFn: () => fetcher<PipelineSummary[]>('/pipelines'),
  });
}

/** The processor releases of one project, enabled or not. The key starts with 'project-processor-releases' so a change invalidates it. */
export function projectProcessorReleasesQuery(projectId: string, fetcher: Fetcher = browserFetch) {
  return queryOptions({
    queryKey: ['project-processor-releases', projectId],
    queryFn: () => fetcher<ProjectProcessorRelease[]>(`/projects/${projectId}/processor-releases`),
  });
}
