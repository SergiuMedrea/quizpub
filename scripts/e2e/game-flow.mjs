// Game flow test: plays a whole game over REST against a running gateway.
//
//   node scripts/e2e/game-flow.mjs                        (nginx at http://localhost:15080)
//   node scripts/e2e/game-flow.mjs http://localhost:15081  (another port, see deploy/compose/.env)
//
// Needs Node.js 22+ (built-in fetch). Takes about 10 seconds, because it waits once
// for a question timer to run out. Every run registers new hosts with random emails.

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
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  (expected ${expected}, got ${JSON.stringify(actual)})`}`);
  return ok;
}

/** Decodes the middle part of a JWT, without checking the signature (just to look at it). */
function claims(jwt) {
  return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

console.log(`Gateway: ${BASE}\n`);

// --- two hosts, and a small pack with short timers
const password = 'correct-horse-battery';
const stamp = Date.now();
const host = (await call('POST', `${API}/auth/register`, { body: { email: `game-flow-host-${stamp}@quizpub.dev`, password, displayName: 'Quiz Master' } })).body.accessToken;
const otherHost = (await call('POST', `${API}/auth/register`, { body: { email: `game-flow-other-${stamp}@quizpub.dev`, password, displayName: 'Other Host' } })).body.accessToken;
expect('two hosts registered', typeof host === 'string' && typeof otherHost === 'string', true);

const pack = (await call('POST', `${API}/packs`, { token: host, body: { name: 'E2E game-flow pack', category: 'test' } })).body;
for (const [i, text] of ['First question?', 'Second question?', 'Third question?'].entries()) {
  await call('POST', `${API}/packs/${pack.id}/questions`, {
    token: host,
    body: { text, options: ['A', 'B', 'C'], correctIndex: i % 3, timeLimitSeconds: 5 },
  });
}

// --- creating a room
expect('POST /rooms without a token -> 401', (await call('POST', `${API}/rooms`, { body: { packId: pack.id } })).status, 401);
const guest = (await call('POST', `${API}/auth/guest`, { body: { nickname: 'Sneaky' } })).body.accessToken;
expect('POST /rooms as a player -> 403', (await call('POST', `${API}/rooms`, { token: guest, body: { packId: pack.id } })).status, 403);
expect("POST /rooms with another host's private pack -> 404", (await call('POST', `${API}/rooms`, { token: otherHost, body: { packId: pack.id } })).status, 404);
expect('POST /rooms with a packId that is not a uuid -> 400', (await call('POST', `${API}/rooms`, { token: host, body: { packId: 'abc' } })).status, 400);

const created = await call('POST', `${API}/rooms`, { token: host, body: { packId: pack.id } });
expect('POST /rooms -> 201', created.status, 201);
const room = created.body;
expect('room starts in the LOBBY', room.state, 'LOBBY');
expect('room code has 6 characters', room.code?.length, 6);
expect('questionCount is capped at the pack size (3)', room.questionCount, 3);
console.log(`      room ${room.id}, code ${room.code}`);

expect('start with nobody in the room -> 409', (await call('POST', `${API}/rooms/${room.id}/start`, { token: host })).status, 409);

// --- players join with the code
const ana = await call('POST', `${API}/rooms/${room.code.toLowerCase()}/join`, { body: { nickname: 'Ana' } });
expect('POST /rooms/{code}/join (code in lower case) -> 201', ana.status, 201);
const anaToken = ana.body.accessToken;
const anaClaims = claims(anaToken);
console.log('      player token claims:', anaClaims);
expect('player token has role player', anaClaims.role, 'player');
expect('player token is scoped to the room (roomId claim)', anaClaims.roomId, room.id);
expect('player token sub is the player id', anaClaims.sub, ana.body.playerId);

expect('same nickname again -> 409', (await call('POST', `${API}/rooms/${room.code}/join`, { body: { nickname: 'Ana' } })).status, 409);
expect('unknown room code -> 404', (await call('POST', `${API}/rooms/ZZZZZZ/join`, { body: { nickname: 'Bob' } })).status, 404);
expect('empty nickname -> 400', (await call('POST', `${API}/rooms/${room.code}/join`, { body: { nickname: '' } })).status, 400);
const bob = await call('POST', `${API}/rooms/${room.code}/join`, { body: { nickname: 'Bob' } });
expect('second player joins -> 201', bob.status, 201);

// --- who may see the room
const asPlayer = await call('GET', `${API}/rooms/${room.id}`, { token: anaToken });
expect('player reads the room -> 200', asPlayer.status, 200);
expect('the room lists 2 players', asPlayer.body.players?.length, 2);
expect("another host reads the room -> 404", (await call('GET', `${API}/rooms/${room.id}`, { token: otherHost })).status, 404);
expect('a guest token without this room -> 404', (await call('GET', `${API}/rooms/${room.id}`, { token: guest })).status, 404);
expect('a player tries to start the game -> 403', (await call('POST', `${API}/rooms/${room.id}/start`, { token: anaToken })).status, 403);
expect("another host tries to start it -> 404", (await call('POST', `${API}/rooms/${room.id}/start`, { token: otherHost })).status, 404);

// --- the game
const started = await call('POST', `${API}/rooms/${room.id}/start`, { token: host });
expect('host starts the game -> 200', started.status, 200);
expect('state is QUESTION_OPEN', started.body.state, 'QUESTION_OPEN');
expect('question 1 is on screen', started.body.currentQuestion?.number, 1);
expect('the correct answer is NOT in the response', JSON.stringify(started.body).includes('correctIndex'), false);
expect('start twice -> 409', (await call('POST', `${API}/rooms/${room.id}/start`, { token: host })).status, 409);
expect('joining after the start -> 409', (await call('POST', `${API}/rooms/${room.code}/join`, { body: { nickname: 'Late' } })).status, 409);

const skipped = await call('POST', `${API}/rooms/${room.id}/next`, { token: host });
expect('next while question 1 is open skips to question 2', skipped.body.currentQuestion?.number, 2);
expect('...and question 2 is open', skipped.body.state, 'QUESTION_OPEN');

console.log('      waiting 6 seconds for the 5-second timer of question 2...');
await sleep(6000);
const afterTimer = await call('GET', `${API}/rooms/${room.id}`, { token: anaToken });
expect('the timer closed question 2 (QUESTION_CLOSED)', afterTimer.body.state, 'QUESTION_CLOSED');
expect('currentQuestion.closed is true', afterTimer.body.currentQuestion?.closed, true);

const q3 = await call('POST', `${API}/rooms/${room.id}/next`, { token: host });
expect('next opens question 3', q3.body.currentQuestion?.number, 3);
const finished = await call('POST', `${API}/rooms/${room.id}/next`, { token: host });
expect('next after the last question -> FINISHED', finished.body.state, 'FINISHED');
expect('next on a finished game -> 409', (await call('POST', `${API}/rooms/${room.id}/next`, { token: host })).status, 409);

// --- ending early
const room2 = (await call('POST', `${API}/rooms`, { token: host, body: { packId: pack.id, questionCount: 2 } })).body;
await call('POST', `${API}/rooms/${room2.code}/join`, { body: { nickname: 'Cleo' } });
await call('POST', `${API}/rooms/${room2.id}/start`, { token: host });
const ended = await call('POST', `${API}/rooms/${room2.id}/end`, { token: host });
expect('host ends a running game early -> FINISHED', ended.body.state, 'FINISHED');
expect("Ana's token (room 1) can't read room 2 -> 404", (await call('GET', `${API}/rooms/${room2.id}`, { token: anaToken })).status, 404);

// --- clean up (rooms keep their copied questions, so deleting the pack is safe)
expect('DELETE /packs/{id} -> 204', (await call('DELETE', `${API}/packs/${pack.id}`, { token: host })).status, 204);
expect('the finished room is still readable', (await call('GET', `${API}/rooms/${room.id}`, { token: host })).body?.state, 'FINISHED');

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
