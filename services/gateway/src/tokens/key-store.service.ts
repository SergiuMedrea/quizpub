import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JWT_ALGORITHM } from '@quizpub/contracts';
import {
  calculateJwkThumbprint,
  exportJWK,
  exportPKCS8,
  generateKeyPair,
  importPKCS8,
  type CryptoKey,
  type JSONWebKeySet,
} from 'jose';
import { Repository } from 'typeorm';
import { SigningKey } from './signing-key.entity';

/**
 * Owns the gateway's signing keys: creates the first RSA key pair on an empty
 * database, loads the keys at startup, hands out the active private key for signing
 * and the public keys for the JWKS endpoint.
 */
@Injectable()
export class KeyStore implements OnModuleInit {
  private readonly logger = new Logger(KeyStore.name);
  private active?: { kid: string; privateKey: CryptoKey };
  private jwks: JSONWebKeySet = { keys: [] };

  constructor(@InjectRepository(SigningKey) private readonly keys: Repository<SigningKey>) {}

  async onModuleInit(): Promise<void> {
    if ((await this.keys.count()) === 0) {
      await this.rotate();
    }
    await this.reload();
  }

  /** Generates a new RSA-2048 key pair and stores it; it becomes the active key after reload(). */
  async rotate(): Promise<string> {
    const { privateKey, publicKey } = await generateKeyPair(JWT_ALGORITHM, { modulusLength: 2048, extractable: true });
    const jwk = await exportJWK(publicKey);
    const kid = await calculateJwkThumbprint(jwk);
    await this.keys.save(
      this.keys.create({
        kid,
        privateKeyPem: await exportPKCS8(privateKey),
        publicJwk: { ...jwk, kid, alg: JWT_ALGORITHM, use: 'sig' },
      }),
    );
    this.logger.log(`Generated signing key ${kid}`);
    return kid;
  }

  /** Loads all keys: the newest signs, all of them are published. */
  async reload(): Promise<void> {
    const rows = await this.keys.find({ order: { createdAt: 'DESC' } });
    const newest = rows[0];
    this.active = { kid: newest.kid, privateKey: await importPKCS8(newest.privateKeyPem, JWT_ALGORITHM) };
    this.jwks = { keys: rows.map((row) => row.publicJwk) };
    this.logger.log(`Signing with key ${newest.kid}; publishing ${rows.length} key(s) in the JWKS`);
  }

  signingKey(): { kid: string; privateKey: CryptoKey } {
    if (!this.active) throw new Error('KeyStore not initialised');
    return this.active;
  }

  /** Public keys only: this is what /.well-known/jwks.json returns. */
  publicJwks(): JSONWebKeySet {
    return this.jwks;
  }
}
