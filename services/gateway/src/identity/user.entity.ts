import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A host account. Players never get one: they play with guest tokens. Table `users` in the `gateway` database. */
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Stored lower-case, so login is case-insensitive. */
  @Column({ length: 254, unique: true })
  email!: string;

  /** bcrypt hash (salt and cost factor are inside the hash string). */
  @Column({ length: 72 })
  passwordHash!: string;

  @Column({ length: 50 })
  displayName!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
