import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnswerKey } from '../facts/answer-key.entity';
import { ScoringGame } from '../facts/game.entity';
import { AnswerKeysService } from './answer-keys.service';
import { EventsConsumer } from './events.consumer';
import { FactsStore } from './facts.store';
import { GamesController } from './games.controller';
import { GamesService } from './games.service';
import { LeaderboardStore } from './leaderboard.store';
import { QuestionsClient } from './questions.client';
import { ReplayService } from './replay.service';
import { ScoringService } from './scoring.service';

@Module({
  imports: [TypeOrmModule.forFeature([ScoringGame, AnswerKey])],
  controllers: [GamesController],
  providers: [
    FactsStore,
    AnswerKeysService,
    QuestionsClient,
    LeaderboardStore,
    ScoringService,
    EventsConsumer,
    ReplayService,
    GamesService,
  ],
})
export class ScoringModule {}
