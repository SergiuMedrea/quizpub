import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A player of a game, copied from PlayerJoined. Table `players` in the scoring database. */
@Entity('players')
export class ScoringPlayer {
  @PrimaryColumn('uuid')
  gameId!: string;

  @PrimaryColumn('uuid')
  playerId!: string;

  @Column({ length: 24 })
  nickname!: string;
}
