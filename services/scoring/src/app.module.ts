import { Module } from '@nestjs/common';
import { ServiceName } from '@quizpub/contracts';
import { AuthModule, env, HealthModule, tcpCheckFromUrl, tcpChecksFromBrokers } from '@quizpub/nest-common';

/**
 * Scoring service: consumes answers from Kafka, checks correctness, time-based points,
 * streaks and leaderboards (Redis sorted sets), publishes leaderboard updates.
 *
 * Connection settings come from environment variables (set in docker-compose.yml);
 * the defaults point at the Compose infrastructure published on localhost for `pnpm dev`.
 */
@Module({
  imports: [
    // Every route needs a JWT signed by the gateway; the public keys come from its JWKS endpoint.
    AuthModule.forJwks(env('GATEWAY_JWKS_URL', 'http://localhost:3000/.well-known/jwks.json')),
    HealthModule.register({
      service: ServiceName.Scoring,
      checks: [
        tcpCheckFromUrl('postgres', env('DATABASE_URL', 'postgres://quizpub:quizpub@localhost:15432/scoring'), 5432),
        tcpCheckFromUrl('redis', env('REDIS_URL', 'redis://localhost:16379'), 6379),
        ...tcpChecksFromBrokers('kafka', env('KAFKA_BROKERS', 'localhost:19094')),
      ],
    }),
  ],
})
export class AppModule {}
