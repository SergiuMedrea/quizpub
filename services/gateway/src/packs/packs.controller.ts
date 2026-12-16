import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import {
  Role,
  type CreatePackRequest,
  type CreateQuestionRequest,
  type PackDto,
  type QuestionDto,
  type UpdatePackRequest,
  type UpdateQuestionRequest,
} from '@quizpub/contracts';
import { Roles } from '@quizpub/nest-common';
import { QuestionsClient } from './questions.client';

const PACK_EXAMPLE = { name: '80s music', description: 'Hits, bands and one-hit wonders', category: 'music' };
const QUESTION_EXAMPLE = {
  text: 'Which band released "Take On Me" in 1985?',
  options: ['a-ha', 'Duran Duran', 'Europe', 'Roxette'],
  correctIndex: 0,
  timeLimitSeconds: 20,
};

/**
 * Public /api/v1/packs: hosts manage question packs. The gateway checks the token and
 * the host role, then forwards to the Questions service, which owns the data and
 * validates the bodies (it answers 400 with the details, and the gateway passes it on).
 */
@Controller('packs')
@Roles(Role.Host)
export class PacksController {
  constructor(private readonly questions: QuestionsClient) {}

  @Get()
  list(@Headers('authorization') auth: string) {
    return this.questions.request<PackDto[]>('GET', '/packs', auth);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') auth: string) {
    return this.questions.request<PackDto>('GET', `/packs/${id}`, auth);
  }

  @Post()
  @ApiBody({ schema: { example: PACK_EXAMPLE } })
  create(@Body() body: CreatePackRequest, @Headers('authorization') auth: string) {
    return this.questions.request<PackDto>('POST', '/packs', auth, body);
  }

  @Put(':id')
  @ApiBody({ schema: { example: PACK_EXAMPLE } })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdatePackRequest, @Headers('authorization') auth: string) {
    return this.questions.request<PackDto>('PUT', `/packs/${id}`, auth, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') auth: string) {
    return this.questions.request<void>('DELETE', `/packs/${id}`, auth);
  }

  @Get(':id/questions')
  @ApiQuery({ name: 'random', required: false, description: 'Return this many questions in random order' })
  listQuestions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('random') random: string | undefined,
    @Headers('authorization') auth: string,
  ) {
    const query = random === undefined ? '' : `?random=${encodeURIComponent(random)}`;
    return this.questions.request<QuestionDto[]>('GET', `/packs/${id}/questions${query}`, auth);
  }

  @Post(':id/questions')
  @ApiBody({ schema: { example: QUESTION_EXAMPLE } })
  addQuestion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateQuestionRequest,
    @Headers('authorization') auth: string,
  ) {
    return this.questions.request<QuestionDto>('POST', `/packs/${id}/questions`, auth, body);
  }

  @Put(':id/questions/:questionId')
  @ApiBody({ schema: { example: QUESTION_EXAMPLE } })
  updateQuestion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() body: UpdateQuestionRequest,
    @Headers('authorization') auth: string,
  ) {
    return this.questions.request<QuestionDto>('PUT', `/packs/${id}/questions/${questionId}`, auth, body);
  }

  @Delete(':id/questions/:questionId')
  @HttpCode(204)
  removeQuestion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Headers('authorization') auth: string,
  ) {
    return this.questions.request<void>('DELETE', `/packs/${id}/questions/${questionId}`, auth);
  }
}
