import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ServiceName, type EventEnvelope, type KafkaTopic } from '@quizpub/contracts';
import { createKafka, EventPublisher } from '@quizpub/nest-common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { OutboxEvent } from './outbox-event.entity';

/** How often the relay looks for unsent events even if nobody poked it (e.g. after Kafka was down). */
const POLL_INTERVAL_MS = 1000;
/** Events sent per Kafka request. */
const BATCH_SIZE = 100;
/** Any fixed number: the id of the Postgres advisory lock that lets only one relay publish at a time. */
const RELAY_LOCK_ID = 4_040_001;

/**
 * Transactional outbox for game.events.
 *
 * The problem it solves: Game must change its database AND tell Kafka. Two separate systems
 * can't share a transaction. If we published first and then the database update failed,
 * Scoring would hear about a question that never opened; if we updated first and then
 * crashed before publishing, Scoring would never hear about it, and a replay would differ.
 *
 * The fix:
 *   1. add(): inside the state-change transaction, insert the event into the `outbox` table.
 *      The database guarantees "state change and event" are saved together, or not at all.
 *   2. The relay (below) reads unsent rows in id order, publishes them, marks them sent.
 *      If Kafka is down, the rows wait and the relay tries again every second.
 *
 * Delivery is "at least once": if Game crashes after Kafka stored a batch but before the
 * rows were marked sent, that batch is sent again. Consumers must therefore be idempotent,
 * and Scoring is (it stores facts by natural keys, see scoring.service.ts).
 */
@Injectable()
export class OutboxService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxService.name);
  /** Few retries inside kafkajs: the relay has its own retry loop (every POLL_INTERVAL_MS). */
  private readonly publisher = new EventPublisher(createKafka(`${ServiceName.Game}-outbox`, { retries: 2 }));
  private timer?: NodeJS.Timeout;
  private draining = false;
  private drainAgain = false;
  private lastError?: string;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  // ------------------------------------------------------------------ write side

  /** Queues events in the caller's transaction. Call flushSoon() after the transaction commits. */
  async add(manager: EntityManager, topic: KafkaTopic, ...events: EventEnvelope[]): Promise<void> {
    if (events.length === 0) return;
    // (The cast only tells TypeORM's insert typing that a jsonb column may hold any object.)
    await manager.insert(OutboxEvent, events.map((event) => ({ topic, event })) as QueryDeepPartialEntity<OutboxEvent>[]);
  }

  /** Publish now instead of at the next poll, so events reach Kafka within milliseconds. */
  flushSoon(): void {
    setImmediate(() => void this.drain());
  }

  // ------------------------------------------------------------------- relay side

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.drain(), POLL_INTERVAL_MS);
    this.flushSoon(); // events left over from before a restart
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.publisher.disconnect();
  }

  /** Publishes batches until nothing is left. Only one drain runs at a time in this process. */
  private async drain(): Promise<void> {
    if (this.draining) {
      this.drainAgain = true; // someone poked while we were busy: go round once more
      return;
    }
    this.draining = true;
    try {
      let sent: number;
      do {
        this.drainAgain = false;
        sent = await this.publishBatch();
      } while (sent === BATCH_SIZE || this.drainAgain);
      if (this.lastError) {
        this.logger.log('Kafka is reachable again, outbox is flowing');
        this.lastError = undefined;
      }
    } catch (err) {
      const message = (err as Error).message;
      // Log once per kind of failure, not every second while Kafka is down.
      if (message !== this.lastError) this.logger.warn(`Outbox publish failed, will retry: ${message}`);
      this.lastError = message;
    } finally {
      this.draining = false;
    }
  }

  /**
   * One batch in one transaction. The advisory lock makes sure that with several Game
   * replicas only one relay publishes at a time, so two replicas can't send rows 1-100
   * and 101-200 in parallel and mix up the order. The other replicas skip this round.
   */
  private publishBatch(): Promise<number> {
    return this.dataSource.transaction(async (m) => {
      const [{ locked }] = (await m.query('SELECT pg_try_advisory_xact_lock($1) AS locked', [RELAY_LOCK_ID])) as Array<{
        locked: boolean;
      }>;
      if (!locked) return 0;

      const rows = await m.find(OutboxEvent, {
        where: { publishedAt: IsNull() },
        order: { id: 'ASC' },
        take: BATCH_SIZE,
      });
      if (rows.length === 0) return 0;

      // Consecutive rows of the same topic go out in one request, in order.
      for (const group of groupByTopic(rows)) {
        await this.publisher.publish(group.topic, group.events);
      }
      await m.update(OutboxEvent, { id: In(rows.map((r) => r.id)) }, { publishedAt: new Date() });
      this.logger.debug(`Published ${rows.length} event(s)`);
      return rows.length;
    });
  }
}

function groupByTopic(rows: OutboxEvent[]): Array<{ topic: KafkaTopic; events: EventEnvelope[] }> {
  const groups: Array<{ topic: KafkaTopic; events: EventEnvelope[] }> = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.topic === row.topic) last.events.push(row.event);
    else groups.push({ topic: row.topic, events: [row.event] });
  }
  return groups;
}
