import { Logger } from '@nestjs/common';
import { EVENT_VERSION, type EventEnvelope, type KafkaTopic } from '@quizpub/contracts';
import { Kafka, logLevel, Partitioners, type LogEntry, type Producer } from 'kafkajs';
import { env } from '../env';

/**
 * Small helpers around kafkajs, shared by every service that talks to Kafka
 * (Game and Gateway produce, Scoring consumes and produces).
 *
 * We use kafkajs directly instead of Nest's Kafka "microservice transport": the code that
 * reads and writes Kafka stays visible (consumer groups, keys, offsets), which is the point
 * of this milestone.
 */

/**
 * A Kafka client for this service. Brokers come from KAFKA_BROKERS (comma-separated host:port).
 *
 * `retries`: how many times kafkajs retries a failed request, waiting longer each time
 * (300 ms, 600 ms, ... up to 30 s). The default of 10 rides out a Kafka restart of a few
 * minutes, which suits a background consumer. Code that answers a user (the gateway) or
 * that has its own retry loop (Game's outbox) passes a small number, so it fails fast.
 */
export function createKafka(clientId: string, { retries = 10 }: { retries?: number } = {}): Kafka {
  return new Kafka({
    clientId,
    brokers: env('KAFKA_BROKERS', 'localhost:19094').split(',').map((b) => b.trim()),
    connectionTimeout: 3000,
    retry: { initialRetryTime: 300, retries },
    logLevel: logLevel.WARN,
    logCreator: nestLogCreator,
  });
}

/** Builds the envelope every QuizPub event travels in (see contracts/messaging.ts and events.ts). */
export function envelope<TType extends string, TPayload>(
  type: TType,
  gameId: string,
  payload: TPayload,
  occurredAt: Date = new Date(),
): EventEnvelope<TType, TPayload> {
  return { type, version: EVENT_VERSION, gameId, occurredAt: occurredAt.toISOString(), payload };
}

/** Parses a Kafka message value into an envelope, or null if it isn't one (consumers skip it). */
export function parseEnvelope(value: Buffer | null): EventEnvelope | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value.toString('utf8')) as Partial<EventEnvelope>;
    if (typeof parsed.type !== 'string' || typeof parsed.gameId !== 'string' || typeof parsed.version !== 'number') {
      return null;
    }
    return parsed as EventEnvelope;
  } catch {
    return null;
  }
}

/**
 * Publishes events to Kafka. The key of every message is the event's gameId, so all the
 * events of one game go to the same partition and keep their order.
 *
 * Producer settings:
 *  - acks -1 (all in-sync replicas): send() resolves only when the event is safely stored;
 *  - maxInFlightRequests 1: a retried batch can't overtake the next one, so order holds.
 *
 * A retry after a network blip can still store an event twice ("at least once"). Kafka's
 * idempotent producer would prevent that, but kafkajs then wants to retry forever, which
 * would leave a player's request hanging while Kafka is down. We accept duplicates instead
 * and make the consumer idempotent: Scoring stores every fact by a natural key, so a
 * second copy changes nothing. We need that anyway, because consumers can also read a
 * message twice after a crash.
 */
export class EventPublisher {
  private readonly logger = new Logger(EventPublisher.name);
  private readonly producer: Producer;
  private connecting?: Promise<void>;

  constructor(kafka: Kafka) {
    this.producer = kafka.producer({
      maxInFlightRequests: 1,
      // The Java-compatible partitioner: the same key goes to the same partition as with any Java client.
      createPartitioner: Partitioners.DefaultPartitioner,
    });
  }

  /** Writes the events in the given order. Resolves when Kafka has stored all of them. */
  async publish(topic: KafkaTopic, events: EventEnvelope[]): Promise<void> {
    if (events.length === 0) return;
    await this.connect();
    await this.producer.send({
      topic,
      acks: -1,
      messages: events.map((e) => ({
        key: e.gameId,
        value: JSON.stringify(e),
        headers: { type: e.type, version: String(e.version) },
      })),
    });
  }

  /** Connects on first use; every caller waits for the same connection attempt. */
  connect(): Promise<void> {
    this.connecting ??= this.producer.connect().catch((err: Error) => {
      this.connecting = undefined;
      this.logger.error(`Cannot connect the Kafka producer: ${err.message}`);
      throw err;
    });
    return this.connecting;
  }

  async disconnect(): Promise<void> {
    if (this.connecting) await this.producer.disconnect().catch(() => undefined);
    this.connecting = undefined;
  }
}

/** Sends kafkajs's own log lines to the Nest logger, so they look like every other log line. */
function nestLogCreator() {
  const logger = new Logger('kafkajs');
  return ({ level, log }: LogEntry) => {
    const { message, ...extra } = log;
    const text = `${message} ${JSON.stringify(extra)}`;
    if (level === logLevel.ERROR) logger.error(text);
    else if (level === logLevel.WARN) logger.warn(text);
    else logger.log(text);
  };
}
