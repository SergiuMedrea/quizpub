import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type { LeaderboardEntry } from '@quizpub/contracts';
import { env } from '@quizpub/nest-common';
import { createClient } from 'redis';
import { rank } from './scoring-rules';

/** Leaderboards of finished games stay in Redis for a day; after that they are rebuilt from Postgres on demand. */
const TTL_SECONDS = 24 * 60 * 60;

const scoresKey = (gameId: string) => `quizpub:leaderboard:${gameId}`;
const namesKey = (gameId: string) => `quizpub:leaderboard:${gameId}:names`;

/**
 * The live leaderboards, one Redis sorted set per game (as in the plan):
 *
 *   quizpub:leaderboard:{gameId}         sorted set   member = playerId, score = points
 *   quizpub:leaderboard:{gameId}:names   hash         playerId -> nickname
 *
 * A sorted set keeps its members ordered by score, so "top 10" (ZRANGE ... REV) and
 * "what's my position" (ZCOUNT of higher scores) are cheap even with many readers.
 * Redis is shared by every Scoring replica, and in milestone 5 the gateway can read the
 * same keys to push leaderboards over Socket.IO.
 *
 * Redis is a fast copy, not the source of truth: the facts in Postgres are. If Redis
 * loses a key, ScoringService writes it again from Postgres.
 */
@Injectable()
export class LeaderboardStore implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(LeaderboardStore.name);
  private readonly redis = createClient({ url: env('REDIS_URL', 'redis://localhost:16379') });

  async onModuleInit(): Promise<void> {
    this.redis.on('error', (err: Error) => this.logger.warn(`Redis: ${err.message}`));
    await this.redis.connect();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.redis.isOpen) await this.redis.close();
  }

  /** Replaces a game's leaderboard in one MULTI/EXEC, so readers never see half of it. */
  async write(gameId: string, players: Array<{ playerId: string; nickname: string; score: number }>): Promise<void> {
    const multi = this.redis.multi().del([scoresKey(gameId), namesKey(gameId)]);
    if (players.length > 0) {
      multi
        .zAdd(scoresKey(gameId), players.map((p) => ({ value: p.playerId, score: p.score })))
        .hSet(namesKey(gameId), Object.fromEntries(players.map((p) => [p.playerId, p.nickname])))
        .expire(scoresKey(gameId), TTL_SECONDS)
        .expire(namesKey(gameId), TTL_SECONDS);
    }
    await multi.exec();
  }

  /** The whole leaderboard, best first, with ranks; null if Redis doesn't have this game. */
  async read(gameId: string): Promise<LeaderboardEntry[] | null> {
    const [scores, names] = await Promise.all([
      this.redis.zRangeWithScores(scoresKey(gameId), 0, -1, { REV: true }),
      this.redis.hGetAll(namesKey(gameId)),
    ]);
    if (scores.length === 0) return null;
    return rank(scores.map((s) => ({ playerId: s.value, nickname: names[s.value] ?? '?', score: s.score })));
  }

  /** Position of one player: 1 + the number of players with more points. */
  async rankOf(gameId: string, score: number): Promise<number> {
    return 1 + (await this.redis.zCount(scoresKey(gameId), `(${score}`, '+inf'));
  }
}
