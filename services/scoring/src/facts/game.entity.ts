import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * What Scoring knows about one game. Table `games` in the scoring database.
 *
 * The first columns are facts copied from game.events (RoomCreated, GameFinished).
 * The last columns are Scoring's own bookkeeping: the scores it computed last time, and a
 * version counter that grows every time those scores change.
 */
@Entity('games')
export class ScoringGame {
  /** Same id as the room in the Game service. */
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ length: 6 })
  code!: string;

  /** The host may read the leaderboard of this game. */
  @Column({ type: 'uuid' })
  hostId!: string;

  @Column({ length: 100 })
  packName!: string;

  /** From GameFinished. Once set, every opened question counts as closed. */
  @Column({ type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;

  /** Version of the last published leaderboard (0 = nothing published yet). */
  @Column({ type: 'int', default: 0 })
  version!: number;

  /** The last computed scores, playerId -> points. Used to compute "delta" and to skip publishing when nothing changed. */
  @Column({ type: 'jsonb', default: {} })
  scores!: Record<string, number>;

  /** True once game.results (Kafka) and the results-card job (RabbitMQ) went out for the finished game. */
  @Column({ type: 'boolean', default: false })
  resultsPublished!: boolean;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
