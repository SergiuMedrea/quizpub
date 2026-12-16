import { Logger } from '@nestjs/common';
import { Rabbit } from '@quizpub/contracts';
import { connect, type Channel, type ChannelModel, type ConfirmChannel } from 'amqplib';
import { env } from '../env';

/**
 * Small helpers around amqplib, shared by Scoring (publishes jobs) and the Gateway (consumes them).
 *
 * Topology (declared by both sides, declarations are idempotent):
 *
 *   quizpub.jobs (direct) --results-card.render--> results-card.render (durable queue)
 *                                                      | rejected / failed
 *                                                      v
 *   quizpub.dlx (fanout) -----------------------> results-card.render.dlq
 */
export async function assertJobsTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(Rabbit.DeadLetterExchange, 'fanout', { durable: true });
  await channel.assertQueue(Rabbit.ResultsCardDeadLetterQueue, { durable: true });
  await channel.bindQueue(Rabbit.ResultsCardDeadLetterQueue, Rabbit.DeadLetterExchange, '');

  await channel.assertExchange(Rabbit.JobsExchange, 'direct', { durable: true });
  await channel.assertQueue(Rabbit.ResultsCardQueue, {
    durable: true,
    arguments: { 'x-dead-letter-exchange': Rabbit.DeadLetterExchange },
  });
  await channel.bindQueue(Rabbit.ResultsCardQueue, Rabbit.JobsExchange, Rabbit.ResultsCardQueue);
}

/** Opens a connection to RABBITMQ_URL. The caller reconnects if it drops. */
export function connectRabbit(): Promise<ChannelModel> {
  return connect(env('RABBITMQ_URL', 'amqp://quizpub:quizpub@localhost:15673'));
}

/**
 * Publishes persistent JSON messages to the jobs exchange through a confirm channel:
 * publish() resolves only when RabbitMQ has taken responsibility for the message.
 * Connects lazily and reconnects on the next publish after a failure.
 */
export class JobPublisher {
  private readonly logger = new Logger(JobPublisher.name);
  private channel?: Promise<ConfirmChannel>;
  private connection?: ChannelModel;

  async publish(routingKey: string, message: unknown): Promise<void> {
    const channel = await this.open();
    const body = Buffer.from(JSON.stringify(message));
    await new Promise<void>((resolve, reject) => {
      channel.publish(Rabbit.JobsExchange, routingKey, body, { persistent: true, contentType: 'application/json' }, (err) =>
        err ? reject(err) : resolve(),
      );
    });
  }

  async close(): Promise<void> {
    await this.connection?.close().catch(() => undefined);
    this.connection = undefined;
    this.channel = undefined;
  }

  private open(): Promise<ConfirmChannel> {
    this.channel ??= (async () => {
      const connection = await connectRabbit();
      const reset = () => {
        this.connection = undefined;
        this.channel = undefined;
      };
      connection.on('close', reset);
      connection.on('error', (err: Error) => this.logger.warn(`RabbitMQ: ${err.message}`));
      this.connection = connection;
      const channel = await connection.createConfirmChannel();
      await assertJobsTopology(channel);
      return channel;
    })().catch((err: Error) => {
      this.channel = undefined;
      this.logger.error(`Cannot connect to RabbitMQ: ${err.message}`);
      throw err;
    });
    return this.channel;
  }
}
