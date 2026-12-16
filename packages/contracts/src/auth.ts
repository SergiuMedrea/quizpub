import type { Role } from './game';

/** Value of the `iss` claim in every QuizPub token. Services reject tokens from anyone else. */
export const JWT_ISSUER = 'quizpub-gateway';

/** Value of the `aud` claim: the QuizPub backend services. */
export const JWT_AUDIENCE = 'quizpub-api';

/** RS256: the gateway signs with a private RSA key, services verify with the public key from the JWKS. */
export const JWT_ALGORITHM = 'RS256';

/** Where the gateway publishes its public keys (outside the /api/v1 prefix, as is customary). */
export const JWKS_PATH = '.well-known/jwks.json';

/** Token lifetimes in seconds. */
export const TokenTtl = {
  /** Host access token: 15 minutes, as in the plan. */
  Access: 15 * 60,
  /** Host refresh token: 7 days. */
  Refresh: 7 * 24 * 60 * 60,
  /** Guest (player) token: long enough for one evening of quizzing. */
  Guest: 4 * 60 * 60,
  /** Service-to-service token: short-lived, the caller fetches a new one when it expires. */
  Service: 5 * 60,
} as const;

/**
 * Claims inside every access token. Standard JWT claims (iss, aud, iat, exp) are
 * added by the signer; these are the QuizPub-specific ones.
 */
export interface AccessTokenClaims {
  /** Subject: user id for hosts, guest id for players, service name for services. */
  sub: string;
  role: Role;
  /** Hosts only. */
  email?: string;
  /** Hosts and players: what to show on screen. */
  name?: string;
  /** Players only: the room the guest token is scoped to (set when joining a room, milestone 3). */
  roomId?: string;
}

/** The authenticated caller, as the shared guard attaches it to `request.user`. */
export interface AuthUser extends AccessTokenClaims {
  /** Expiry as a UNIX timestamp in seconds. */
  exp: number;
}

/** Response of login, register and refresh. */
export interface TokenPairResponse {
  accessToken: string;
  tokenType: 'Bearer';
  /** Lifetime of the access token in seconds. */
  expiresIn: number;
  refreshToken: string;
}

/** Response of guest and service-token requests (no refresh token: ask again instead). */
export interface AccessTokenResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}
