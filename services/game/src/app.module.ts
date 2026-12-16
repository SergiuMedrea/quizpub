import { Module } from '@nestjs/common';
import { ServiceName } from '@quizpub/contracts';
import { AuthModule, env, HealthModule, tcpCheckFromUrl, tcpChecksFromBrokers } from '@quizpub/nest-common';

/**
 * Game service: room lifecycle (LOBBY, QUESTION_OPEN, QUESTION_CLOSED, FINISHED),
 * room codes, players, timers and the quick-match worker.
 *
 * Connection settings come from environment variables (set in docker-compose.yml);
 * the defaults point at the Compose infrastructure published on localhost for `pnpm dev`.
 */
@Module({
  imports: [
    // Every route needs a JWT signed by the gateway; the public keys come from its JWKS endpoint.
    AuthModule.forJwks(env('GATEWAY_JWKS_URL', 'http://localhost:3000/.well-known/jwks.json')),
    HealthModule.register({
      service: ServiceName.Game,
      checks: [
        tcpCheckFromUrl('postgres', env('DATABASE_URL', 'postgres://quizpub:quizpub@localhost:15432/game'), 5432),
        tcpCheckFromUrl('redis', env('REDIS_URL', 'redis://localhost:16379'), 6379),
        ...tcpChecksFromBrokers('kafka', env('KAFKA_BROKERS', 'localhost:19094')),
        tcpCheckFromUrl('rabbitmq', env('RABBITMQ_URL', 'amqp://quizpub:quizpub@localhost:15673'), 5672),
      ],
    }),
  ],
})
export class AppModule {}
