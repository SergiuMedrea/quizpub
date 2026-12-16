import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Room } from './room.entity';

/**
 * One question of one game. When the host starts the game, Game asks Questions for
 * N random questions and copies them here ("snapshot"), so editing or deleting the
 * pack later cannot change a game that is already running.
 *
 * Only the public part is copied: Game never knows the correct answer.
 */
@Entity('rounds')
@Index(['roomId', 'index'], { unique: true })
export class Round {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => Room, (room) => room.rounds, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'roomId' })
  room!: Room;

  @Column({ type: 'uuid' })
  roomId!: string;

  /** 0, 1, 2, ... in the order they are played. */
  @Column({ type: 'int' })
  index!: number;

  /** The question's id in the Questions service (Scoring looks up the answer by it in milestone 4). */
  @Column({ type: 'uuid' })
  questionId!: string;

  @Column({ length: 300 })
  text!: string;

  @Column({ type: 'jsonb' })
  options!: string[];

  @Column({ type: 'int' })
  timeLimitSeconds!: number;

  /** Set when the question goes on screen. */
  @Column({ type: 'timestamptz', nullable: true })
  openedAt!: Date | null;

  /** openedAt + timeLimitSeconds: when the timer runs out. */
  @Column({ type: 'timestamptz', nullable: true })
  closesAt!: Date | null;

  /** Set when the timer ran out, or earlier if the host skipped or ended the game. */
  @Column({ type: 'timestamptz', nullable: true })
  closedAt!: Date | null;
}
