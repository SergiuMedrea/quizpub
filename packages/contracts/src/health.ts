import type { ServiceName } from './services';

export type HealthStatus = 'up' | 'down';

export interface DependencyHealth {
  status: HealthStatus;
  [detail: string]: unknown;
}

/** Shape returned by GET /health on every service (Terminus format plus service info). */
export interface HealthResponse {
  status: 'ok' | 'error' | 'shutting_down';
  info?: Record<string, DependencyHealth>;
  error?: Record<string, DependencyHealth>;
  details: Record<string, DependencyHealth>;
}

export interface ServiceInfo {
  service: ServiceName;
  version: string;
  uptimeSeconds: number;
}
