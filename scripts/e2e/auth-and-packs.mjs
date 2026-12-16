// Auth and question packs test: walks through auth and question packs against a running gateway.
//
//   node scripts/e2e/auth-and-packs.mjs                        (nginx at http://localhost:15080)
//   node scripts/e2e/auth-and-packs.mjs http://localhost:15081  (another port, see deploy/compose/.env)
//
// Needs Node.js 22+ (built-in fetch). Every run registers a new host with a random email.

const BASE = (process.argv[2] ?? process.env.GATEWAY_URL ?? 'http://localhost:15080').replace(/\/$/, '');
const API = `${BASE}/api/v1`;
let failures = 0;

async function call(method, url, { token, body } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

function expect(label, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  (expected ${expected}, got ${actual})`}`);
  return ok;
}

/** Decodes the middle part of a JWT, without checking the signature (just to look at it). */
function claims(jwt) {
  return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
}

console.log(`Gateway: ${BASE}\n`);

// --- public routes
expect('GET /health is public', (await call('GET', `${BASE}/health`)).status, 200);
const jwks = await call('GET', `${BASE}/.well-known/jwks.json`);
expect('GET /.well-known/jwks.json is public', jwks.status, 200);
expect('JWKS has an RSA key', jwks.body?.keys?.[0]?.kty, 'RSA');

// --- no token, bad token
expect('GET /packs without a token -> 401', (await call('GET', `${API}/packs`)).status, 401);
expect('GET /packs with a garbage token -> 401', (await call('GET', `${API}/packs`, { token: 'abc.def.ghi' })).status, 401);
expect('GET /whoami without a token -> 401', (await call('GET', `${API}/whoami`)).status, 401);

// --- host account
const email = `host-${Date.now()}@quizpub.dev`;
const password = 'correct-horse-battery';
const registered = await call('POST', `${API}/auth/register`, { body: { email, password, displayName: 'Test Host' } });
expect('POST /auth/register -> 201', registered.status, 201);
expect('register again with the same email -> 409', (await call('POST', `${API}/auth/register`, { body: { email, password, displayName: 'x' } })).status, 409);
expect('register with a short password -> 400', (await call('POST', `${API}/auth/register`, { body: { email: `x${email}`, password: 'short', displayName: 'x' } })).status, 400);
expect('login with a wrong password -> 401', (await call('POST', `${API}/auth/login`, { body: { email, password: 'wrong-password' } })).status, 401);

const login = await call('POST', `${API}/auth/login`, { body: { email: email.toUpperCase(), password } });
expect('POST /auth/login (email in upper case) -> 200', login.status, 200);
const host = login.body.accessToken;
console.log('      host token claims:', claims(host));

const me = await call('GET', `${API}/whoami`, { token: host });
expect('GET /whoami with the host token -> role host', me.body?.role, 'host');

// --- packs as a host
const packs = await call('GET', `${API}/packs`, { token: host });
expect('GET /packs as host -> 200', packs.status, 200);
const builtIn = packs.body.find((p) => p.ownerId === null);
expect('the seeded "General knowledge" pack is there', builtIn?.name, 'General knowledge');
expect('the seeded pack has 12 questions', builtIn?.questionCount, 12);

const random = await call('GET', `${API}/packs/${builtIn.id}/questions?random=3`, { token: host });
expect('GET /packs/{id}/questions?random=3 -> 3 questions', random.body?.length, 3);
expect('editing a built-in pack -> 403', (await call('PUT', `${API}/packs/${builtIn.id}`, { token: host, body: { name: 'Mine now' } })).status, 403);

const created = await call('POST', `${API}/packs`, { token: host, body: { name: 'E2E auth-and-packs pack', category: 'test' } });
expect('POST /packs -> 201', created.status, 201);
const packId = created.body.id;

const question = { text: 'What is 2 + 2?', options: ['3', '4', '5'], correctIndex: 1 };
expect('POST /packs/{id}/questions -> 201', (await call('POST', `${API}/packs/${packId}/questions`, { token: host, body: question })).status, 201);
expect('correctIndex outside the options -> 400', (await call('POST', `${API}/packs/${packId}/questions`, { token: host, body: { ...question, correctIndex: 7 } })).status, 400);
expect('unknown property in the body -> 400', (await call('POST', `${API}/packs/${packId}/questions`, { token: host, body: { ...question, hack: true } })).status, 400);
expect('GET /packs/{id} counts 1 question', (await call('GET', `${API}/packs/${packId}`, { token: host })).body?.questionCount, 1);

// --- another host can't see this pack
const other = await call('POST', `${API}/auth/register`, { body: { email: `other-${email}`, password, displayName: 'Other Host' } });
expect("another host reading this pack -> 404", (await call('GET', `${API}/packs/${packId}`, { token: other.body.accessToken })).status, 404);

// --- guest (player) token
const guest = await call('POST', `${API}/auth/guest`, { body: { nickname: 'Ana' } });
expect('POST /auth/guest -> 200', guest.status, 200);
expect('guest token has role player', claims(guest.body.accessToken).role, 'player');
expect('GET /packs as a player -> 403', (await call('GET', `${API}/packs`, { token: guest.body.accessToken })).status, 403);

// --- refresh token rotation
const refresh1 = registered.body.refreshToken;
const rotated = await call('POST', `${API}/auth/refresh`, { body: { refreshToken: refresh1 } });
expect('POST /auth/refresh -> 200 with a new pair', rotated.status, 200);
expect('reusing the old refresh token -> 401', (await call('POST', `${API}/auth/refresh`, { body: { refreshToken: refresh1 } })).status, 401);
expect('...and the reuse revoked the new one too -> 401', (await call('POST', `${API}/auth/refresh`, { body: { refreshToken: rotated.body.refreshToken } })).status, 401);

// --- service token
expect('service token with a wrong secret -> 401', (await call('POST', `${API}/auth/service-token`, { body: { clientId: 'game', clientSecret: 'nope' } })).status, 401);
const service = await call('POST', `${API}/auth/service-token`, { body: { clientId: 'game', clientSecret: 'dev-game-secret' } });
expect('service token with the dev secret -> 200', service.status, 200);
expect('service token has role service', claims(service.body.accessToken ?? 'a.e30.c').role, 'service');

// --- clean up
expect('DELETE /packs/{id} -> 204', (await call('DELETE', `${API}/packs/${packId}`, { token: host })).status, 204);

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
