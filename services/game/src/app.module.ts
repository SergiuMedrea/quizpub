import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServiceName } from '@quizpub/contracts';
import { AuthModule, env, HealthModule, tcpCheckFromUrl, tcpChecksFromBrokers } from '@quizpub/nest-common';
import { OutboxEvent } from './outbox/outbox-event.entity';
import { Player } from './rooms/player.entity';
import { Room } from './rooms/room.entity';
import { RoomsModule } from './rooms/rooms.module';
import { Round } from './rooms/round.entity';

const DATABASE_URL = env('DATABASE_URL', 'postgres://quizpub:quizpub@localhost:15432/game');

/**
 * Game service: room lifecycle (LOBBY, QUESTION_OPEN, QUESTION_CLOSED, FINISHED),
 * room codes, players, timers and (milestone 7) the quick-match worker.
 * Since milestone 4 it also publishes what happens in each game to the game.events
 * Kafka topic, through a transactional outbox (src/outbox).
 *
 * Connection settings come from environment variables (set in docker-compose.yml);
 * the defaults point at the Compose infrastructure published on localhost for `pnpm dev`.
 */
@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: DATABASE_URL,
      entities: [Room, Player, Round, OutboxEvent],
      // Creates and alters tables from the entities at startup (development only; see the walkthrough).
      synchronize: env('DB_SYNCHRONIZE', 'true') === 'true',
    }),
    // Every route needs a JWT signed by the gateway; the public keys come from its JWKS endpoint.
    AuthModule.forJwks(env('GATEWAY_JWKS_URL', 'http://localhost:3000/.well-known/jwks.json')),
    HealthModule.register({
      service: ServiceName.Game,
      checks: [
        tcpCheckFromUrl('postgres', DATABASE_URL, 5432),
        tcpCheckFromUrl('redis', env('REDIS_URL', 'redis://localhost:16379'), 6379),
        ...tcpChecksFromBrokers('kafka', env('KAFKA_BROKERS', 'localhost:19094')),
        tcpCheckFromUrl('rabbitmq', env('RABBITMQ_URL', 'amqp://quizpub:quizpub@localhost:15673'), 5672),
      ],
    }),
    RoomsModule,
  ],
})
export class AppModule {}
