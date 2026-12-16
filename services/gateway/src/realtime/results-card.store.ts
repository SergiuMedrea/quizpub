import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { env } from '@quizpub/nest-common';
import { createClient } from 'redis';

const key = (gameId: string) => `quizpub:results-card:${gameId}`;
const TTL_SECONDS = 24 * 60 * 60;

/** Rendered results cards (SVG), shared by all gateway instances through Redis. */
@Injectable()
export class ResultsCardStore implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(ResultsCardStore.name);
  private readonly redis = createClient({ url: env('REDIS_URL', 'redis://localhost:16379') });

  async onModuleInit(): Promise<void> {
    this.redis.on('error', (err: Error) => this.logger.warn(`Redis: ${err.message}`));
    await this.redis.connect();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.redis.close().catch(() => undefined);
  }

  async save(gameId: string, svg: string): Promise<void> {
    await this.redis.set(key(gameId), svg, { EX: TTL_SECONDS });
  }

  get(gameId: string): Promise<string | null> {
    return this.redis.get(key(gameId));
  }
}
