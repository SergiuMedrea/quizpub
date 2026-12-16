import { PartialType } from '@nestjs/swagger';
import type { CreateQuestionRequest } from '@quizpub/contracts';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

/** Body of POST /packs/{id}/questions. */
export class CreateQuestionDto implements CreateQuestionRequest {
  /** @example "Which planet is known as the Red Planet?" */
  @IsString()
  @Length(1, 300)
  text!: string;

  /** Two to six answer options. @example ["Venus", "Mars", "Jupiter", "Mercury"] */
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @Length(1, 120, { each: true })
  options!: string[];

  /** Index of the correct option, counted from 0. @example 1 */
  @IsInt()
  @Min(0)
  @Max(5)
  correctIndex!: number;

  /** @example 20 */
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(120)
  timeLimitSeconds?: number;
}

/** Body of PUT /packs/{id}/questions/{questionId}. */
export class UpdateQuestionDto extends PartialType(CreateQuestionDto) {}

/** Query of GET /packs/{id}/questions. */
export class ListQuestionsQuery {
  /** Return this many questions in random order instead of the whole pack. @example 10 */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  random?: number;
}
