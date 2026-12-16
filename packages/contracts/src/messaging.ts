/**
 * Kafka topics. The key of every message is the gameId, so all events of one
 * game stay ordered in a single partition.
 */
export const KafkaTopic = {
  GameEvents: 'game.events',
  AnswersSubmitted: 'answers.submitted',
  LeaderboardUpdated: 'leaderboard.updated',
  GameResults: 'game.results',
} as const;
export type KafkaTopic = (typeof KafkaTopic)[keyof typeof KafkaTopic];

export const KAFKA_TOPIC_PARTITIONS = 3;

/**
 * RabbitMQ (work queue). Scoring sends one job per finished game; the gateways compete for
 * the jobs (each job is handled by exactly one gateway instance), render the results card
 * with the FaaS function and push it to the room. A job that fails is dead-lettered.
 */
export const Rabbit = {
  /** Direct exchange for background jobs. */
  JobsExchange: 'quizpub.jobs',
  /** Routing key and queue name of the "render the results card" job. */
  ResultsCardQueue: 'results-card.render',
  /** Dead-letter exchange and queue: jobs that failed are parked here for inspection. */
  DeadLetterExchange: 'quizpub.dlx',
  ResultsCardDeadLetterQueue: 'results-card.render.dlq',
} as const;

/**
 * Envelope shared by every Kafka event. `version` lets consumers handle schema
 * changes. The payload types are in events.ts.
 */
export interface EventEnvelope<TType extends string = string, TPayload = unknown> {
  type: TType;
  version: number;
  gameId: string;
  occurredAt: string;
  correlationId?: string;
  payload: TPayload;
}
