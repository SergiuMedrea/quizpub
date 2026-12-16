/** Lifecycle of a quiz room: LOBBY -> QUESTION_OPEN -> QUESTION_CLOSED -> ... -> FINISHED. */
export const GameState = {
  Lobby: 'LOBBY',
  QuestionOpen: 'QUESTION_OPEN',
  QuestionClosed: 'QUESTION_CLOSED',
  Finished: 'FINISHED',
} as const;
export type GameState = (typeof GameState)[keyof typeof GameState];

/** Roles carried in the `role` claim of every JWT (see auth.ts). */
export const Role = {
  Host: 'host',
  Player: 'player',
  Service: 'service',
} as const;
export type Role = (typeof Role)[keyof typeof Role];
