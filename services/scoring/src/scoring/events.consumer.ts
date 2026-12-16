import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { EVENT_VERSION, KafkaTopic, ServiceName } from '@quizpub/contracts';
import { createKafka, parseEnvelope } from '@quizpub/nest-common';
import type { Consumer } from 'kafkajs';
import { ScoringService } from './scoring.service';

/** The consumer group of Scoring. Every replica uses it, so Kafka splits the partitions between them. */
export const SCORING_CONSUMER_GROUP = 'scoring';

/**
 * Reads game.events and answers.submitted and hands every message to ScoringService.
 *
 * Consumer group: Kafka remembers, per group, how far the group has read each partition
 * (the committed offset). kafkajs commits after eachMessage returns, so a message that
 * throws (database or Questions down) is NOT committed and is read again: nothing is lost.
 * The flip side is that a message can be processed twice, which the idempotent FactsStore
 * makes harmless.
 *
 * fromBeginning: a brand new group starts at the oldest message. That is what a full replay
 * uses: empty the scoring tables, reset the group's offsets to the beginning, start Scoring,
 * and it rebuilds everything (walkthrough exercise).
 */
@Injectable()
export class EventsConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(EventsConsumer.name);
  private readonly consumer: Consumer = createKafka(`${ServiceName.Scoring}-consumer`).consumer({
    groupId: SCORING_CONSUMER_GROUP,
  });

  constructor(private readonly scoring: ScoringService) {}

  /** Not awaited: the HTTP API and /health start even if Kafka needs a moment (kafkajs keeps retrying). */
  onApplicationBootstrap(): void {
    void this.start().catch((err: Error) => this.logger.error(`Kafka consumer stopped: ${err.message}`));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.consumer.disconnect();
  }

  private async start(): Promise<void> {
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: [KafkaTopic.GameEvents, KafkaTopic.AnswersSubmitted], fromBeginning: true });
    await this.consumer.run({
      // One message at a time per partition, in order. Partitions are keyed by gameId, so
      // the events of one game are handled in the order Game (or the gateway) wrote them.
      eachMessage: async ({ topic, partition, message }) => {
        const event = parseEnvelope(message.value);
        if (!event || event.version > EVENT_VERSION) {
          this.logger.warn(`Skipping a message I can't read: ${topic}[${partition}] offset ${message.offset}`);
          return; // a "poison" message must not block the partition forever
        }
        await this.scoring.handle(event, { partition, offset: message.offset });
      },
    });
    this.logger.log(`Consuming ${KafkaTopic.GameEvents} and ${KafkaTopic.AnswersSubmitted} as group "${SCORING_CONSUMER_GROUP}"`);
  }
}
