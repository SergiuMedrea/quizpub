import { Injectable } from '@nestjs/common';
import { env, ServiceHttpClient } from '@quizpub/nest-common';

/**
 * HTTP client for the Questions service. The gateway forwards the caller's own bearer
 * token ("token relay"), so Questions sees the real host and can apply its ownership
 * rules. Errors from Questions (400, 403, 404, ...) are passed back unchanged; if
 * Questions can't be reached the gateway answers 502 Bad Gateway.
 *
 * The request logic itself moved to ServiceHttpClient in nest-common (milestone 3),
 * because GameClient here and the Game service need exactly the same thing.
 */
@Injectable()
export class QuestionsClient extends ServiceHttpClient {
  constructor() {
    super('Questions', env('QUESTIONS_SERVICE_URL', 'http://localhost:3002'));
  }
}
