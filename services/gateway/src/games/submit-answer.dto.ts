import type { SubmitAnswerRequest } from '@quizpub/contracts';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

/** Body of POST /games/{id}/answers. */
export class SubmitAnswerDto implements SubmitAnswerRequest {
  /** The question on screen: currentQuestion.questionId from GET /rooms/{id}. */
  @IsUUID()
  questionId!: string;

  /** Index of the chosen option (questions have 2 to 6 options). @example 0 */
  @IsInt()
  @Min(0)
  @Max(5)
  choice!: number;
}
