import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Role,
  type AuthUser,
  type PackDto,
  type PublicQuestionDto,
  type QuestionAnswerDto,
  type QuestionDto,
} from '@quizpub/contracts';
import { IsNull, Repository } from 'typeorm';
import type { CreatePackDto, UpdatePackDto } from './dto/pack.dto';
import type { CreateQuestionDto, UpdateQuestionDto } from './dto/question.dto';
import { Pack } from './pack.entity';
import { Question } from './question.entity';

/**
 * Business rules for packs and questions. Who may do what:
 *   - services (role "service") read everything;
 *   - hosts read built-in packs (ownerId null) and their own packs;
 *   - hosts change only their own packs; built-in packs are read-only.
 * A pack you may not read answers 404, not 403, so ids of other hosts' packs don't leak.
 */
@Injectable()
export class PacksService {
  constructor(
    @InjectRepository(Pack) private readonly packs: Repository<Pack>,
    @InjectRepository(Question) private readonly questions: Repository<Question>,
  ) {}

  // ------------------------------------------------------------------ packs

  async listPacks(user: AuthUser): Promise<PackDto[]> {
    const packs = await this.packs.find({
      // An array in `where` means OR: built-in packs or the caller's own packs.
      where: user.role === Role.Service ? {} : [{ ownerId: IsNull() }, { ownerId: user.sub }],
      order: { createdAt: 'ASC' },
    });
    return packs.map(toPackDto);
  }

  async getPack(id: string, user: AuthUser): Promise<PackDto> {
    return toPackDto(await this.findReadablePack(id, user));
  }

  async createPack(dto: CreatePackDto, user: AuthUser): Promise<PackDto> {
    const pack = await this.packs.save(this.packs.create({ ...dto, ownerId: user.sub }));
    return toPackDto({ ...pack, questionCount: 0 });
  }

  async updatePack(id: string, dto: UpdatePackDto, user: AuthUser): Promise<PackDto> {
    const pack = await this.findWritablePack(id, user);
    await this.packs.save(this.packs.merge(pack, dto));
    return this.getPack(id, user);
  }

  async deletePack(id: string, user: AuthUser): Promise<void> {
    const pack = await this.findWritablePack(id, user);
    await this.packs.remove(pack); // questions go with it (ON DELETE CASCADE)
  }

  // -------------------------------------------------------------- questions

  /**
   * Hosts get the full questions (they edit them). Services get the public view without
   * the correct answer: the Game service forwards questions to phones in milestone 3.
   */
  async listQuestions(packId: string, user: AuthUser, random?: number): Promise<Array<QuestionDto | PublicQuestionDto>> {
    await this.findReadablePack(packId, user);
    const query = this.questions.createQueryBuilder('q').where('q.packId = :packId', { packId });
    if (random) {
      query.orderBy('RANDOM()').limit(random);
    } else {
      query.orderBy('q.position', 'ASC');
    }
    const questions = await query.getMany();
    return user.role === Role.Service ? questions.map(toPublicQuestion) : questions.map(toQuestionDto);
  }

  async addQuestion(packId: string, dto: CreateQuestionDto, user: AuthUser): Promise<QuestionDto> {
    await this.findWritablePack(packId, user);
    assertCorrectIndex(dto.options, dto.correctIndex);
    const position = await this.questions.count({ where: { packId } });
    const question = await this.questions.save(this.questions.create({ ...dto, packId, position }));
    return toQuestionDto(question);
  }

  async updateQuestion(packId: string, questionId: string, dto: UpdateQuestionDto, user: AuthUser): Promise<QuestionDto> {
    await this.findWritablePack(packId, user);
    const question = await this.findQuestion(packId, questionId);
    const updated = this.questions.merge(question, dto);
    assertCorrectIndex(updated.options, updated.correctIndex);
    return toQuestionDto(await this.questions.save(updated));
  }

  async deleteQuestion(packId: string, questionId: string, user: AuthUser): Promise<void> {
    await this.findWritablePack(packId, user);
    await this.questions.remove(await this.findQuestion(packId, questionId));
  }

  /** Service role only (checked by the controller): the correct answer of one question. */
  async getAnswer(questionId: string): Promise<QuestionAnswerDto> {
    const question = await this.questions.findOneBy({ id: questionId });
    if (!question) throw new NotFoundException('Question not found');
    return { questionId: question.id, correctIndex: question.correctIndex };
  }

  // ---------------------------------------------------------------- helpers

  private async findReadablePack(id: string, user: AuthUser): Promise<Pack> {
    const pack = await this.packs.findOneBy({ id });
    const readable = pack && (user.role === Role.Service || pack.ownerId === null || pack.ownerId === user.sub);
    if (!readable) throw new NotFoundException('Pack not found');
    return pack;
  }

  private async findWritablePack(id: string, user: AuthUser): Promise<Pack> {
    const pack = await this.findReadablePack(id, user);
    if (pack.ownerId !== user.sub) {
      throw new ForbiddenException(pack.ownerId === null ? 'Built-in packs are read-only' : 'Not your pack');
    }
    return pack;
  }

  private async findQuestion(packId: string, questionId: string): Promise<Question> {
    const question = await this.questions.findOneBy({ id: questionId, packId });
    if (!question) throw new NotFoundException('Question not found');
    return question;
  }
}

function assertCorrectIndex(options: string[], correctIndex: number): void {
  if (correctIndex >= options.length) {
    throw new BadRequestException(`correctIndex must point at one of the ${options.length} options`);
  }
}

// Entities stay inside the service; the API returns the plain DTO shapes from @quizpub/contracts.

function toPackDto(pack: Pack): PackDto {
  return {
    id: pack.id,
    name: pack.name,
    description: pack.description,
    category: pack.category,
    ownerId: pack.ownerId,
    questionCount: pack.questionCount,
    createdAt: pack.createdAt.toISOString(),
    updatedAt: pack.updatedAt.toISOString(),
  };
}

function toPublicQuestion(q: Question): PublicQuestionDto {
  return { id: q.id, packId: q.packId, text: q.text, options: q.options, timeLimitSeconds: q.timeLimitSeconds };
}

function toQuestionDto(q: Question): QuestionDto {
  return { ...toPublicQuestion(q), correctIndex: q.correctIndex, position: q.position };
}
