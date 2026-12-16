import type { AccessTokenResponse } from './auth';
import type { GameState } from './game';

/**
 * Room codes are what players type on their phones, so they leave out characters
 * that are easy to mix up: no 0/O, no 1/I/L.
 */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

/** How many questions a room plays when the host doesn't say. */
export const DEFAULT_QUESTIONS_PER_GAME = 10;

/** A room stops accepting players at this size. */
export const MAX_PLAYERS_PER_ROOM = 50;

/** What the host can tell a running room to do (POST /rooms/{id}/start, /next, /end on the gateway). */
export const RoomCommand = {
  /** LOBBY -> QUESTION_OPEN (first question). */
  Start: 'start',
  /** QUESTION_CLOSED -> QUESTION_OPEN (next question) or FINISHED after the last one. On an open question it skips: closes it first. */
  Next: 'next',
  /** Any state -> FINISHED. */
  End: 'end',
} as const;
export type RoomCommand = (typeof RoomCommand)[keyof typeof RoomCommand];

/** A player in a room, as everyone in the room may see it. */
export interface PlayerDto {
  /** Same value as the `sub` claim of the player's guest token. */
  id: string;
  nickname: string;
  joinedAt: string;
}

/**
 * The question on screen right now. Never contains the correct answer: the plan's rule
 * is that the correct option does not leave the backend before the question closes
 * (Scoring reveals it from milestone 4 on).
 */
export interface CurrentQuestionDto {
  /** 1-based, for "Question 3 of 10". */
  number: number;
  questionId: string;
  text: string;
  options: string[];
  timeLimitSeconds: number;
  openedAt: string;
  /** When the timer runs out. Compare with `serverTime` rather than the phone's clock. */
  closesAt: string;
  /** True once the timer ran out or the host moved on. */
  closed: boolean;
}

/** GET /rooms/{id}: everything a host screen or a phone needs to draw the room (and to recover after a reconnect). */
export interface RoomDto {
  id: string;
  code: string;
  state: GameState;
  hostId: string;
  packId: string;
  packName: string;
  /** How many questions this game plays. */
  questionCount: number;
  currentQuestion: CurrentQuestionDto | null;
  players: PlayerDto[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** The server's clock when this response was made, so clients can compute the time left. */
  serverTime: string;
}

/** Body of POST /rooms (host). */
export interface CreateRoomRequest {
  packId: string;
  /** Defaults to DEFAULT_QUESTIONS_PER_GAME, or the pack size if the pack is smaller. */
  questionCount?: number;
}

/** Body of POST /rooms/{code}/join on the gateway (public). */
export interface JoinRoomRequest {
  nickname: string;
}

/** Response of POST /rooms/{code}/join: a guest token scoped to the room, plus the room itself. */
export interface JoinRoomResponse extends AccessTokenResponse {
  playerId: string;
  room: RoomDto;
}

/** Body of POST /rooms/{code}/players on the Game service (service role: only the gateway calls it). */
export interface AddPlayerRequest {
  playerId: string;
  nickname: string;
}

/** Body of POST /rooms/{id}/commands on the Game service (host). */
export interface RoomCommandRequest {
  command: RoomCommand;
}
