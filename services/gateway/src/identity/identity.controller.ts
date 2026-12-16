import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Public } from '@quizpub/nest-common';
import { GuestDto, LoginDto, RefreshDto, RegisterDto, ServiceTokenDto } from './dto/auth.dto';
import { IdentityService } from './identity.service';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * /api/v1/auth: where tokens come from, so these routes are public.
 * Every other gateway route needs one of the tokens issued here.
 */
@Public()
@Controller('auth')
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  /** Create a host account; logs in straight away. */
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.identity.register(dto);
  }

  /** Host login: a 15-minute access token and a refresh token. */
  @Post('login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  login(@Body() dto: LoginDto) {
    return this.identity.login(dto);
  }

  /** Swap a refresh token for a new pair. The old refresh token stops working. */
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto) {
    return this.identity.refresh(dto.refreshToken);
  }

  /** Revoke a refresh token. The access token still works until it expires (at most 15 minutes). */
  @Post('logout')
  @HttpCode(204)
  logout(@Body() dto: RefreshDto) {
    return this.identity.logout(dto.refreshToken);
  }

  /** A player token for a nickname, no account needed. */
  @Post('guest')
  @HttpCode(200)
  guest(@Body() dto: GuestDto) {
    return this.identity.guest(dto);
  }

  /** Internal services trade their client id and secret for a short-lived service token. */
  @Post('service-token')
  @HttpCode(200)
  serviceToken(@Body() dto: ServiceTokenDto) {
    return this.identity.serviceToken(dto);
  }
}
