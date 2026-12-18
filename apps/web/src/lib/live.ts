export const LIVE_QUERY = {
  refetchInterval: 10_000,
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: 'always',
  refetchOnReconnect: 'always',
  gcTime: 24 * 3600_000,
} as const;
