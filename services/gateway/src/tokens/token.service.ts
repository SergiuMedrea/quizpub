import { Injectable } from '@nestjs/common';
import { JWT_ALGORITHM, JWT_AUDIENCE, JWT_ISSUER, type AccessTokenClaims } from '@quizpub/contracts';
import { SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { KeyStore } from './key-store.service';

/** Mints RS256 access tokens. Only the gateway can do this: only it has the private key. */
@Injectable()
export class TokenService {
  constructor(private readonly keyStore: KeyStore) {}

  async sign(claims: AccessTokenClaims, ttlSeconds: number): Promise<string> {
    const { kid, privateKey } = this.keyStore.signingKey();
    const { sub, ...custom } = claims;
    return new SignJWT({ ...custom })
      .setProtectedHeader({ alg: JWT_ALGORITHM, kid, typ: 'JWT' })
      .setSubject(sub)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
      .setJti(randomUUID())
      .sign(privateKey);
  }
}
