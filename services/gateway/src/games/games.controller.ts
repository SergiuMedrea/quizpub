import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  Role,
  type AuthUser,
  type LeaderboardDto,
  type PlayerResultDto,
  type ReplayCheckDto,
} from '@quizpub/contracts';
import { CurrentUser, extractBearerToken, Roles } from '@quizpub/nest-common';
import { GameAccess } from '../realtime/game-access.service';
import { ResultsCardStore } from '../realtime/results-card.store';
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
 *   host/player: GET  /games/{id}/results-card                -> SVG made by the FaaS function (milestone 5)
 *
 * Reads are forwarded to Scoring with the caller's own token (token relay); Scoring decides
 * who may see which game.
 */
@Controller('games')
export class GamesController {
  constructor(
    private readonly answers: AnswersPublisher,
    private readonly scoring: ScoringClient,
    private readonly access: GameAccess,
    private readonly cards: ResultsCardStore,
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

  /** 404 until the game is over and the card job went through RabbitMQ and the function. */
  @Get(':id/results-card')
  @Roles(Role.Host, Role.Player)
  @Header('Content-Type', 'image/svg+xml')
  async resultsCard(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Headers('authorization') auth: string,
  ) {
    await this.access.assertCanFollow(user, extractBearerToken(auth) ?? '', id);
    const svg = await this.cards.get(id);
    if (!svg) throw new NotFoundException('The results card is not ready yet');
    return svg;
  }
}
