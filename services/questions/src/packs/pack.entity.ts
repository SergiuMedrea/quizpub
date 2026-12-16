import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn, VirtualColumn } from 'typeorm';
import { Question } from './question.entity';

/** A named set of questions a host can start a room from. Table `packs` in the `questions` database. */
@Entity('packs')
export class Pack {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 100 })
  name!: string;

  @Column({ type: 'text', default: '' })
  description!: string;

  @Column({ length: 50, default: 'general' })
  category!: string;

  /** Host user id from the token's `sub`; null for built-in packs (read-only for everyone). */
  @Column({ type: 'uuid', nullable: true })
  ownerId!: string | null;

  @OneToMany(() => Question, (question) => question.pack)
  questions!: Question[];

  /** Not stored: computed by a subquery every time a pack is loaded. */
  @VirtualColumn({
    type: 'int',
    query: (alias) => `SELECT COUNT(*)::int FROM "questions" q WHERE q."packId" = ${alias}."id"`,
  })
  questionCount!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
