import type { EventEnvelope } from '@quizpub/contracts';
import { io } from 'socket.io-client';

/**
 * Shared by the host and player micro frontends. Everything goes to the same origin
 * (nginx on http://localhost:15080), which load-balances /api and /socket.io over the
 * gateway instances, so the browser needs no CORS and no gateway address.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the gateway's REST API (/api/v1). Throws ApiError with the server's message. */
export async function api<T>(path: string, options: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = res.statusText;
    try {
      const parsed = JSON.parse(text) as { message?: string | string[] };
      message = Array.isArray(parsed.message) ? parsed.message.join(', ') : (parsed.message ?? message);
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message);
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Downloads the results card (an SVG that needs the bearer token) as an object URL for <img>. */
export async function resultsCardUrl(gameId: string, token: string): Promise<string> {
  const res = await fetch(`/api/v1/games/${gameId}/results-card`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new ApiError(res.status, 'Results card not ready');
  return URL.createObjectURL(await res.blob());
}

/**
 * Follows a game over Socket.IO (contract: packages/contracts/src/realtime.ts).
 * WebSocket transport only, so no sticky sessions are needed behind the load balancer.
 * Returns a function that closes the socket.
 */
export function followGame(
  token: string,
  gameId: string,
  onEvent: (event: EventEnvelope) => void,
  onStatus: (status: string) => void,
): () => void {
  const socket = io({ path: '/socket.io', transports: ['websocket'], auth: { token } });
  socket.on('connect', () => {
    socket.emit('join', { gameId }, (ack: { ok: boolean; instance?: string; error?: string }) =>
      onStatus(ack.ok ? `live via ${ack.instance}` : `not following: ${ack.error}`),
    );
  });
  socket.on('disconnect', () => onStatus('reconnecting...'));
  socket.on('event', onEvent);
  return () => socket.close();
}

/** Seconds left until an ISO time, using the server's clock offset. */
export function secondsLeft(closesAt: string, serverOffsetMs: number): number {
  return Math.max(0, Math.ceil((Date.parse(closesAt) - (Date.now() + serverOffsetMs)) / 1000));
}
