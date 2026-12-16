import { Controller, Get } from '@nestjs/common';
import type { AuthUser } from '@quizpub/contracts';
import { CurrentUser } from './decorators';

/**
 * GET /api/v1/whoami on every service: returns the claims of the token you sent.
 * Handy for checking that a token is accepted, and that a token minted by the
 * gateway is understood by a service that only knows the gateway's public key.
 */
@Controller('whoami')
export class WhoAmIController {
  @Get()
  whoami(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }
}
