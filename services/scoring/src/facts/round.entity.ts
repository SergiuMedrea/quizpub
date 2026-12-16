import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * One question of a game with its timing, from QuestionOpened and QuestionClosed.
 * Table `rounds` in the scoring database. The correct answer is NOT here: Game never
 * knew it. Scoring looks it up in the Questions service (see answer-key.entity.ts).
 */
@Entity('rounds')
export class ScoringRound {
  @PrimaryColumn('uuid')
  gameId!: string;

  @PrimaryColumn('int')
  roundIndex!: number;

  @Column({ type: 'uuid' })
  questionId!: string;

  @Column({ type: 'timestamptz' })
  openedAt!: Date;

  /** The planned deadline (openedAt + time limit). */
  @Column({ type: 'timestamptz' })
  closesAt!: Date;

  /** Null while the question is open. Can be earlier than closesAt if the host skipped it. */
  @Column({ type: 'timestamptz', nullable: true })
  closedAt!: Date | null;
}
