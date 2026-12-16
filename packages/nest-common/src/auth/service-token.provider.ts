import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { API_PREFIX, type AccessTokenResponse } from '@quizpub/contracts';

/** Ask for a new token this long before the old one expires, so a request never leaves with a token about to die. */
const REFRESH_MARGIN_MS = 30_000;

/**
 * Gets a service token (role "service") from the gateway with this service's client id
 * and secret (POST /api/v1/auth/service-token), keeps it in memory, and asks for a new
 * one shortly before it expires. This is the OAuth 2.0 "client credentials" idea.
 *
 * Used when a service calls another service as itself, not on behalf of a user:
 * e.g. Game reading a pack's questions when a game starts.
 */
export class ServiceTokenProvider {
  private readonly logger = new Logger(ServiceTokenProvider.name);
  private cached?: { header: string; expiresAt: number };
  /** While a token request is running, everyone waits for that one instead of sending their own. */
  private pending?: Promise<string>;

  constructor(
    private readonly gatewayUrl: string,
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {}

  /** The value for an Authorization header: "Bearer <service token>". */
  async authorization(): Promise<string> {
    if (this.cached && this.cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) {
      return this.cached.header;
    }
    this.pending ??= this.fetchToken().finally(() => (this.pending = undefined));
    return this.pending;
  }

  private async fetchToken(): Promise<string> {
    const url = `${this.gatewayUrl.replace(/\/$/, '')}/${API_PREFIX}/auth/service-token`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId: this.clientId, clientSecret: this.clientSecret }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`gateway answered ${res.status}`);
      const token = (await res.json()) as AccessTokenResponse;
      const header = `Bearer ${token.accessToken}`;
      this.cached = { header, expiresAt: Date.now() + token.expiresIn * 1000 };
      this.logger.log(`Got a service token for "${this.clientId}", valid ${token.expiresIn}s`);
      return header;
    } catch (err) {
      this.logger.error(`Cannot get a service token from ${url}: ${(err as Error).message}`);
      throw new ServiceUnavailableException('Cannot get a service token from the gateway');
    }
  }
}
