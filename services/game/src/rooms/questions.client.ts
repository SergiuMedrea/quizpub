import { Injectable } from '@nestjs/common';
import type { PackDto, PublicQuestionDto } from '@quizpub/contracts';
import { env, ServiceHttpClient, ServiceTokenProvider } from '@quizpub/nest-common';

/**
 * How Game talks to the Questions service. It uses both ways of calling another service:
 *
 *  - getPackAsHost: forwards the host's own token ("token relay"). Questions then applies
 *    its ownership rules, so a host can't open a room with another host's private pack.
 *  - pickQuestions: calls as Game itself, with a service token. Questions answers a
 *    service with the public view of each question, without the correct answer.
 */
@Injectable()
export class QuestionsClient {
  private readonly http = new ServiceHttpClient('Questions', env('QUESTIONS_SERVICE_URL', 'http://localhost:3002'));
  private readonly serviceToken = new ServiceTokenProvider(
    env('GATEWAY_URL', 'http://localhost:3000'),
    env('SERVICE_CLIENT_ID', 'game'),
    env('SERVICE_CLIENT_SECRET', 'dev-game-secret'),
  );

  /** 404 from Questions (pack missing, or not readable by this host) reaches the host unchanged. */
  getPackAsHost(packId: string, hostAuthorization: string): Promise<PackDto> {
    return this.http.request<PackDto>('GET', `/packs/${packId}`, hostAuthorization);
  }

  /** `count` random questions of the pack, without their answers. */
  async pickQuestions(packId: string, count: number): Promise<PublicQuestionDto[]> {
    return this.http.request<PublicQuestionDto[]>(
      'GET',
      `/packs/${packId}/questions?random=${count}`,
      await this.serviceToken.authorization(),
    );
  }
}
