import { Module } from '@nestjs/common';
import { ServiceName } from '@quizpub/contracts';
import { env, HealthModule, tcpCheckFromUrl, tcpChecksFromBrokers } from '@quizpub/nest-common';

/**
 * Gateway: public REST API, login and guest tokens, JWKS, Socket.IO hub.
 * Milestone 1 only wires health checks for everything it will talk to.
 *
 * Connection settings come from environment variables (set in docker-compose.yml);
 * the defaults point at the Compose infrastructure published on localhost for `pnpm dev`.
 */
@Module({
  imports: [
    HealthModule.register({
      service: ServiceName.Gateway,
      checks: [
        tcpCheckFromUrl('postgres', env('DATABASE_URL', 'postgres://quizpub:quizpub@localhost:15432/gateway'), 5432),
        tcpCheckFromUrl('redis', env('REDIS_URL', 'redis://localhost:16379'), 6379),
        ...tcpChecksFromBrokers('kafka', env('KAFKA_BROKERS', 'localhost:19094')),
        tcpCheckFromUrl('rabbitmq', env('RABBITMQ_URL', 'amqp://quizpub:quizpub@localhost:15673'), 5672),
        { name: 'game-service', kind: 'http', url: `${env('GAME_SERVICE_URL', 'http://localhost:3001')}/health/live` },
        { name: 'questions-service', kind: 'http', url: `${env('QUESTIONS_SERVICE_URL', 'http://localhost:3002')}/health/live` },
        { name: 'scoring-service', kind: 'http', url: `${env('SCORING_SERVICE_URL', 'http://localhost:3003')}/health/live` },
      ],
    }),
  ],
})
export class AppModule {}
