import type { AddPlayerRequest, CreateRoomRequest, RoomCommandRequest } from '@quizpub/contracts';
import { RoomCommand } from '@quizpub/contracts';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Body of POST /rooms. */
export class CreateRoomDto implements CreateRoomRequest {
  /** A pack the host may read: a built-in pack or one of their own. */
  @IsUUID()
  packId!: string;

  /** How many questions to play (default 10, at most the size of the pack). @example 5 */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  questionCount?: number;
}

/** Body of POST /rooms/{code}/players (gateway only). */
export class AddPlayerDto implements AddPlayerRequest {
  @IsUUID()
  playerId!: string;

  /** @example "Ana" */
  @Transform(trim)
  @IsString()
  @Length(1, 24)
  @Matches(/^[\p{L}\p{N} ._-]+$/u, { message: 'nickname may contain letters, digits, spaces, dot, dash and underscore' })
  nickname!: string;
}

/** Body of POST /rooms/{id}/commands. */
export class RoomCommandDto implements RoomCommandRequest {
  /** @example "start" */
  @IsIn(Object.values(RoomCommand))
  command!: RoomCommand;
}
