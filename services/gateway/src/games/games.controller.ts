import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  Role,
  type AuthUser,
  type LeaderboardDto,
  type PlayerResultDto,
  type ReplayCheckDto,
} from '@quizpub/contracts';
import { CurrentUser, Roles } from '@quizpub/nest-common';
import { AnswersPublisher } from './answers.publisher';
import { ScoringClient } from './scoring.client';
import { SubmitAnswerDto } from './submit-answer.dto';

/**
 * Public /api/v1/games (milestone 4). A game's id is its room's id.
 *
 *   player:      POST /games/{id}/answers                     -> 202, the answer goes to Kafka
 *   host/player: GET  /games/{id}/leaderboard                 -> from Scoring
 *   host/player: GET  /games/{id}/players/{playerId}/result   -> from Scoring (players: only their own)
 *   host:        POST /games/{id}/replay                      -> Scoring recomputes from Kafka and compares
 *
 * Reads are forwarded to Scoring with the caller's own token (token relay); Scoring decides
 * who may see which game.
 */
@Controller('games')
export class GamesController {
  constructor(
    private readonly answers: AnswersPublisher,
    private readonly scoring: ScoringClient,
  ) {}

  @Post(':id/answers')
  @HttpCode(202)
  @Roles(Role.Player)
  submit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SubmitAnswerDto, @CurrentUser() player: AuthUser) {
    return this.answers.submit(id, dto, player);
  }

  @Get(':id/leaderboard')
  @Roles(Role.Host, Role.Player)
  leaderboard(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') auth: string) {
    return this.scoring.request<LeaderboardDto>('GET', `/games/${id}/leaderboard`, auth);
  }

  @Get(':id/players/:playerId/result')
  @Roles(Role.Host, Role.Player)
  result(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('playerId', ParseUUIDPipe) playerId: string,
    @Headers('authorization') auth: string,
  ) {
    return this.scoring.request<PlayerResultDto>('GET', `/games/${id}/players/${playerId}/result`, auth);
  }

  @Post(':id/replay')
  @HttpCode(200)
  @Roles(Role.Host)
  replay(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') auth: string) {
    return this.scoring.request<ReplayCheckDto>('POST', `/games/${id}/replay`, auth);
  }
}
