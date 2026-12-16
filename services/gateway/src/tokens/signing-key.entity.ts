import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { JWK } from 'jose';

/**
 * An RSA key pair the gateway signs tokens with. Kept in the gateway database so
 * the key survives restarts and every gateway replica (milestone 5) signs with the
 * same key. The newest row is the active key; older rows stay in the JWKS so tokens
 * they signed still verify until they expire (key rotation).
 *
 * Development shortcut: the private key is stored as plain PEM. In production it would
 * come from a secret store (Kubernetes Secret, Vault) instead of the database.
 */
@Entity('signing_keys')
export class SigningKey {
  /** Key id: the JWK thumbprint of the public key; goes into every token's `kid` header. */
  @PrimaryColumn({ length: 64 })
  kid!: string;

  @Column({ type: 'text' })
  privateKeyPem!: string;

  /** The public half as a JWK, exactly as published at /.well-known/jwks.json. */
  @Column({ type: 'jsonb' })
  publicJwk!: JWK;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
