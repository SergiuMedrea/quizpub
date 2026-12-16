/** Metadata key set by @Public(): the guard lets these routes through without a token. */
export const IS_PUBLIC_KEY = 'quizpub:isPublic';

/** Metadata key set by @Roles(...): the roles allowed to call a route. */
export const ROLES_KEY = 'quizpub:roles';

/** Injection token of the TokenVerifier the guard uses (remote JWKS in services, local keys in the gateway). */
export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');
