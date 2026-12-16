import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServiceName } from '@quizpub/contracts';
import { AuthModule, env, HealthModule, tcpCheckFromUrl, tcpChecksFromBrokers } from '@quizpub/nest-common';
import { GamesModule } from './games/games.module';
import { IdentityModule } from './identity/identity.module';
import { RefreshToken } from './identity/refresh-token.entity';
import { User } from './identity/user.entity';
import { PacksModule } from './packs/packs.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RoomsModule } from './rooms/rooms.module';
import { LocalTokenVerifier } from './tokens/local-token-verifier';
import { SigningKey } from './tokens/signing-key.entity';
import { TokensModule } from './tokens/tokens.module';
import { ThrottlerModule } from '@nestjs/throttler';

const DATABASE_URL = env('DATABASE_URL', 'postgres://quizpub:quizpub@localhost:15432/gateway');

/**
 * Gateway: public REST API, host accounts, guest and service tokens, JWKS,
 * forwarding to the internal services (packs to Questions, rooms to Game,
 * leaderboards to Scoring), since milestone 4 the producer of answers.submitted, and since
 * milestone 5 the Socket.IO hub (Redis adapter) and the consumer of the RabbitMQ results-card jobs.
 *
 * Connection settings come from environment variables (set in docker-compose.yml);
 * the defaults point at the Compose infrastructure published on localhost for `pnpm dev`.
 */
@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: DATABASE_URL,
      entities: [User, RefreshToken, SigningKey],
      // Creates and alters tables from the entities at startup (development only; see the walkthrough).
      synchronize: env('DB_SYNCHRONIZE', 'true') === 'true',
    }),
    TokensModule,
    // Same guards as every other service, but the gateway checks tokens against its own keys in memory.
    AuthModule.forVerifier({ imports: [TokensModule], useExisting: LocalTokenVerifier }),
    IdentityModule,
    PacksModule,
    RoomsModule,
    GamesModule,
    RealtimeModule,
    HealthModule.register({
      service: ServiceName.Gateway,
      checks: [
        tcpCheckFromUrl('postgres', DATABASE_URL, 5432),
        tcpCheckFromUrl('redis', env('REDIS_URL', 'redis://localhost:16379'), 6379),
        ...tcpChecksFromBrokers('kafka', env('KAFKA_BROKERS', 'localhost:19094')),
        tcpCheckFromUrl('rabbitmq', env('RABBITMQ_URL', 'amqp://quizpub:quizpub@localhost:15673'), 5672),
        { name: 'game-service', kind: 'http', url: `${env('GAME_SERVICE_URL', 'http://localhost:3001')}/health/live` },
        { name: 'questions-service', kind: 'http', url: `${env('QUESTIONS_SERVICE_URL', 'http://localhost:3002')}/health/live` },
        { name: 'scoring-service', kind: 'http', url: `${env('SCORING_SERVICE_URL', 'http://localhost:3003')}/health/live` },
      ],
    }),
    ThrottlerModule.forRoot([{
      ttl: 60_000,
      limit: 5,
    }])
  ],
})
export class AppModule {}
