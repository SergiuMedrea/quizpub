import type { EventEnvelope, KafkaTopic } from '@quizpub/contracts';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One event waiting to be published to Kafka ("transactional outbox" pattern).
 * Table `outbox` in the game database.
 *
 * RoomsService writes the row in the SAME database transaction as the state change it
 * describes. So either both happen (room started AND "QuestionOpened" queued) or neither.
 * OutboxService then copies the rows to Kafka in id order and sets publishedAt.
 */
@Entity('outbox')
export class OutboxEvent {
  /** Grows with every insert, so ordering by id publishes events in the order they happened. */
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ type: 'varchar', length: 100 })
  topic!: KafkaTopic;

  /** The whole envelope, exactly as it will be sent. Its gameId becomes the Kafka key. */
  @Column({ type: 'jsonb' })
  event!: EventEnvelope;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  /** Null until the event is safely stored in Kafka. The partial index keeps "what's left to send" fast. */
  @Index({ where: '"publishedAt" IS NULL' })
  @Column({ type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;
}
