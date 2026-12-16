import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  AnswerEventType,
  GameEventType,
  type AnswerSubmittedPayload,
  type EventEnvelope,
  type GameFinishedPayload,
  type PlayerJoinedPayload,
  type QuestionClosedPayload,
  type QuestionOpenedPayload,
  type RoomCreatedPayload,
} from '@quizpub/contracts';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import { ScoringAnswer } from '../facts/answer.entity';
import { ScoringGame } from '../facts/game.entity';
import { ScoringPlayer } from '../facts/player.entity';
import { ScoringRound } from '../facts/round.entity';
import type { ScoringFacts } from './scoring-rules';

/** Where a message came from in Kafka. */
export interface KafkaPosition {
  partition: number;
  offset: string;
}

/**
 * Stores the facts that Kafka events carry, in the scoring database, so that a message
 * read twice changes nothing the second time (idempotent consumer):
 *
 *   RoomCreated, PlayerJoined, QuestionOpened, AnswerSubmitted -> INSERT ... ON CONFLICT DO NOTHING
 *   QuestionClosed, GameFinished                               -> UPDATE ... WHERE <column> IS NULL
 *
 * Kafka delivers "at least once" (after a crash or a rebalance, some messages come again),
 * so this is what turns at-least-once delivery into exactly-once scoring.
 */
@Injectable()
export class FactsStore {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Saves one event. Returns false for types this version of Scoring doesn't know
   * (they are skipped, so producers may add new event types without breaking us).
   */
  async record(event: EventEnvelope, position: KafkaPosition): Promise<boolean> {
    const m = this.dataSource.manager;
    const gameId = event.gameId;

    switch (event.type) {
      case GameEventType.RoomCreated: {
        const p = event.payload as RoomCreatedPayload;
        await insertIgnore(m, ScoringGame, { id: gameId, code: p.code, hostId: p.hostId, packName: p.packName });
        return true;
      }
      case GameEventType.PlayerJoined: {
        const p = event.payload as PlayerJoinedPayload;
        await insertIgnore(m, ScoringPlayer, { gameId, playerId: p.playerId, nickname: p.nickname });
        return true;
      }
      case GameEventType.QuestionOpened: {
        const p = event.payload as QuestionOpenedPayload;
        await insertIgnore(m, ScoringRound, {
          gameId,
          roundIndex: p.roundIndex,
          questionId: p.questionId,
          openedAt: new Date(p.openedAt),
          closesAt: new Date(p.closesAt),
          closedAt: null,
        });
        return true;
      }
      case GameEventType.QuestionClosed: {
        const p = event.payload as QuestionClosedPayload;
        await m.update(ScoringRound, { gameId, roundIndex: p.roundIndex, closedAt: IsNull() }, { closedAt: new Date(p.closedAt) });
        return true;
      }
      case GameEventType.GameFinished: {
        const p = event.payload as GameFinishedPayload;
        await m.update(ScoringGame, { id: gameId, finishedAt: IsNull() }, { finishedAt: new Date(p.finishedAt) });
        return true;
      }
      case AnswerEventType.AnswerSubmitted: {
        const p = event.payload as AnswerSubmittedPayload;
        await insertIgnore(m, ScoringAnswer, {
          gameId,
          playerId: p.playerId,
          questionId: p.questionId,
          choice: p.choice,
          submittedAt: new Date(p.submittedAt),
          kafkaPartition: position.partition,
          kafkaOffset: position.offset,
        });
        return true;
      }
      default:
        return false;
    }
  }

  /** Everything known about a game, in the shape the pure scoring function wants. Null if RoomCreated wasn't seen yet. */
  async load(gameId: string, m: EntityManager = this.dataSource.manager): Promise<{ game: ScoringGame; facts: ScoringFacts } | null> {
    const game = await m.findOneBy(ScoringGame, { id: gameId });
    if (!game) return null;
    // One query after the other, not Promise.all: inside a transaction all queries share ONE
    // database connection, and pg can't run two queries on one connection at the same time.
    const players = await m.find(ScoringPlayer, { where: { gameId }, order: { nickname: 'ASC' } });
    const rounds = await m.find(ScoringRound, { where: { gameId }, order: { roundIndex: 'ASC' } });
    const answers = await m.find(ScoringAnswer, { where: { gameId } });
    return {
      game,
      facts: {
        finished: game.finishedAt !== null,
        players: players.map((p) => ({ playerId: p.playerId, nickname: p.nickname })),
        rounds: rounds.map((r) => ({
          roundIndex: r.roundIndex,
          questionId: r.questionId,
          openedAt: r.openedAt,
          closesAt: r.closesAt,
          closedAt: r.closedAt,
        })),
        answers: answers.map((a) => ({
          playerId: a.playerId,
          questionId: a.questionId,
          choice: a.choice,
          submittedAt: a.submittedAt,
        })),
      },
    };
  }
}

/** INSERT ... ON CONFLICT DO NOTHING: the first copy of a fact wins, later copies are ignored. */
async function insertIgnore<T extends object>(m: EntityManager, entity: new () => T, values: Partial<T>): Promise<void> {
  await m.createQueryBuilder().insert().into(entity).values(values as never).orIgnore().execute();
}
