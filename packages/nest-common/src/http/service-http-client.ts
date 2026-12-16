import { BadGatewayException, HttpException, Logger } from '@nestjs/common';
import { API_PREFIX } from '@quizpub/contracts';

/**
 * Small HTTP client for calling another QuizPub service's REST API.
 *
 *  - `authorization` is the whole header value ("Bearer <jwt>"). Pass the caller's own
 *    header to act on their behalf ("token relay"), or a service token to act as yourself.
 *  - An error answer from the other service (400, 403, 404, 409, ...) is thrown again
 *    as the same HttpException, so it reaches our own caller unchanged.
 *  - If the other service can't be reached (down, timeout) we answer 502 Bad Gateway.
 *
 * Used by the gateway (to forward to Game and Questions) and by Game (to read questions).
 */
export class ServiceHttpClient {
  private readonly logger: Logger;
  private readonly baseUrl: string;

  /**
   * @param name    for log and error messages, e.g. "Questions"
   * @param baseUrl the service root without the API prefix, e.g. "http://questions:3002"
   */
  constructor(
    private readonly name: string,
    baseUrl: string,
    private readonly timeoutMs = 5000,
  ) {
    this.logger = new Logger(`${name}Client`);
    this.baseUrl = `${baseUrl.replace(/\/$/, '')}/${API_PREFIX}`;
  }

  async request<T>(method: string, path: string, authorization: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          authorization,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      this.logger.error(`${this.name} service unreachable: ${(err as Error).message}`);
      throw new BadGatewayException(`${this.name} service unavailable`);
    }

    if (res.status === 204) return undefined as T;
    const payload: unknown = await res.json().catch(() => ({ message: res.statusText }));
    if (!res.ok) {
      throw new HttpException(payload as Record<string, unknown>, res.status);
    }
    return payload as T;
  }
}
