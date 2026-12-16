import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { AuthUser, Role } from '@quizpub/contracts';
import { IS_PUBLIC_KEY, ROLES_KEY } from './auth.constants';

/**
 * Opts a route (or a whole controller) out of authentication.
 * Every other route needs a valid token: secure by default.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Only callers whose token carries one of these roles may call the route (403 otherwise). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Injects the verified caller (the token's claims) into a handler parameter. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});
