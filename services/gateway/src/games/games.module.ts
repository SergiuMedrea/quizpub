import { Module } from '@nestjs/common';
import { AnswersPublisher } from './answers.publisher';
import { GamesController } from './games.controller';
import { ScoringClient } from './scoring.client';

@Module({
  controllers: [GamesController],
  providers: [AnswersPublisher, ScoringClient],
})
export class GamesModule {}
