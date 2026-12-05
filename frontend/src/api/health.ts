import { request } from '../lib/http';

export interface HealthResponse {
  status: string;
}

/** /health is the one route that sits outside the /api prefix. */
export function getHealth(signal: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>('/health', { signal });
}
