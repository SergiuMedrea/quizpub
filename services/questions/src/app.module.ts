import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServiceName } from '@quizpub/contracts';
import { AuthModule, env, HealthModule, tcpCheckFromUrl } from '@quizpub/nest-common';
import { Pack } from './packs/pack.entity';
import { PacksModule } from './packs/packs.module';
import { Question } from './packs/question.entity';
import { PingController } from './ping.controller';

const DATABASE_URL = env('DATABASE_URL', 'postgres://quizpub:quizpub@localhost:15432/questions');

/**
 * Questions service: question packs and questions CRUD, random selection,
 * optional import from the Open Trivia DB API (later).
 *
 * Connection settings come from environment variables (set in docker-compose.yml);
 * the defaults point at the Compose infrastructure published on localhost for `pnpm dev`.
 */
@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: DATABASE_URL,
      entities: [Pack, Question],
      // Creates and alters tables from the entities at startup. Fine for development;
      // a real deployment would use migrations instead (see the walkthrough exercises).
      synchronize: env('DB_SYNCHRONIZE', 'true') === 'true',
    }),
    // Every route needs a JWT signed by the gateway; the public keys come from its JWKS endpoint.
    AuthModule.forJwks(env('GATEWAY_JWKS_URL', 'http://localhost:3000/.well-known/jwks.json')),
    HealthModule.register({
      service: ServiceName.Questions,
      checks: [tcpCheckFromUrl('postgres', DATABASE_URL, 5432)],
    }),
    PacksModule,
  ],
  controllers: [PingController],
})
export class AppModule {}
