import { headers } from 'next/headers';
import { dehydrate, HydrationBoundary, QueryClient, type FetchQueryOptions } from '@tanstack/react-query';

type PrefetchProps = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each query has its own data type
  queries: FetchQueryOptions<any, any, any, any>[];
  children: React.ReactNode;
};

/** A request with this header skips the server fetch and lets the browser load the data, as before the prefetch existed. */
export const SKIP_PREFETCH_HEADER = 'x-sluice-skip-prefetch';

/**
 * Server component: fetches the given queries, then renders its children with the results already in the browser's
 * query cache. Put it inside a <Suspense> so the rest of the page streams first. A query that fails is left out,
 * so the client component fetches it itself and shows its usual loading and error states.
 *
 * Browser tests mock the API with page.route, which cannot see a request the server makes. They send
 * SKIP_PREFETCH_HEADER so the browser makes the request and the mock answers it.
 */
export async function Prefetch({ queries, children }: PrefetchProps) {
  const skip = (await headers()).get(SKIP_PREFETCH_HEADER) === '1';
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (!skip) await Promise.all(queries.map((query) => queryClient.prefetchQuery(query)));
  return <HydrationBoundary state={dehydrate(queryClient)}>{children}</HydrationBoundary>;
}
