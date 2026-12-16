import {
  createLocalJWKSet,
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JSONWebKeySet,
  type JWTVerifyGetKey,
} from 'jose';
import { JWT_ALGORITHM, JWT_AUDIENCE, JWT_ISSUER, Role, type AuthUser } from '@quizpub/contracts';

/** Turns a bearer token into the caller it describes, or throws. */
export interface TokenVerifier {
  verify(token: string): Promise<AuthUser>;
}

/** The token is missing, malformed, expired, or signed by someone else: answer 401. */
export class InvalidTokenError extends Error {}

/** The keys could not be fetched (gateway down, timeout): answer 503, the token may be fine. */
export class KeysUnavailableError extends Error {}

const ROLES = new Set<string>(Object.values(Role));

/**
 * Checks the RS256 signature against a key set, then the standard claims
 * (iss, aud, exp, nbf) and our own (sub, role). jose picks the key by the `kid` header.
 */
export async function verifyWithKeySet(token: string, keys: JWTVerifyGetKey): Promise<AuthUser> {
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithms: [JWT_ALGORITHM],
    });
    if (typeof payload.sub !== 'string' || typeof payload.role !== 'string' || !ROLES.has(payload.role)) {
      throw new InvalidTokenError('Token has no valid sub or role claim');
    }
    return payload as unknown as AuthUser;
  } catch (err) {
    if (err instanceof InvalidTokenError) throw err;
    // A timeout or a network error while fetching the JWKS says nothing about the token.
    if (err instanceof errors.JWKSTimeout || !(err instanceof errors.JOSEError)) {
      throw new KeysUnavailableError((err as Error).message);
    }
    throw new InvalidTokenError(err.code);
  }
}

/**
 * Used by Game, Questions and Scoring: fetches the gateway's public keys from
 * its JWKS endpoint on first use, caches them, and refetches when a token
 * arrives with an unknown `kid` (key rotation), at most once every 30 seconds.
 */
export class RemoteJwksTokenVerifier implements TokenVerifier {
  private readonly keys: JWTVerifyGetKey;

  constructor(jwksUrl: string) {
    this.keys = createRemoteJWKSet(new URL(jwksUrl), {
      timeoutDuration: 3000,
      cooldownDuration: 30_000,
      cacheMaxAge: 10 * 60_000,
    });
  }

  verify(token: string): Promise<AuthUser> {
    return verifyWithKeySet(token, this.keys);
  }
}

/** Verifies against a key set already in memory (the gateway verifying its own tokens). */
export function verifyWithLocalJwks(token: string, jwks: JSONWebKeySet): Promise<AuthUser> {
  return verifyWithKeySet(token, createLocalJWKSet(jwks));
}
