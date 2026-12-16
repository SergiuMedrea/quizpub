import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role, type AuthUser } from '@quizpub/contracts';
import { CurrentUser, Roles } from '@quizpub/nest-common';
import { GamesService } from './games.service';

/**
 * /api/v1/games on the Scoring service (internal API from the plan). The gateway forwards
 * to it with the caller's own token. Answers never come in here: they arrive through Kafka.
 */
@Controller('games')
export class GamesController {
  constructor(private readonly games: GamesService) {}

  @Get(':id/leaderboard')
  @Roles(Role.Host, Role.Player, Role.Service)
  leaderboard(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() caller: AuthUser) {
    return this.games.leaderboard(id, caller);
  }

  /** The results card function (milestone 8) reads this with a service token. */
  @Get(':id/players/:playerId/result')
  @Roles(Role.Host, Role.Player, Role.Service)
  result(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('playerId', ParseUUIDPipe) playerId: string,
    @CurrentUser() caller: AuthUser,
  ) {
    return this.games.playerResult(id, playerId, caller);
  }

  @Post(':id/replay')
  @HttpCode(200)
  @Roles(Role.Host, Role.Service)
  replay(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() caller: AuthUser) {
    return this.games.replayCheck(id, caller);
  }
}
