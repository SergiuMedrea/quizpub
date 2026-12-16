import { Module, type DynamicModule, type ModuleMetadata, type Provider, type Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TOKEN_VERIFIER } from './auth.constants';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { RemoteJwksTokenVerifier, type TokenVerifier } from './token-verifier';
import { WhoAmIController } from './whoami.controller';

/**
 * Makes a service secure by default: registers JwtAuthGuard and RolesGuard as
 * global guards (APP_GUARD), so every route needs a valid JWT unless it is @Public(),
 * and adds GET /api/v1/whoami.
 */
@Module({})
export class AuthModule {
  /** For Game, Questions and Scoring: verify with the gateway's public keys from its JWKS URL. */
  static forJwks(jwksUrl: string): DynamicModule {
    return AuthModule.build([], { provide: TOKEN_VERIFIER, useValue: new RemoteJwksTokenVerifier(jwksUrl) });
  }

  /** For the gateway: verify with a TokenVerifier it provides itself (its own keys, no HTTP round trip). */
  static forVerifier(options: { imports: ModuleMetadata['imports']; useExisting: Type<TokenVerifier> }): DynamicModule {
    return AuthModule.build(options.imports ?? [], { provide: TOKEN_VERIFIER, useExisting: options.useExisting });
  }

  private static build(imports: NonNullable<ModuleMetadata['imports']>, verifier: Provider): DynamicModule {
    return {
      module: AuthModule,
      imports,
      controllers: [WhoAmIController],
      providers: [
        verifier,
        // Global guards run in registration order: authenticate first, then check roles.
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    };
  }
}
