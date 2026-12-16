import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Role,
  type AuthUser,
  type LeaderboardDto,
  type LeaderboardEntry,
  type PlayerResultDto,
  type ReplayCheckDto,
} from '@quizpub/contracts';
import { Repository } from 'typeorm';
import { ScoringGame } from '../facts/game.entity';
import { FactsStore } from './facts.store';
import { LeaderboardStore } from './leaderboard.store';
import { ReplayService } from './replay.service';
import { rank } from './scoring-rules';
import { ScoringService } from './scoring.service';

/** The read side of Scoring: what the REST API answers. */
@Injectable()
export class GamesService {
  constructor(
    @InjectRepository(ScoringGame) private readonly games: Repository<ScoringGame>,
    private readonly facts: FactsStore,
    private readonly leaderboards: LeaderboardStore,
    private readonly scoring: ScoringService,
    private readonly replays: ReplayService,
  ) {}

  /** Read from the Redis sorted set; if Redis lost it, write it again from Postgres first. */
  async leaderboard(gameId: string, caller: AuthUser): Promise<LeaderboardDto> {
    const game = await this.findVisibleGame(gameId, caller);
    let entries = await this.leaderboards.read(gameId);
    if (!entries) {
      entries = await this.storedRanking(gameId);
      await this.leaderboards.write(gameId, entries);
    }
    return { gameId, version: game.version, finished: game.finishedAt !== null, entries };
  }

  /** One player's score explained question by question. Players may only read their own. */
  async playerResult(gameId: string, playerId: string, caller: AuthUser): Promise<PlayerResultDto> {
    await this.findVisibleGame(gameId, caller);
    if (caller.role === Role.Player && caller.sub !== playerId) {
      throw new ForbiddenException("You can only read your own result");
    }
    const loaded = await this.facts.load(gameId);
    if (!loaded) throw new NotFoundException('Game not found');
    const players = await this.scoring.score(loaded.facts);
    const me = players.find((p) => p.playerId === playerId);
    if (!me) throw new NotFoundException('This player is not in this game');
    const ranking = rank(players);
    return {
      gameId,
      playerId,
      nickname: me.nickname,
      rank: ranking.find((e) => e.playerId === playerId)!.rank,
      score: me.score,
      totalPlayers: players.length,
      finished: loaded.facts.finished,
      rounds: me.rounds,
    };
  }

  /** Replays the game from Kafka and compares with what GET /leaderboard answers. */
  async replayCheck(gameId: string, caller: AuthUser): Promise<ReplayCheckDto> {
    await this.findVisibleGame(gameId, caller);
    const stored = (await this.leaderboard(gameId, caller)).entries;
    const { ranking: replayed, messagesRead } = await this.replays.replay(gameId);
    return { gameId, identical: sameRanking(stored, replayed), messagesRead, stored, replayed };
  }

  /** The leaderboard from the facts in Postgres (when Redis doesn't have it). */
  private async storedRanking(gameId: string): Promise<LeaderboardEntry[]> {
    const loaded = await this.facts.load(gameId);
    return loaded ? rank(await this.scoring.score(loaded.facts)) : [];
  }

  /**
   * Same visibility rules as rooms in the Game service: services see every game, a host
   * sees the games they created, a player sees the game of their guest token. 404 otherwise.
   */
  private async findVisibleGame(gameId: string, caller: AuthUser): Promise<ScoringGame> {
    const game = await this.games.findOneBy({ id: gameId });
    const visible =
      game &&
      (caller.role === Role.Service ||
        (caller.role === Role.Host && game.hostId === caller.sub) ||
        (caller.role === Role.Player && caller.roomId === game.id));
    if (!visible) throw new NotFoundException('Game not found');
    return game;
  }
}

function sameRanking(a: LeaderboardEntry[], b: LeaderboardEntry[]): boolean {
  const norm = (list: LeaderboardEntry[]) =>
    JSON.stringify([...list].sort((x, y) => x.playerId.localeCompare(y.playerId)).map((e) => [e.playerId, e.score, e.rank]));
  return norm(a) === norm(b);
}
