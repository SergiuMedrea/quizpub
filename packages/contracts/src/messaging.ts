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

/** RabbitMQ exchanges and queues used for quick match. */
export const Rabbit = {
  MatchmakingExchange: 'matchmaking',
  MatchmakingRequestsQueue: 'matchmaking.requests',
  MatchmakingResultsExchange: 'matchmaking.results',
  MatchmakingDeadLetterQueue: 'matchmaking.dlq',
} as const;

/**
 * Envelope shared by every event. `version` lets consumers handle schema
 * changes; payload types are added per event in later milestones.
 */
export interface EventEnvelope<TType extends string = string, TPayload = unknown> {
  type: TType;
  version: number;
  gameId: string;
  occurredAt: string;
  correlationId?: string;
  payload: TPayload;
}
