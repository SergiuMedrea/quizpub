import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwksController } from './jwks.controller';
import { KeyStore } from './key-store.service';
import { LocalTokenVerifier } from './local-token-verifier';
import { SigningKey } from './signing-key.entity';
import { TokenService } from './token.service';

/** Signing keys, token minting, the JWKS endpoint and the gateway's own token verifier. */
@Module({
  imports: [TypeOrmModule.forFeature([SigningKey])],
  controllers: [JwksController],
  providers: [KeyStore, TokenService, LocalTokenVerifier],
  exports: [TokenService, LocalTokenVerifier],
})
export class TokensModule {}
