import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * One player's answer to one question, from answers.submitted. Table `answers`.
 *
 * The primary key (gameId, playerId, questionId) is the idempotency key from the plan:
 * the first answer is stored, and any later copy (a retried request, a duplicated Kafka
 * message, a replay, or a player changing their mind) hits the key and is ignored.
 */
@Entity('answers')
export class ScoringAnswer {
  @PrimaryColumn('uuid')
  gameId!: string;

  @PrimaryColumn('uuid')
  playerId!: string;

  @PrimaryColumn('uuid')
  questionId!: string;

  @Column({ type: 'int' })
  choice!: number;

  /** Stamped by the gateway. Compared with the round's deadline, so it doesn't matter when Scoring reads the message. */
  @Column({ type: 'timestamptz' })
  submittedAt!: Date;

  /** Where the answer came from in Kafka (topic answers.submitted), for tracing. */
  @Column({ type: 'int' })
  kafkaPartition!: number;

  @Column({ type: 'bigint' })
  kafkaOffset!: string;
}
