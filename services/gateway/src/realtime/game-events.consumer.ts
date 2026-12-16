import { Logger, type OnApplicationBootstrap, type OnApplicationShutdown, Injectable } from '@nestjs/common';
import { KafkaTopic, ServiceName } from '@quizpub/contracts';
import { createKafka, parseEnvelope } from '@quizpub/nest-common';
import type { Consumer } from 'kafkajs';
import { RealtimeGateway } from './realtime.gateway';

/**
 * Reads game.events (Game) and leaderboard.updated (Scoring) from Kafka and pushes every
 * event to the browsers following that game.
 *
 * All gateway instances share ONE consumer group, so each event is read by exactly one
 * instance (Kafka splits the partitions between them). That instance emits it through the
 * Socket.IO Redis adapter, which delivers it to the sockets on every instance. Starting from
 * the latest offset is fine: a browser that missed something re-reads the state over REST.
 */
@Injectable()
export class GameEventsConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(GameEventsConsumer.name);
  private readonly consumer: Consumer = createKafka(`${ServiceName.Gateway}-realtime`).consumer({
    groupId: 'gateway-realtime',
  });

  constructor(private readonly realtime: RealtimeGateway) {}

  onApplicationBootstrap(): void {
    // Not awaited: the gateway serves REST even while Kafka is still starting.
    void this.start().catch((err: Error) => this.logger.error(`Kafka consumer stopped: ${err.message}`));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.consumer.disconnect().catch(() => undefined);
  }

  private async start(): Promise<void> {
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: [KafkaTopic.GameEvents, KafkaTopic.LeaderboardUpdated], fromBeginning: false });
    await this.consumer.run({
      eachMessage: async ({ message }) => {
        const event = parseEnvelope(message.value);
        if (event) this.realtime.emitToGame(event);
      },
    });
    this.logger.log('Pushing game.events and leaderboard.updated to Socket.IO');
  }
}
