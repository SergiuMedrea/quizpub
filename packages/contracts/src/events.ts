import type { EventEnvelope } from './messaging';

/**
 * Kafka event schemas (milestone 4).
 *
 * Every message on every topic is an EventEnvelope: { type, version, gameId, occurredAt, payload }.
 * The Kafka key is always the gameId (= the room id: one room plays one game), so all events
 * of one game land in the same partition of a topic and are read in the order they were written.
 *
 * Schema rules: a consumer ignores types it doesn't know and versions newer than it understands,
 * so a producer can add events (or a v2 of an event) without breaking older consumers.
 */

/** Current schema version of every event below. */
export const EVENT_VERSION = 1;

// ------------------------------------------------------------- game.events (producer: Game)

export const GameEventType = {
  RoomCreated: 'RoomCreated',
  PlayerJoined: 'PlayerJoined',
  QuestionOpened: 'QuestionOpened',
  QuestionClosed: 'QuestionClosed',
  GameFinished: 'GameFinished',
} as const;
export type GameEventType = (typeof GameEventType)[keyof typeof GameEventType];

export interface RoomCreatedPayload {
  code: string;
  /** Scoring uses it to let the host read the leaderboard of their own game. */
  hostId: string;
  packId: string;
  packName: string;
}

export interface PlayerJoinedPayload {
  playerId: string;
  nickname: string;
}

export interface QuestionOpenedPayload {
  questionId: string;
  /** 0-based position of the question in this game. */
  roundIndex: number;
  openedAt: string;
  /** openedAt + durationMs: the deadline for answers (unless the host closes the question earlier). */
  closesAt: string;
  durationMs: number;
}

export interface QuestionClosedPayload {
  questionId: string;
  roundIndex: number;
  /** When the timer ran out, or earlier if the host skipped the question or ended the game. */
  closedAt: string;
}

export interface GameFinishedPayload {
  finishedAt: string;
  /** How many questions were actually opened (fewer than planned if the host ended early). */
  questionsPlayed: number;
}

export type RoomCreatedEvent = EventEnvelope<typeof GameEventType.RoomCreated, RoomCreatedPayload>;
export type PlayerJoinedEvent = EventEnvelope<typeof GameEventType.PlayerJoined, PlayerJoinedPayload>;
export type QuestionOpenedEvent = EventEnvelope<typeof GameEventType.QuestionOpened, QuestionOpenedPayload>;
export type QuestionClosedEvent = EventEnvelope<typeof GameEventType.QuestionClosed, QuestionClosedPayload>;
export type GameFinishedEvent = EventEnvelope<typeof GameEventType.GameFinished, GameFinishedPayload>;

/** Anything Game writes to game.events. Switch on `type` to get the right payload. */
export type GameEvent =
  | RoomCreatedEvent
  | PlayerJoinedEvent
  | QuestionOpenedEvent
  | QuestionClosedEvent
  | GameFinishedEvent;

// ------------------------------------------------------ answers.submitted (producer: Gateway)

export const AnswerEventType = { AnswerSubmitted: 'AnswerSubmitted' } as const;

export interface AnswerSubmittedPayload {
  playerId: string;
  questionId: string;
  /** Index into the question's options. */
  choice: number;
  /** Stamped by the gateway when the request arrived. Scoring compares it with the question's deadline. */
  submittedAt: string;
}

export type AnswerSubmittedEvent = EventEnvelope<typeof AnswerEventType.AnswerSubmitted, AnswerSubmittedPayload>;

// ------------------------------------- leaderboard.updated and game.results (producer: Scoring)

export const ScoringEventType = {
  LeaderboardUpdated: 'LeaderboardUpdated',
  GameResults: 'GameResults',
} as const;

/** One line of a leaderboard. Equal scores share a rank (1, 2, 2, 4). */
export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  nickname: string;
  score: number;
}

export interface LeaderboardUpdatedPayload {
  /** The question whose closing (or late answers) caused this update; null if none closed yet. */
  questionId: string | null;
  /** Grows by one with every change of this game's leaderboard; consumers keep the highest. */
  version: number;
  /** The top 10, with how many points each player gained since the previous version. */
  top: Array<LeaderboardEntry & { delta: number }>;
}

export interface GameResultsPayload {
  version: number;
  finishedAt: string;
  /** Every player, best first. */
  ranking: LeaderboardEntry[];
}

export type LeaderboardUpdatedEvent = EventEnvelope<typeof ScoringEventType.LeaderboardUpdated, LeaderboardUpdatedPayload>;
export type GameResultsEvent = EventEnvelope<typeof ScoringEventType.GameResults, GameResultsPayload>;
