import {
  AnswerOutcome,
  ScoringRules,
  type LeaderboardEntry,
  type RoundResultDto,
} from '@quizpub/contracts';

/**
 * The scoring rules as one PURE function: facts in, scores out. No database, no Kafka, no
 * clock, no randomness. Given the same facts it always returns the same scores, which is
 * what makes the leaderboard replayable: rebuild the facts from Kafka, call this again, get
 * the same result (see replay.service.ts).
 *
 * It also means the order in which Scoring happened to read the messages doesn't matter.
 * game.events and answers.submitted are two topics, and Kafka keeps order only inside one
 * partition of one topic. So an answer can be read before or after the QuestionClosed of its
 * question. We don't care: lateness is decided by comparing timestamps (submittedAt vs the
 * deadline), never by "when did Scoring see it".
 */

export interface ScoringFacts {
  /** GameFinished was seen: every opened question counts as closed. */
  finished: boolean;
  players: Array<{ playerId: string; nickname: string }>;
  rounds: Array<{ roundIndex: number; questionId: string; openedAt: Date; closesAt: Date; closedAt: Date | null }>;
  /** At most one per (playerId, questionId): the first one received. */
  answers: Array<{ playerId: string; questionId: string; choice: number; submittedAt: Date }>;
}

export interface PlayerScore {
  playerId: string;
  nickname: string;
  score: number;
  correctAnswers: number;
  rounds: RoundResultDto[];
}

/** A round is scored once it is closed. Until then its answers are "pending" and the correct option stays secret. */
export function isScored(round: ScoringFacts['rounds'][number], finished: boolean): boolean {
  return round.closedAt !== null || finished;
}

/**
 * Points for a correct answer sent `elapsedMs` after the question opened, out of `durationMs`.
 * `streak` counts this answer too (1 = first correct in a row).
 *
 *   instant answer: 1000, answer at the deadline: 500, linear in between;
 *   plus 100 for each earlier correct answer in the run, at most +300.
 */
export function pointsFor(elapsedMs: number, durationMs: number, streak: number): number {
  const share = durationMs > 0 ? Math.min(Math.max(elapsedMs / durationMs, 0), 1) : 1;
  const speedPoints = Math.round(ScoringRules.MinPoints + (ScoringRules.MaxPoints - ScoringRules.MinPoints) * (1 - share));
  const bonus = Math.min((streak - 1) * ScoringRules.StreakStep, ScoringRules.StreakMax);
  return speedPoints + bonus;
}

/**
 * Scores every player. `correctIndex` must hold the answer of every scored round
 * (-1 means "unknown": nobody can be right).
 */
export function computeScores(facts: ScoringFacts, correctIndex: ReadonlyMap<string, number>): PlayerScore[] {
  const rounds = [...facts.rounds].sort((a, b) => a.roundIndex - b.roundIndex);
  const answerOf = new Map(facts.answers.map((a) => [`${a.playerId}|${a.questionId}`, a]));

  return facts.players.map((player) => {
    let score = 0;
    let correctAnswers = 0;
    let streak = 0;
    const results: RoundResultDto[] = [];

    for (const round of rounds) {
      const answer = answerOf.get(`${player.playerId}|${round.questionId}`);
      const elapsedMs = answer ? answer.submittedAt.getTime() - round.openedAt.getTime() : null;

      if (!isScored(round, facts.finished)) {
        // Still open: show the player's own choice, but neither the right answer nor points.
        results.push({
          roundIndex: round.roundIndex,
          questionId: round.questionId,
          choice: answer?.choice ?? null,
          correctIndex: null,
          outcome: AnswerOutcome.Pending,
          elapsedMs,
          points: 0,
          streak,
        });
        continue;
      }

      const key = correctIndex.get(round.questionId);
      if (key === undefined) throw new Error(`No answer key for question ${round.questionId}`);

      // The deadline is the planned one, or earlier if the host closed the question early.
      const deadline =
        round.closedAt && round.closedAt.getTime() < round.closesAt.getTime() ? round.closedAt : round.closesAt;
      const durationMs = round.closesAt.getTime() - round.openedAt.getTime();

      let outcome: AnswerOutcome;
      let points = 0;
      if (!answer) {
        outcome = AnswerOutcome.NoAnswer;
      } else if (answer.submittedAt.getTime() < round.openedAt.getTime()) {
        outcome = AnswerOutcome.Early;
      } else if (answer.submittedAt.getTime() > deadline.getTime()) {
        outcome = AnswerOutcome.Late;
      } else if (answer.choice === key) {
        outcome = AnswerOutcome.Correct;
      } else {
        outcome = AnswerOutcome.Wrong;
      }

      if (outcome === AnswerOutcome.Correct) {
        streak += 1;
        correctAnswers += 1;
        points = pointsFor(elapsedMs!, durationMs, streak);
        score += points;
      } else {
        streak = 0; // anything but a correct answer breaks the run
      }

      results.push({
        roundIndex: round.roundIndex,
        questionId: round.questionId,
        choice: answer?.choice ?? null,
        correctIndex: key >= 0 ? key : null,
        outcome,
        elapsedMs,
        points,
        streak,
      });
    }

    return { playerId: player.playerId, nickname: player.nickname, score, correctAnswers, rounds: results };
  });
}

/**
 * Sorts best first and gives ranks with ties: 1000, 800, 800, 500 -> ranks 1, 2, 2, 4.
 * Equal scores are listed by nickname, so the order is the same every time.
 */
export function rank(players: Array<{ playerId: string; nickname: string; score: number }>): LeaderboardEntry[] {
  const sorted = [...players].sort(
    (a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname) || a.playerId.localeCompare(b.playerId),
  );
  return sorted.map((p, i) => {
    const firstWithScore = sorted.findIndex((q) => q.score === p.score);
    return { rank: (firstWithScore === -1 ? i : firstWithScore) + 1, playerId: p.playerId, nickname: p.nickname, score: p.score };
  });
}
