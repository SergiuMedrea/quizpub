import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  GameEventType,
  KafkaTopic,
  Rabbit,
  ScoringEventType,
  ServiceName,
  type EventEnvelope,
  type GameResultsPayload,
  type LeaderboardUpdatedPayload,
  type QuestionOpenedPayload,
  type ResultsCardJob,
} from '@quizpub/contracts';
import { createKafka, envelope, EventPublisher, JobPublisher } from '@quizpub/nest-common';
import { DataSource } from 'typeorm';
import { ScoringGame } from '../facts/game.entity';
import { AnswerKeysService } from './answer-keys.service';
import { FactsStore, type KafkaPosition } from './facts.store';
import { LeaderboardStore } from './leaderboard.store';
import { computeScores, isScored, rank, type PlayerScore, type ScoringFacts } from './scoring-rules';

/** How many players a leaderboard.updated event carries. */
const TOP_N = 10;

/**
 * The heart of Scoring. For every Kafka message:
 *
 *   1. record:    store the fact (idempotent, see FactsStore)
 *   2. recompute: load all facts of that game, run the pure scoring function
 *   3. if the scores changed: bump the version, save the scores, update the Redis
 *      sorted set, publish leaderboard.updated (and game.results once the game is over)
 *
 * Recomputing the whole game every time is simple and cheap (at most 50 players times a
 * few dozen questions) and it can't drift: the leaderboard is always exactly what the
 * facts say, whatever order the messages came in.
 */
@Injectable()
export class ScoringService implements OnApplicationShutdown {
  private readonly logger = new Logger(ScoringService.name);
  private readonly publisher = new EventPublisher(createKafka(`${ServiceName.Scoring}-publisher`));
  /** RabbitMQ work queue for background jobs (milestone 5). */
  private readonly jobs = new JobPublisher();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly facts: FactsStore,
    private readonly answerKeys: AnswerKeysService,
    private readonly leaderboards: LeaderboardStore,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.publisher.disconnect();
    await this.jobs.close();
  }

  /** Called by the Kafka consumer for every message of game.events and answers.submitted. */
  async handle(event: EventEnvelope, position: KafkaPosition): Promise<void> {
    const known = await this.facts.record(event, position);
    if (!known) return;

    if (event.type === GameEventType.QuestionOpened) {
      // Fetch the correct answer now, while players think, so closing the question is quick.
      await this.answerKeys.getMany([(event.payload as QuestionOpenedPayload).questionId]);
    }
    const questionId = (event.payload as { questionId?: string }).questionId ?? null;
    await this.recompute(event.gameId, questionId);
  }

  /** Scores every player of the game from the stored facts. See the class comment. */
  async recompute(gameId: string, causedBy: string | null = null): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      // One recompute per game at a time, across all Scoring replicas: Postgres advisory
      // lock on the game id, released automatically at the end of the transaction.
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [gameId]);

      const loaded = await this.facts.load(gameId, m);
      if (!loaded) return; // answers can arrive before RoomCreated during a replay; scored once it arrives
      const { game, facts } = loaded;

      const players = await this.score(facts);
      const scores = Object.fromEntries(players.map((p) => [p.playerId, p.score]));
      // Nothing new to tell anyone, unless the game just finished and its results weren't announced yet.
      const announceResults = !!game.finishedAt && !game.resultsPublished;
      if (sameScores(scores, game.scores) && game.version > 0 && !announceResults) return;

      const version = game.version + 1;
      await m.update(ScoringGame, { id: gameId }, { version, scores, resultsPublished: !!game.finishedAt });
      const ranking = rank(players);
      await this.leaderboards.write(gameId, ranking);

      // Publish inside the transaction: if Kafka fails, the transaction rolls back, the
      // consumer retries the message, and the update is published then (at least once).
      const top: LeaderboardUpdatedPayload['top'] = ranking.slice(0, TOP_N).map((e) => ({
        ...e,
        delta: e.score - (game.scores[e.playerId] ?? 0),
      }));
      await this.publisher.publish(KafkaTopic.LeaderboardUpdated, [
        envelope(ScoringEventType.LeaderboardUpdated, gameId, { questionId: causedBy, version, top }),
      ]);
      if (game.finishedAt) {
        const results: GameResultsPayload = { version, finishedAt: game.finishedAt.toISOString(), ranking };
        await this.publisher.publish(KafkaTopic.GameResults, [envelope(ScoringEventType.GameResults, gameId, results)]);
        // A job, not an event: exactly one gateway must render the card, so it goes to a
        // RabbitMQ work queue (competing consumers, ack, dead-lettering) instead of Kafka.
        const job: ResultsCardJob = { gameId, code: game.code, packName: game.packName, results };
        await this.jobs.publish(Rabbit.ResultsCardQueue, job);
      }
      this.logger.log(
        `Game ${game.code} leaderboard v${version}: ${ranking.map((e) => `${e.nickname} ${e.score}`).join(', ') || 'no players'}`,
      );
    });
  }

  /** Runs the pure scoring function with the answer keys of every closed question. */
  async score(facts: ScoringFacts): Promise<PlayerScore[]> {
    const closed = facts.rounds.filter((r) => isScored(r, facts.finished)).map((r) => r.questionId);
    return computeScores(facts, await this.answerKeys.getMany(closed));
  }
}

function sameScores(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}
