/** Question packs, as returned by the Questions service and forwarded by the gateway. */
export interface PackDto {
  id: string;
  name: string;
  description: string;
  category: string;
  /** Host user id; null for the built-in packs everyone can read. */
  ownerId: string | null;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * A question as phones may see it: no correct answer. The plan's rule is that the
 * correct option never leaves the backend before the question closes.
 */
export interface PublicQuestionDto {
  id: string;
  packId: string;
  text: string;
  options: string[];
  /** Seconds the players get to answer. */
  timeLimitSeconds: number;
}

/** A question with its answer: for the pack editor (owner host) and for services. */
export interface QuestionDto extends PublicQuestionDto {
  /** Index into `options`. */
  correctIndex: number;
  position: number;
}

/** GET /questions/{id}/answer (service role only), used by Scoring in milestone 4. */
export interface QuestionAnswerDto {
  questionId: string;
  correctIndex: number;
}

/** Body of POST /packs. */
export interface CreatePackRequest {
  name: string;
  description?: string;
  category?: string;
}

/** Body of PUT /packs/{id}: every field optional. */
export type UpdatePackRequest = Partial<CreatePackRequest>;

/** Body of POST /packs/{id}/questions. */
export interface CreateQuestionRequest {
  text: string;
  options: string[];
  correctIndex: number;
  timeLimitSeconds?: number;
}

/** Body of PUT /packs/{id}/questions/{questionId}: every field optional. */
export type UpdateQuestionRequest = Partial<CreateQuestionRequest>;
