import { ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Role, TokenTtl, type AccessTokenResponse, type TokenPairResponse } from '@quizpub/contracts';
import { env } from '@quizpub/nest-common';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { IsNull, Repository } from 'typeorm';
import { TokenService } from '../tokens/token.service';
import type { GuestDto, LoginDto, RegisterDto, ServiceTokenDto } from './dto/auth.dto';
import { RefreshToken } from './refresh-token.entity';
import { ServiceClients } from './service-clients';
import { User } from './user.entity';

const BCRYPT_COST = 10;

/** Compared against when the email is unknown, so "no such user" takes as long as "wrong password". */
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_COST);

/** Host accounts, the three kinds of tokens, and refresh-token rotation. */
@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);
  private readonly serviceClients = new ServiceClients(
    env('SERVICE_CLIENTS', 'game:dev-game-secret,scoring:dev-scoring-secret'),
  );

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken) private readonly refreshTokens: Repository<RefreshToken>,
    private readonly tokens: TokenService,
  ) {}

  // ------------------------------------------------------------------ hosts

  async register(dto: RegisterDto): Promise<TokenPairResponse> {
    if (await this.users.existsBy({ email: dto.email })) {
      throw new ConflictException('An account with this email already exists');
    }
    const user = await this.users.save(
      this.users.create({
        email: dto.email,
        displayName: dto.displayName,
        passwordHash: await bcrypt.hash(dto.password, BCRYPT_COST),
      }),
    );
    return this.issueTokenPair(user);
  }

  async login(dto: LoginDto): Promise<TokenPairResponse> {
    const user = await this.users.findOneBy({ email: dto.email });
    const ok = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      // Same message for both cases: don't tell an attacker which emails exist.
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.issueTokenPair(user);
  }

  /**
   * Rotation: every refresh token works once. Using it revokes it and returns a new pair.
   * If an already-used token shows up again, someone copied it: revoke all of that
   * user's refresh tokens, so both the thief and the user have to log in again.
   */
  async refresh(refreshToken: string): Promise<TokenPairResponse> {
    const stored = await this.refreshTokens.findOne({
      where: { tokenHash: hashToken(refreshToken) },
      relations: { user: true },
    });
    if (!stored) throw new UnauthorizedException('Unknown refresh token');

    if (stored.revokedAt) {
      this.logger.warn(`Refresh token reuse detected for user ${stored.userId}; revoking all their sessions`);
      await this.refreshTokens.update({ userId: stored.userId, revokedAt: IsNull() }, { revokedAt: new Date() });
      throw new UnauthorizedException('Refresh token already used');
    }
    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    await this.refreshTokens.update({ id: stored.id }, { revokedAt: new Date() });
    return this.issueTokenPair(stored.user);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.refreshTokens.update({ tokenHash: hashToken(refreshToken), revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  // --------------------------------------------------------- guests, services

  /**
   * A player token without an account and without a room. Joining a room
   * (POST /rooms/{code}/join, see rooms.service.ts) returns the same kind of token with `roomId` set.
   */
  async guest(dto: GuestDto): Promise<AccessTokenResponse> {
    const accessToken = await this.tokens.sign(
      { sub: randomUUID(), role: Role.Player, name: dto.nickname },
      TokenTtl.Guest,
    );
    return { accessToken, tokenType: 'Bearer', expiresIn: TokenTtl.Guest };
  }

  /** A short-lived token with role "service" for an internal service that proved its client secret. */
  async serviceToken(dto: ServiceTokenDto): Promise<AccessTokenResponse> {
    if (!this.serviceClients.isValid(dto.clientId, dto.clientSecret)) {
      throw new UnauthorizedException('Invalid client credentials');
    }
    const accessToken = await this.tokens.sign({ sub: dto.clientId, role: Role.Service }, TokenTtl.Service);
    return { accessToken, tokenType: 'Bearer', expiresIn: TokenTtl.Service };
  }

  // ---------------------------------------------------------------- helpers

  private async issueTokenPair(user: User): Promise<TokenPairResponse> {
    const accessToken = await this.tokens.sign(
      { sub: user.id, role: Role.Host, email: user.email, name: user.displayName },
      TokenTtl.Access,
    );
    const refreshToken = randomBytes(32).toString('base64url');
    await this.refreshTokens.save(
      this.refreshTokens.create({
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + TokenTtl.Refresh * 1000),
        revokedAt: null,
      }),
    );
    return { accessToken, tokenType: 'Bearer', expiresIn: TokenTtl.Access, refreshToken };
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
