import type { EventEnvelope } from './messaging';
import type { GameResultsPayload } from './events';

/**
 * Server-side notifications over Socket.IO (gateway, path /socket.io).
 *
 *   1. connect with `auth: { token }` (any QuizPub access token: host or player)
 *   2. emit `join` with `{ gameId }` -> ack `{ ok: true, instance }` or `{ ok: false, error }`
 *      (players: only the game of their guest token; hosts: only their own games)
 *   3. listen to `event`: every Kafka event of that game (PlayerJoined, QuestionOpened,
 *      QuestionClosed, GameFinished, LeaderboardUpdated) plus ResultsCardReady, as an EventEnvelope.
 *
 * The browser then reads details over REST (GET /rooms/{id} for the question text), so the
 * socket only says "something changed", and a reconnecting client simply reads the state again.
 */
export const RealtimeEvent = {
  /** Client -> server. */
  Join: 'join',
  /** Server -> client: one EventEnvelope. */
  Event: 'event',
} as const;

/** Socket.IO room name of a game. */
export const gameRoom = (gameId: string) => `game:${gameId}`;

/** Sent by the gateway when the results card of a finished game is ready (GET /games/{id}/results-card). */
export const ResultsCardReady = 'ResultsCardReady';
export type ResultsCardReadyEvent = EventEnvelope<typeof ResultsCardReady, { url: string }>;

/** RabbitMQ job: render the results card of a finished game (producer: Scoring, consumer: Gateway). */
export interface ResultsCardJob {
  gameId: string;
  code: string;
  packName: string;
  results: GameResultsPayload;
}

/** Event the FaaS function results-card receives (AWS Lambda style), and what it returns. */
export type ResultsCardFunctionEvent = ResultsCardJob;
export interface ResultsCardFunctionResult {
  contentType: 'image/svg+xml';
  body: string;
}
