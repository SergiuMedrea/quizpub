import { Module } from '@nestjs/common';
import { GameClient } from '../rooms/game.client';
import { TokensModule } from '../tokens/tokens.module';
import { GameAccess } from './game-access.service';
import { GameEventsConsumer } from './game-events.consumer';
import { RealtimeGateway } from './realtime.gateway';
import { ResultsCardStore } from './results-card.store';
import { ResultsCardWorker } from './results-card.worker';

/** Server-side notifications (Socket.IO + Redis adapter), fed by Kafka and by the RabbitMQ results-card jobs. */
@Module({
  imports: [TokensModule],
  providers: [GameClient, GameAccess, RealtimeGateway, GameEventsConsumer, ResultsCardStore, ResultsCardWorker],
  exports: [GameAccess, ResultsCardStore],
})
export class RealtimeModule {}
