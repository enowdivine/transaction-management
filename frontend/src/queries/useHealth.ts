import { useQuery } from '@tanstack/react-query';
import { getHealth, type HealthResponse } from '../api/health';
import { healthKeys } from './keys';

/** A health response, plus how long this client waited for it. */
export interface HealthProbe {
  health: HealthResponse;
  /**
   * Round trip in milliseconds, measured here rather than reported by the
   * server. A server-side number would only describe its own handler and
   * would read as healthy while the network between us was the problem.
   * What the header should answer is "how far away is the API from me".
   */
  latencyMs: number;
}

/**
 * Drives the header's API indicator. It is the one query allowed to fail
 * quietly: its whole job is to report that the backend is unreachable, which is
 * useful precisely when every other request is also failing.
 */
export function useHealth() {
  return useQuery<HealthProbe>({
    queryKey: healthKeys.root,
    queryFn: async ({ signal }) => {
      /* `performance.now` rather than `Date.now`: it is monotonic, so a clock
         adjustment mid-request cannot produce a negative latency. */
      const startedAt = performance.now();
      const health = await getHealth(signal);
      return { health, latencyMs: Math.round(performance.now() - startedAt) };
    },
    retry: false,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
}
