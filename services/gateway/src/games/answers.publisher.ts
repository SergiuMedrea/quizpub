import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  AnswerEventType,
  KafkaTopic,
  ServiceName,
  type AuthUser,
  type SubmitAnswerResponse,
} from '@quizpub/contracts';
import { createKafka, envelope, EventPublisher } from '@quizpub/nest-common';
import type { SubmitAnswerDto } from './submit-answer.dto';

/**
 * Puts players' answers on the answers.submitted Kafka topic.
 *
 * The gateway does NOT score and does NOT call Scoring here: it checks who is asking,
 * stamps the time, writes one event and answers 202 Accepted ("received, will be processed").
 * That keeps the hot path of the game tiny, even when 50 phones answer in the same second,
 * and Scoring reads the answers at its own pace. Because every answer is in Kafka, the
 * scores can be computed again from scratch at any time (the replay check).
 */
@Injectable()
export class AnswersPublisher implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AnswersPublisher.name);
  /** Few retries: if Kafka is down the player gets 503 within seconds instead of a request that hangs. */
  private readonly publisher = new EventPublisher(createKafka(`${ServiceName.Gateway}-answers`, { retries: 2 }));

  /** Connect at startup, so the first answer of the evening isn't slower than the others. */
  onApplicationBootstrap(): void {
    this.publisher.connect().catch(() => undefined); // logged inside; retried on the first answer
  }

  async onApplicationShutdown(): Promise<void> {
    await this.publisher.disconnect();
  }

  async submit(gameId: string, dto: SubmitAnswerDto, player: AuthUser): Promise<SubmitAnswerResponse> {
    // The guest token says which room the player joined; a player answers only in that game.
    if (player.roomId !== gameId) {
      throw new ForbiddenException('This token does not belong to this game');
    }

    // The gateway's clock decides when the answer arrived, never the phone's.
    const submittedAt = new Date();
    const event = envelope(
      AnswerEventType.AnswerSubmitted,
      gameId,
      { playerId: player.sub, questionId: dto.questionId, choice: dto.choice, submittedAt: submittedAt.toISOString() },
      submittedAt,
    );

    try {
      await this.publisher.publish(KafkaTopic.AnswersSubmitted, [event]);
    } catch (err) {
      this.logger.error(`Cannot publish an answer of game ${gameId}: ${(err as Error).message}`);
      throw new ServiceUnavailableException('Answers cannot be accepted right now, try again');
    }
    return { accepted: true, gameId, questionId: dto.questionId, submittedAt: event.occurredAt };
  }
}
