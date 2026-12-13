import { queryOptions } from '@tanstack/react-query';

export interface Session {
  user: { id: string; email: string; createdAt: string };
  projects: Array<{ id: string; name: string; role: string }>;
  selectedProjectId?: string;
  emailVerified?: boolean;
  emailVerificationRequired?: boolean;
  /** True when this response replaced a stale project cookie, so data fetched with the old one must be read again. */
  projectRepaired?: boolean;
}

/** The ['session'] query, defined once for the shell and for hooks that read the selected project. */
export const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: async (): Promise<Session> => {
    const response = await fetch('/api/session', { cache: 'no-store' });
    if (!response.ok) throw new Error('Not signed in');
    return response.json();
  },
  retry: false,
  // The server renders the frame from its own read of the session. Read it again once in the browser, because this
  // route also renews the CSRF cookie and repairs a stale project cookie, which a server render cannot do.
  refetchOnMount: 'always',
  // While verification is pending, always re-read the session on return so a just-verified user is not bounced
  // back to /verify-email by a cached "required" answer.
  staleTime: (query) => (query.state.data?.emailVerificationRequired ? 0 : 30_000),
});
