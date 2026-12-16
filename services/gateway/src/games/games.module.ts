import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { AnswersPublisher } from './answers.publisher';
import { GamesController } from './games.controller';
import { ScoringClient } from './scoring.client';

@Module({
  imports: [RealtimeModule],
  controllers: [GamesController],
  providers: [AnswersPublisher, ScoringClient],
})
export class GamesModule {}
