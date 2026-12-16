import { Injectable, Logger, RequestTimeoutException } from '@nestjs/common';
import {
  AnswerEventType,
  GameEventType,
  KafkaTopic,
  ServiceName,
  type AnswerSubmittedPayload,
  type EventEnvelope,
  type LeaderboardEntry,
  type PlayerJoinedPayload,
  type QuestionClosedPayload,
  type QuestionOpenedPayload,
} from '@quizpub/contracts';
import { createKafka, parseEnvelope } from '@quizpub/nest-common';
import { randomUUID } from 'node:crypto';
import { rank, type ScoringFacts } from './scoring-rules';
import { ScoringService } from './scoring.service';

/** Give up if Kafka can't be read to the end in this time. */
const REPLAY_TIMEOUT_MS = 20_000;

/**
 * Replay check: rebuilding a game from Kafka must give the same result.
 *
 * check() reads game.events and answers.submitted from the very first message with a
 * throwaway consumer group (so it doesn't move the real "scoring" group's offsets), keeps
 * the messages of one game, rebuilds that game's facts IN MEMORY with the same rules as
 * FactsStore (first copy wins), scores them with the same pure function, and returns both
 * leaderboards. Nothing in the database or Redis is touched.
 */
@Injectable()
export class ReplayService {
  private readonly logger = new Logger(ReplayService.name);
  private readonly kafka = createKafka(`${ServiceName.Scoring}-replay`);

  constructor(private readonly scoring: ScoringService) {}

  async replay(gameId: string): Promise<{ ranking: LeaderboardEntry[]; messagesRead: number }> {
    const topics = [KafkaTopic.GameEvents, KafkaTopic.AnswersSubmitted];
    const events: EventEnvelope[] = [];

    // 1. Where does each partition end right now? We read up to there and stop.
    const admin = this.kafka.admin();
    await admin.connect();
    const remaining = new Map<string, bigint>(); // "topic:partition" -> last offset to read
    for (const topic of topics) {
      for (const p of await admin.fetchTopicOffsets(topic)) {
        if (BigInt(p.high) > BigInt(p.low)) remaining.set(`${topic}:${p.partition}`, BigInt(p.high) - 1n);
      }
    }

    // 2. Read everything from the beginning with a group nobody else uses.
    const groupId = `scoring-replay-${randomUUID()}`;
    const consumer = this.kafka.consumer({ groupId });
    let messagesRead = 0;
    try {
      await consumer.connect();
      await consumer.subscribe({ topics, fromBeginning: true });
      await new Promise<void>((resolve, reject) => {
        if (remaining.size === 0) return resolve();
        const timer = setTimeout(() => reject(new RequestTimeoutException('Replay took too long')), REPLAY_TIMEOUT_MS);
        consumer
          .run({
            eachMessage: async ({ topic, partition, message }) => {
              messagesRead++;
              if (message.key?.toString() === gameId) {
                const event = parseEnvelope(message.value);
                if (event) events.push(event);
              }
              const key = `${topic}:${partition}`;
              const last = remaining.get(key);
              if (last !== undefined && BigInt(message.offset) >= last) remaining.delete(key);
              if (remaining.size === 0) {
                clearTimeout(timer);
                resolve();
              }
            },
          })
          .catch(reject);
      });
    } finally {
      await consumer.disconnect();
      await admin.deleteGroups([groupId]).catch(() => undefined);
      await admin.disconnect();
    }

    // 3. Same rules as the live path, then the same pure scoring function.
    const facts = buildFacts(events);
    const ranking = rank(await this.scoring.score(facts));
    this.logger.log(`Replayed game ${gameId}: ${events.length} of its events among ${messagesRead} messages`);
    return { ranking, messagesRead };
  }
}

/**
 * Rebuilds a game's facts from its events, with the same rules as FactsStore:
 * the first copy of a player, round or answer wins; closing and finishing happen once.
 * Answers and game events come from different topics, so their relative order is not
 * known; the scoring function doesn't need it.
 */
export function buildFacts(events: EventEnvelope[]): ScoringFacts {
  const facts: ScoringFacts = { finished: false, players: [], rounds: [], answers: [] };
  for (const e of events) {
    switch (e.type) {
      case GameEventType.PlayerJoined: {
        const p = e.payload as PlayerJoinedPayload;
        if (!facts.players.some((x) => x.playerId === p.playerId)) facts.players.push({ playerId: p.playerId, nickname: p.nickname });
        break;
      }
      case GameEventType.QuestionOpened: {
        const p = e.payload as QuestionOpenedPayload;
        if (!facts.rounds.some((r) => r.roundIndex === p.roundIndex)) {
          facts.rounds.push({
            roundIndex: p.roundIndex,
            questionId: p.questionId,
            openedAt: new Date(p.openedAt),
            closesAt: new Date(p.closesAt),
            closedAt: null,
          });
        }
        break;
      }
      case GameEventType.QuestionClosed: {
        const p = e.payload as QuestionClosedPayload;
        const round = facts.rounds.find((r) => r.roundIndex === p.roundIndex);
        if (round && round.closedAt === null) round.closedAt = new Date(p.closedAt);
        break;
      }
      case GameEventType.GameFinished:
        facts.finished = true;
        break;
      case AnswerEventType.AnswerSubmitted: {
        const p = e.payload as AnswerSubmittedPayload;
        if (!facts.answers.some((a) => a.playerId === p.playerId && a.questionId === p.questionId)) {
          facts.answers.push({ playerId: p.playerId, questionId: p.questionId, choice: p.choice, submittedAt: new Date(p.submittedAt) });
        }
        break;
      }
    }
  }
  facts.players.sort((a, b) => a.nickname.localeCompare(b.nickname));
  return facts;
}
