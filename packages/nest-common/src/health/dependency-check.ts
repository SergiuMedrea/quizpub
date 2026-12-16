import { connect } from 'node:net';

/** A dependency that a service needs before it reports itself healthy. */
export type DependencyCheck =
  | { name: string; kind: 'tcp'; host: string; port: number }
  | { name: string; kind: 'http'; url: string };

export interface ProbeResult {
  ok: boolean;
  latencyMs: number;
  message?: string;
}

const DEFAULT_TIMEOUT_MS = 2000;

/** Opens and closes a TCP connection; enough to know Postgres, Redis, Kafka or RabbitMQ is listening. */
export function probeTcp(host: string, port: number, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ProbeResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok: boolean, message?: string) => {
      socket.destroy();
      resolve({ ok, latencyMs: Date.now() - started, message });
    };
    socket.setTimeout(timeoutMs, () => done(false, `timeout after ${timeoutMs} ms`));
    socket.once('connect', () => done(true));
    socket.once('error', (err) => done(false, err.message));
  });
}

/** Calls another service's /health endpoint and expects a 2xx answer. */
export async function probeHttp(url: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return {
      ok: res.ok,
      latencyMs: Date.now() - started,
      message: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - started, message: (err as Error).message };
  }
}

/**
 * Builds a TCP check from a connection URL such as
 * postgres://user:pass@postgres:5432/game, redis://redis:6379 or amqp://rabbitmq:5672.
 */
export function tcpCheckFromUrl(name: string, url: string, defaultPort: number): DependencyCheck {
  const parsed = new URL(url);
  return {
    name,
    kind: 'tcp',
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : defaultPort,
  };
}

/** Builds one TCP check per broker from a comma-separated list such as "kafka:9092,kafka2:9092". */
export function tcpChecksFromBrokers(name: string, brokers: string): DependencyCheck[] {
  return brokers
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean)
    .map((broker, i, all) => {
      const [host, port] = broker.split(':');
      return { name: all.length > 1 ? `${name}-${i}` : name, kind: 'tcp' as const, host, port: Number(port ?? 9092) };
    });
}
