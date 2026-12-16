import type { LeaderboardEntry } from './events';

/**
 * The points rules (milestone 4). They live in contracts so the frontends (milestone 6)
 * can explain them on screen with the same numbers Scoring uses.
 *
 *   correct, on time:  MinPoints .. MaxPoints, more the faster the answer
 *                      (an instant answer gets MaxPoints, one at the deadline MinPoints)
 *                      + streak bonus: StreakStep for every earlier correct answer in an
 *                        unbroken run, at most StreakMax
 *   wrong, late, early, or no answer:  0 points, and the streak starts again
 */
export const ScoringRules = {
  MaxPoints: 1000,
  MinPoints: 500,
  StreakStep: 100,
  StreakMax: 300,
} as const;

/** What happened to one player's answer to one question. */
export const AnswerOutcome = {
  Correct: 'correct',
  Wrong: 'wrong',
  /** Sent after the deadline (or after the host closed the question). */
  Late: 'late',
  /** Sent before the question was opened (a guessed questionId). */
  Early: 'early',
  NoAnswer: 'no_answer',
  /** The question is still open: not scored yet, and its correct answer stays secret. */
  Pending: 'pending',
} as const;
export type AnswerOutcome = (typeof AnswerOutcome)[keyof typeof AnswerOutcome];

/** Body of POST /games/{id}/answers on the gateway (player). */
export interface SubmitAnswerRequest {
  questionId: string;
  choice: number;
}

/** 202 Accepted answer of POST /games/{id}/answers: the answer is queued in Kafka, not scored yet. */
export interface SubmitAnswerResponse {
  accepted: true;
  gameId: string;
  questionId: string;
  submittedAt: string;
}

/** GET /games/{id}/leaderboard. */
export interface LeaderboardDto {
  gameId: string;
  /** Same counter as in leaderboard.updated events; 0 before any question closed. */
  version: number;
  finished: boolean;
  entries: LeaderboardEntry[];
}

/** One question in a player's result. correctIndex is null while the question is still open. */
export interface RoundResultDto {
  roundIndex: number;
  questionId: string;
  choice: number | null;
  correctIndex: number | null;
  outcome: AnswerOutcome;
  /** Milliseconds from the question opening to the answer, if there was one. */
  elapsedMs: number | null;
  points: number;
  /** Consecutive correct answers up to and including this question. */
  streak: number;
}

/** GET /games/{id}/players/{playerId}/result: one player's score explained question by question. */
export interface PlayerResultDto {
  gameId: string;
  playerId: string;
  nickname: string;
  rank: number;
  score: number;
  totalPlayers: number;
  finished: boolean;
  rounds: RoundResultDto[];
}

/** POST /games/{id}/replay: the leaderboard rebuilt from Kafka compared with the stored one. */
export interface ReplayCheckDto {
  gameId: string;
  /** True when replaying every Kafka event of the game gives exactly the stored scores. */
  identical: boolean;
  messagesRead: number;
  stored: LeaderboardEntry[];
  replayed: LeaderboardEntry[];
}
