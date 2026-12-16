import { HttpException, Injectable } from '@nestjs/common';
import type { QuestionAnswerDto } from '@quizpub/contracts';
import { env, ServiceHttpClient, ServiceTokenProvider } from '@quizpub/nest-common';

/**
 * How Scoring reads correct answers: GET /questions/{id}/answer on the Questions service,
 * as itself with a service token (client "scoring"). Only the service role may call that
 * route, so the correct option never reaches a phone through it.
 */
@Injectable()
export class QuestionsClient {
  private readonly http = new ServiceHttpClient('Questions', env('QUESTIONS_SERVICE_URL', 'http://localhost:3002'));
  private readonly serviceToken = new ServiceTokenProvider(
    env('GATEWAY_URL', 'http://localhost:3000'),
    env('SERVICE_CLIENT_ID', 'scoring'),
    env('SERVICE_CLIENT_SECRET', 'dev-scoring-secret'),
  );

  /** The correct option, or null if the question doesn't exist any more (404). Other errors are thrown. */
  async correctIndex(questionId: string): Promise<number | null> {
    try {
      const answer = await this.http.request<QuestionAnswerDto>(
        'GET',
        `/questions/${questionId}/answer`,
        await this.serviceToken.authorization(),
      );
      return answer.correctIndex;
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 404) return null;
      throw err;
    }
  }
}
