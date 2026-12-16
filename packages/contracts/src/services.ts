/** Names of the backend services; used in logs, health output and service tokens. */
export const ServiceName = {
  Gateway: 'gateway',
  Game: 'game',
  Questions: 'questions',
  Scoring: 'scoring',
} as const;
export type ServiceName = (typeof ServiceName)[keyof typeof ServiceName];

/** Default HTTP port of each service inside the Docker network. */
export const DEFAULT_PORTS: Record<ServiceName, number> = {
  gateway: 3000,
  game: 3001,
  questions: 3002,
  scoring: 3003,
};

/** Every service exposes its REST API under this prefix; /health stays at the root. */
export const API_PREFIX = 'api/v1';
