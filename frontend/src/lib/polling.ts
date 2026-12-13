// Spread into a query that uses `refetchInterval`: the interval keeps running but skips its fetches while the
// tab is hidden, and fetching resumes on the first tick after the tab is visible again.
export const pauseWhenHidden = { refetchIntervalInBackground: false } as const;
