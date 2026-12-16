import { Injectable } from '@nestjs/common';
import { env, ServiceHttpClient } from '@quizpub/nest-common';

/** HTTP client for the Game service; same behaviour as QuestionsClient (see ServiceHttpClient). */
@Injectable()
export class GameClient extends ServiceHttpClient {
  constructor() {
    super('Game', env('GAME_SERVICE_URL', 'http://localhost:3001'));
  }
}
