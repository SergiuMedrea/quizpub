import { GameState } from '@quizpub/contracts';
import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Player } from './player.entity';
import { Round } from './round.entity';

/**
 * A quiz room: one game, from the lobby to the final question. Table `rooms` in the `game` database.
 *
 * `state` and `currentRound` together say where the game is:
 *   LOBBY            currentRound = -1, players are joining
 *   QUESTION_OPEN    rounds[currentRound] is on screen and its timer is running
 *   QUESTION_CLOSED  rounds[currentRound] is over, waiting for the host to press "next"
 *   FINISHED         game over
 */
@Entity('rooms')
export class Room {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** What players type to join, e.g. "K7QX2M". Unique, so a code finds exactly one room. */
  @Column({ length: 6, unique: true })
  code!: string;

  /** The host's user id (the `sub` claim of their token). Only this host may control the room. */
  @Column({ type: 'uuid' })
  hostId!: string;

  @Column({ type: 'uuid' })
  packId!: string;

  /** Copied from the pack when the room is created, so showing the room needs no call to Questions. */
  @Column({ length: 100 })
  packName!: string;

  @Column({ type: 'varchar', length: 20, default: GameState.Lobby })
  state!: GameState;

  /** How many questions this game plays. Fixed when the game starts. */
  @Column({ type: 'int' })
  questionCount!: number;

  /** Index into the rounds of the question on screen; -1 while in the lobby. */
  @Column({ type: 'int', default: -1 })
  currentRound!: number;

  @OneToMany(() => Player, (player) => player.room)
  players!: Player[];

  @OneToMany(() => Round, (round) => round.room)
  rounds!: Round[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;
}
