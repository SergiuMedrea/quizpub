import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServiceName } from '@quizpub/contracts';
import { AuthModule, env, HealthModule, tcpCheckFromUrl, tcpChecksFromBrokers } from '@quizpub/nest-common';
import { ScoringAnswer } from './facts/answer.entity';
import { AnswerKey } from './facts/answer-key.entity';
import { ScoringGame } from './facts/game.entity';
import { ScoringPlayer } from './facts/player.entity';
import { ScoringRound } from './facts/round.entity';
import { ScoringModule } from './scoring/scoring.module';

const DATABASE_URL = env('DATABASE_URL', 'postgres://quizpub:quizpub@localhost:15432/scoring');

/**
 * Scoring service: consumes game.events and answers.submitted from Kafka, looks up the
 * correct answers in Questions, computes time-based points with a streak bonus, keeps the
 * leaderboards in Redis sorted sets, and publishes leaderboard.updated and game.results
 * (Kafka) and a results-card job per finished game (RabbitMQ).
 *
 * Its own database `scoring` holds the facts it has read (games, players, rounds, answers)
 * and the answer keys; nobody else reads it (database per service).
 *
 * Connection settings come from environment variables (set in docker-compose.yml);
 * the defaults point at the Compose infrastructure published on localhost for `pnpm dev`.
 */
@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: DATABASE_URL,
      entities: [ScoringGame, ScoringPlayer, ScoringRound, ScoringAnswer, AnswerKey],
      // Creates and alters tables from the entities at startup (development only; see the walkthrough).
      synchronize: env('DB_SYNCHRONIZE', 'true') === 'true',
    }),
    // Every route needs a JWT signed by the gateway; the public keys come from its JWKS endpoint.
    AuthModule.forJwks(env('GATEWAY_JWKS_URL', 'http://localhost:3000/.well-known/jwks.json')),
    HealthModule.register({
      service: ServiceName.Scoring,
      checks: [
        tcpCheckFromUrl('postgres', DATABASE_URL, 5432),
        tcpCheckFromUrl('redis', env('REDIS_URL', 'redis://localhost:16379'), 6379),
        ...tcpChecksFromBrokers('kafka', env('KAFKA_BROKERS', 'localhost:19094')),
        tcpCheckFromUrl('rabbitmq', env('RABBITMQ_URL', 'amqp://quizpub:quizpub@localhost:15673'), 5672),
      ],
    }),
    ScoringModule,
  ],
})
export class AppModule {}
