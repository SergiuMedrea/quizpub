import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import {
  API_PREFIX,
  EVENT_VERSION,
  Rabbit,
  ResultsCardReady,
  type ResultsCardFunctionResult,
  type ResultsCardJob,
  type ResultsCardReadyEvent,
} from '@quizpub/contracts';
import { assertJobsTopology, connectRabbit, env } from '@quizpub/nest-common';
import type { Channel, ChannelModel, ConsumeMessage } from 'amqplib';
import { INSTANCE, RealtimeGateway } from './realtime.gateway';
import { ResultsCardStore } from './results-card.store';

/**
 * RabbitMQ consumer of the results-card.render work queue (Scoring sends one job per finished game).
 *
 *  - Every gateway instance consumes the same queue: competing consumers, RabbitMQ gives each
 *    job to exactly one of them (prefetch 1 = one job at a time per instance).
 *  - The job is acknowledged only after the card is rendered and stored. If the instance dies
 *    halfway, RabbitMQ gives the job to another instance.
 *  - If rendering fails, the job is rejected without requeue and RabbitMQ moves it to the
 *    dead-letter queue results-card.render.dlq.
 *
 * Rendering is done by the FaaS function results-card (functions/results-card), invoked over HTTP.
 */
@Injectable()
export class ResultsCardWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ResultsCardWorker.name);
  private readonly functionUrl = env(
    'RESULTS_CARD_FUNCTION_URL',
    'http://localhost:15090/2015-03-31/functions/function/invocations',
  );
  private connection?: ChannelModel;
  private stopping = false;

  constructor(
    private readonly store: ResultsCardStore,
    private readonly realtime: RealtimeGateway,
  ) {}

  onApplicationBootstrap(): void {
    void this.start();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    await this.connection?.close().catch(() => undefined);
  }

  /** Connects and consumes; on any connection loss, tries again 5 seconds later. */
  private async start(): Promise<void> {
    try {
      const connection = await connectRabbit();
      this.connection = connection;
      connection.on('error', (err: Error) => this.logger.warn(`RabbitMQ: ${err.message}`));
      connection.on('close', () => this.retry());
      const channel = await connection.createChannel();
      await assertJobsTopology(channel);
      await channel.prefetch(1);
      await channel.consume(Rabbit.ResultsCardQueue, (msg) => msg && void this.handle(channel, msg), { noAck: false });
      this.logger.log(`Consuming ${Rabbit.ResultsCardQueue}`);
    } catch (err) {
      this.logger.warn(`Cannot consume from RabbitMQ: ${(err as Error).message}`);
      this.retry();
    }
  }

  private retry(): void {
    this.connection = undefined;
    if (!this.stopping) setTimeout(() => void this.start(), 5000);
  }

  private async handle(channel: Channel, msg: ConsumeMessage): Promise<void> {
    let job: ResultsCardJob | undefined;
    try {
      job = JSON.parse(msg.content.toString('utf8')) as ResultsCardJob;
      const svg = await this.render(job);
      await this.store.save(job.gameId, svg);
      channel.ack(msg);

      const event: ResultsCardReadyEvent = {
        type: ResultsCardReady,
        version: EVENT_VERSION,
        gameId: job.gameId,
        occurredAt: new Date().toISOString(),
        payload: { url: `/${API_PREFIX}/games/${job.gameId}/results-card` },
      };
      this.realtime.emitToGame(event);
      this.logger.log(`Results card of game ${job.code} rendered on ${INSTANCE}`);
    } catch (err) {
      this.logger.error(`Results card job failed (game ${job?.gameId ?? '?'}): ${(err as Error).message}`);
      channel.nack(msg, false, false); // -> dead-letter queue
    }
  }

  /** Invokes the function (AWS Lambda invoke API, served by the Lambda runtime in the function's container). */
  private async render(job: ResultsCardJob): Promise<string> {
    const res = await fetch(this.functionUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(job),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`function answered ${res.status}`);
    const result = (await res.json()) as Partial<ResultsCardFunctionResult> & { errorMessage?: string };
    if (typeof result.body !== 'string') throw new Error(`function failed: ${result.errorMessage ?? 'no body'}`);
    return result.body;
  }
}
