import { Injectable } from '@nestjs/common';
import type { AuthUser } from '@quizpub/contracts';
import { verifyWithLocalJwks, type TokenVerifier } from '@quizpub/nest-common';
import { KeyStore } from './key-store.service';

/**
 * The gateway checks its own tokens with the same rules as every other service,
 * but reads the public keys from memory instead of calling its own JWKS endpoint.
 */
@Injectable()
export class LocalTokenVerifier implements TokenVerifier {
  constructor(private readonly keyStore: KeyStore) {}

  verify(token: string): Promise<AuthUser> {
    return verifyWithLocalJwks(token, this.keyStore.publicJwks());
  }
}
