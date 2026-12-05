import { MutationCache, QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  // After anything is saved, what was fetched earlier is marked old, so the next screen opened asks the server
  // again. The screen in front is left alone, so nothing being typed there is reset.
  mutationCache: new MutationCache({ onSuccess: () => { queryClient.invalidateQueries({ refetchType: 'none' }) } }),
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        const status = error?.status
        if (status === 401 || status === 403 || status === 404) return false
        return failureCount < 1
      },
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
    mutations: {
      retry: false,
    },
  },
})
