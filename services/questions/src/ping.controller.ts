import { Controller, Get } from '@nestjs/common';
import { Public } from '@quizpub/nest-common';

/**
 * GET /api/v1/ping: the one deliberately public API route, to compare with the secured /packs routes.
 */
@Public()
@Controller('ping')
export class PingController {
  @Get()
  ping() {
    return { pong: true };
  }
}
