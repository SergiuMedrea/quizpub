import { BadGatewayException, HttpException, Injectable, Logger } from '@nestjs/common';
import { API_PREFIX } from '@quizpub/contracts';
import { env } from '@quizpub/nest-common';

/**
 * Small HTTP client for the Questions service. It forwards the caller's own bearer
 * token ("token relay"), so Questions sees the real host and can apply its ownership
 * rules. Errors from Questions (400, 403, 404, ...) are passed back unchanged; if
 * Questions can't be reached the gateway answers 502 Bad Gateway.
 */
@Injectable()
export class QuestionsClient {
  private readonly logger = new Logger(QuestionsClient.name);
  private readonly baseUrl = `${env('QUESTIONS_SERVICE_URL', 'http://localhost:3002')}/${API_PREFIX}`;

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
        signal: AbortSignal.timeout(5000),
      });
    } catch (err) {
      this.logger.error(`Questions service unreachable: ${(err as Error).message}`);
      throw new BadGatewayException('Questions service unavailable');
    }

    if (res.status === 204) return undefined as T;
    const payload: unknown = await res.json().catch(() => ({ message: res.statusText }));
    if (!res.ok) {
      throw new HttpException(payload as Record<string, unknown>, res.status);
    }
    return payload as T;
  }
}
