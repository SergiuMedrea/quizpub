import { ForbiddenException, Injectable } from '@nestjs/common';
import { Role, type AuthUser } from '@quizpub/contracts';
import { GameClient } from '../rooms/game.client';

/** Who may follow a game (Socket.IO room) or download its results card. */
@Injectable()
export class GameAccess {
  constructor(private readonly game: GameClient) {}

  /**
   * Players: only the game of their guest token. Hosts: only rooms they own; the Game
   * service knows that, so we ask it with the host's own token (403/404 come back unchanged).
   */
  async assertCanFollow(user: AuthUser, token: string, gameId: string): Promise<void> {
    if (user.role === Role.Player && user.roomId === gameId) return;
    if (user.role === Role.Host) {
      await this.game.request('GET', `/rooms/${gameId}`, `Bearer ${token}`);
      return;
    }
    throw new ForbiddenException('You cannot follow this game');
  }
}
