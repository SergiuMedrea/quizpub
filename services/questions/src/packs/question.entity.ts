import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Pack } from './pack.entity';

/** One multiple-choice question. Table `questions`; deleting a pack deletes its questions. */
@Entity('questions')
@Index(['packId', 'position'])
export class Question {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => Pack, (pack) => pack.questions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'packId' })
  pack!: Pack;

  @Column({ type: 'uuid' })
  packId!: string;

  @Column({ length: 300 })
  text!: string;

  /** Stored as a JSON array in a jsonb column. */
  @Column({ type: 'jsonb' })
  options!: string[];

  /** Index into `options`. Never sent to players; see toPublicQuestion(). */
  @Column({ type: 'int' })
  correctIndex!: number;

  @Column({ type: 'int', default: 20 })
  timeLimitSeconds!: number;

  /** Order inside the pack (0, 1, 2, ...). */
  @Column({ type: 'int' })
  position!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
