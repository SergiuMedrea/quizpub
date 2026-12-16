import { Injectable } from '@nestjs/common';
import { env, ServiceHttpClient } from '@quizpub/nest-common';

/** HTTP client for the Scoring service; same behaviour as GameClient and QuestionsClient. */
@Injectable()
export class ScoringClient extends ServiceHttpClient {
  constructor() {
    // The replay check reads Kafka from the beginning, so give it more time than a normal call.
    super('Scoring', env('SCORING_SERVICE_URL', 'http://localhost:3003'), 30_000);
  }
}
