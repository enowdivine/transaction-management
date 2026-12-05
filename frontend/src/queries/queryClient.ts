import { QueryClient } from '@tanstack/react-query';
import { isApiError } from '../lib/errors';

/**
 * Created once, outside React, so a re-render can never drop the cache.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // A 4xx is a deterministic answer (bad filter, missing row, not
        // pending). Retrying it just delays the error the user needs to see.
        // 5xx and network failures are worth a couple of attempts.
        retry: (failureCount, error) => {
          if (isApiError(error) && error.statusCode < 500) return false;
          return failureCount < 2;
        },
        staleTime: 10_000,
        // This is a shared review queue: someone else approving a transaction
        // should show up when the operator comes back to the tab.
        refetchOnWindowFocus: true,
      },
      mutations: {
        retry: false,
      },
    },
  });
}
