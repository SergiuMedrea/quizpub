import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Role } from '@quizpub/contracts';
import { Roles } from '@quizpub/nest-common';
import { PacksService } from './packs.service';

/**
 * GET /api/v1/questions/{id}/answer: the correct option of a question.
 * Service role only (Scoring, milestone 4); the gateway does not expose it.
 */
@Controller('questions')
@Roles(Role.Service)
export class AnswersController {
  constructor(private readonly packs: PacksService) {}

  @Get(':id/answer')
  getAnswer(@Param('id', ParseUUIDPipe) id: string) {
    return this.packs.getAnswer(id);
  }
}
