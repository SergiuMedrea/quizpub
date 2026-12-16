import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * The correct option of a question, fetched once from the Questions service
 * (GET /questions/{id}/answer, service role) and kept here. Table `answer_keys`.
 *
 * Keeping a copy means a replay gives the same scores even if the host edits or deletes
 * the pack afterwards, and Scoring doesn't call Questions for every answer.
 */
@Entity('answer_keys')
export class AnswerKey {
  @PrimaryColumn('uuid')
  questionId!: string;

  /** -1 when the question no longer existed when Scoring asked: nobody can score on it. */
  @Column({ type: 'int' })
  correctIndex!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  fetchedAt!: Date;
}
