import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, Length, Matches, MaxLength } from 'class-validator';

const trimLower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class RegisterDto {
  /** @example "host@quizpub.dev" */
  @Transform(trimLower)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /** 8 to 72 characters (bcrypt ignores anything after 72 bytes). @example "correct-horse-battery" */
  @IsString()
  @Length(8, 72)
  password!: string;

  /** @example "Quiz master Sergiu" */
  @Transform(trim)
  @IsString()
  @Length(1, 50)
  displayName!: string;
}

export class LoginDto {
  /** @example "host@quizpub.dev" */
  @Transform(trimLower)
  @IsEmail()
  email!: string;

  /** @example "correct-horse-battery" */
  @IsString()
  @IsNotEmpty()
  password!: string;
}

export class RefreshDto {
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

export class GuestDto {
  /** Letters, digits, spaces, dot, dash, underscore. @example "Ana" */
  @Transform(trim)
  @IsString()
  @Length(1, 24)
  @Matches(/^[\p{L}\p{N} ._-]+$/u, { message: 'nickname may contain letters, digits, spaces, dot, dash and underscore' })
  nickname!: string;
}

export class ServiceTokenDto {
  /** @example "game" */
  @IsString()
  @IsNotEmpty()
  clientId!: string;

  /** @example "dev-game-secret" */
  @IsString()
  @IsNotEmpty()
  clientSecret!: string;
}
