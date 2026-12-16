import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Room } from './room.entity';

/**
 * A player in a room. Players have no account: the gateway makes up their id when they
 * join, stores it here, and puts the same id in their guest token (`sub` claim).
 */
@Entity('players')
@Index(['roomId', 'nickname'], { unique: true })
export class Player {
  /** Not generated here: the gateway chooses it, so it matches the guest token. */
  @PrimaryColumn('uuid')
  id!: string;

  @ManyToOne(() => Room, (room) => room.players, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'roomId' })
  room!: Room;

  @Column({ type: 'uuid' })
  roomId!: string;

  @Column({ length: 24 })
  nickname!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  joinedAt!: Date;
}
