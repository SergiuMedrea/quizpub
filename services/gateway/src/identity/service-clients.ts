import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Credentials of the internal services that may ask the gateway for a service token
 * (the OAuth 2.0 "client credentials" idea). Read from SERVICE_CLIENTS, a
 * comma-separated list of clientId:secret pairs, e.g. "game:s3cret,scoring:0ther".
 */
export class ServiceClients {
  private readonly secrets = new Map<string, Buffer>();

  constructor(spec: string) {
    for (const pair of spec.split(',').map((p) => p.trim()).filter(Boolean)) {
      const separator = pair.indexOf(':');
      if (separator <= 0) throw new Error(`SERVICE_CLIENTS entry "${pair}" is not clientId:secret`);
      this.secrets.set(pair.slice(0, separator), sha256(pair.slice(separator + 1)));
    }
  }

  /** Constant-time comparison, so response timing doesn't reveal how much of a secret was right. */
  isValid(clientId: string, secret: string): boolean {
    const expected = this.secrets.get(clientId);
    return expected !== undefined && timingSafeEqual(expected, sha256(secret));
  }
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
