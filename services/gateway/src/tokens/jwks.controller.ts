import { Controller, Get, Header } from '@nestjs/common';
import { JWKS_PATH } from '@quizpub/contracts';
import { Public } from '@quizpub/nest-common';
import type { JSONWebKeySet } from 'jose';
import { KeyStore } from './key-store.service';

/**
 * GET /.well-known/jwks.json: the gateway's public keys as a JSON Web Key Set (RFC 7517).
 * Game, Questions and Scoring download it to verify tokens, so no service ever needs the
 * private key or a shared secret. Public keys are not secret, so this route is @Public.
 */
@Public()
@Controller()
export class JwksController {
  constructor(private readonly keyStore: KeyStore) {}

  @Get(JWKS_PATH)
  @Header('Cache-Control', 'public, max-age=300')
  jwks(): JSONWebKeySet {
    return this.keyStore.publicJwks();
  }
}
