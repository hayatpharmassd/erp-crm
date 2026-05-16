import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Realtime subscriptions invalidate the cache when data changes, so there
      // is no need to re-fetch on window focus or on a short timer.
      staleTime: 1000 * 60 * 10,  // 10 min
      refetchOnWindowFocus: false,
      retry: 1,
    },
    mutations: {
      retry: 0,
    },
  },
})
