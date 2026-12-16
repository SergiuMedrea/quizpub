import { Module } from '@nestjs/common';
import { ServiceName } from '@quizpub/contracts';
import { env, HealthModule, tcpCheckFromUrl } from '@quizpub/nest-common';

/**
 * Questions service: question packs and categories CRUD, random selection,
 * optional import from the Open Trivia DB API.
 *
 * Connection settings come from environment variables (set in docker-compose.yml);
 * the defaults point at the Compose infrastructure published on localhost for `pnpm dev`.
 */
@Module({
  imports: [
    HealthModule.register({
      service: ServiceName.Questions,
      checks: [
        tcpCheckFromUrl('postgres', env('DATABASE_URL', 'postgres://quizpub:quizpub@localhost:15432/questions'), 5432),
      ],
    }),
  ],
})
export class AppModule {}
