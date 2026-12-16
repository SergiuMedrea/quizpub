import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role, type AuthUser } from '@quizpub/contracts';
import { CurrentUser, Roles } from '@quizpub/nest-common';
import { CreatePackDto, UpdatePackDto } from './dto/pack.dto';
import { CreateQuestionDto, ListQuestionsQuery, UpdateQuestionDto } from './dto/question.dto';
import { PacksService } from './packs.service';

/**
 * /api/v1/packs. The global JwtAuthGuard already demands a token; @Roles narrows it:
 * reads are for hosts and services, writes for hosts only. Players get 403 everywhere.
 */
@Controller('packs')
export class PacksController {
  constructor(private readonly packs: PacksService) {}

  @Get()
  @Roles(Role.Host, Role.Service)
  list(@CurrentUser() user: AuthUser) {
    return this.packs.listPacks(user);
  }

  @Get(':id')
  @Roles(Role.Host, Role.Service)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.packs.getPack(id, user);
  }

  @Post()
  @Roles(Role.Host)
  create(@Body() dto: CreatePackDto, @CurrentUser() user: AuthUser) {
    return this.packs.createPack(dto, user);
  }

  @Put(':id')
  @Roles(Role.Host)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePackDto, @CurrentUser() user: AuthUser) {
    return this.packs.updatePack(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles(Role.Host)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.packs.deletePack(id, user);
  }

  @Get(':id/questions')
  @Roles(Role.Host, Role.Service)
  listQuestions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListQuestionsQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.packs.listQuestions(id, user, query.random);
  }

  @Post(':id/questions')
  @Roles(Role.Host)
  addQuestion(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateQuestionDto, @CurrentUser() user: AuthUser) {
    return this.packs.addQuestion(id, dto, user);
  }

  @Put(':id/questions/:questionId')
  @Roles(Role.Host)
  updateQuestion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: UpdateQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.packs.updateQuestion(id, questionId, dto, user);
  }

  @Delete(':id/questions/:questionId')
  @HttpCode(204)
  @Roles(Role.Host)
  removeQuestion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.packs.deleteQuestion(id, questionId, user);
  }
}
