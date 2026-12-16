import { Injectable } from '@nestjs/common';
import {
  Role,
  RoomCommand,
  ServiceName,
  TokenTtl,
  type CreateRoomRequest,
  type JoinRoomResponse,
  type RoomDto,
} from '@quizpub/contracts';
import { randomUUID } from 'node:crypto';
import { TokenService } from '../tokens/token.service';
import { GameClient } from './game.client';

/**
 * The gateway's side of rooms. Most calls are forwarded to the Game service with the
 * caller's own token. Joining is different: the player has no token yet, so the gateway
 *   1. makes up a player id,
 *   2. asks Game to add the player, calling as itself with a service token,
 *   3. signs a guest token for that player id, scoped to the room (roomId claim).
 */
@Injectable()
export class RoomsService {
  constructor(
    private readonly game: GameClient,
    private readonly tokens: TokenService,
  ) {}

  create(body: CreateRoomRequest, authorization: string): Promise<RoomDto> {
    return this.game.request<RoomDto>('POST', '/rooms', authorization, body);
  }

  get(id: string, authorization: string): Promise<RoomDto> {
    return this.game.request<RoomDto>('GET', `/rooms/${id}`, authorization);
  }

  command(id: string, command: RoomCommand, authorization: string): Promise<RoomDto> {
    return this.game.request<RoomDto>('POST', `/rooms/${id}/commands`, authorization, { command });
  }

  async join(code: string, nickname: string): Promise<JoinRoomResponse> {
    const playerId = randomUUID();
    // Game answers 404 (no such code), 409 (started, full, nickname taken) or 400; those reach the player unchanged.
    const room = await this.game.request<RoomDto>(
      'POST',
      `/rooms/${encodeURIComponent(code)}/players`,
      await this.serviceAuthorization(),
      { playerId, nickname },
    );

    const accessToken = await this.tokens.sign(
      { sub: playerId, role: Role.Player, name: nickname, roomId: room.id },
      TokenTtl.Guest,
    );
    return { accessToken, tokenType: 'Bearer', expiresIn: TokenTtl.Guest, playerId, room };
  }

  /**
   * The gateway owns the signing key, so it doesn't ask itself for a service token over
   * HTTP like Game does: it signs one directly. Signing takes about a millisecond.
   */
  private async serviceAuthorization(): Promise<string> {
    const token = await this.tokens.sign({ sub: ServiceName.Gateway, role: Role.Service }, TokenTtl.Service);
    return `Bearer ${token}`;
  }
}
