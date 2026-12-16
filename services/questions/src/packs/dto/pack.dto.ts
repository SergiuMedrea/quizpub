import { PartialType } from '@nestjs/swagger';
import type { CreatePackRequest } from '@quizpub/contracts';
import { IsOptional, IsString, Length, MaxLength } from 'class-validator';

/**
 * Body of POST /packs. The class-validator decorators are checked by the global
 * ValidationPipe; the Swagger CLI plugin (nest-cli.json) turns the same class into
 * the OpenAPI schema, so the docs and the validation can't drift apart.
 */
export class CreatePackDto implements CreatePackRequest {
  /** @example "80s music" */
  @IsString()
  @Length(1, 100)
  name!: string;

  /** @example "Hits, bands and one-hit wonders" */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  /** @example "music" */
  @IsOptional()
  @IsString()
  @Length(1, 50)
  category?: string;
}

/** Body of PUT /packs/{id}: same fields, all optional. */
export class UpdatePackDto extends PartialType(CreatePackDto) {}
