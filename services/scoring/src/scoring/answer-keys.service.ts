import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AnswerKey } from '../facts/answer-key.entity';
import { QuestionsClient } from './questions.client';

/**
 * Correct answers, cached in the answer_keys table. Scoring asks Questions once per
 * question (usually when the question opens, so the answer is ready when it closes) and
 * reads its own copy after that.
 */
@Injectable()
export class AnswerKeysService {
  private readonly logger = new Logger(AnswerKeysService.name);

  constructor(
    @InjectRepository(AnswerKey) private readonly keys: Repository<AnswerKey>,
    private readonly questions: QuestionsClient,
  ) {}

  /** questionId -> correct option for every id (-1 for a question that was deleted before we asked). */
  async getMany(questionIds: string[]): Promise<Map<string, number>> {
    const unique = [...new Set(questionIds)];
    const result = new Map<string, number>();
    if (unique.length === 0) return result;

    for (const key of await this.keys.findBy({ questionId: In(unique) })) {
      result.set(key.questionId, key.correctIndex);
    }

    for (const questionId of unique.filter((id) => !result.has(id))) {
      // Errors other than 404 (Questions down, no service token) are thrown: the Kafka
      // message is then retried later instead of being scored with a missing answer.
      const fetched = await this.questions.correctIndex(questionId);
      const correctIndex = fetched ?? -1;
      if (fetched === null) {
        this.logger.warn(`Question ${questionId} no longer exists; nobody can score on it`);
      }
      await this.keys.createQueryBuilder().insert().values({ questionId, correctIndex }).orIgnore().execute();
      result.set(questionId, correctIndex);
    }
    return result;
  }
}
