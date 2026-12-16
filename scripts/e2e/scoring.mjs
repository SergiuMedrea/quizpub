// Scoring test: plays a game where players answer, then checks the scores that
// the Scoring service computed from Kafka, and that replaying Kafka gives the same result.
//
//   node scripts/e2e/scoring.mjs                        (nginx at http://localhost:15080)
//   node scripts/e2e/scoring.mjs http://localhost:15081  (another port, see deploy/compose/.env)
//
// Needs Node.js 22+ (built-in fetch) and the whole stack running. Takes about 15 seconds:
// it waits once for a question timer, and a few times for Scoring to catch up with Kafka.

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
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`}`);
  return ok;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks again every 300 ms until `done(answer)` is true or `ms` have passed. Scoring is asynchronous. */
async function waitFor(fn, done, ms = 15000) {
  const until = Date.now() + ms;
  let last;
  while (Date.now() < until) {
    last = await fn();
    if (done(last)) return last;
    await sleep(300);
  }
  return last;
}

/** The scoring rules from packages/contracts/src/scoring.ts, to check Scoring's arithmetic. */
function expectedPoints(elapsedMs, durationMs, streak) {
  const share = Math.min(Math.max(elapsedMs / durationMs, 0), 1);
  return Math.round(500 + 500 * (1 - share)) + Math.min((streak - 1) * 100, 300);
}

console.log(`Gateway: ${BASE}\n`);

// --- setup: a host, a pack with known answers, a room with three players, a second room
const password = 'correct-horse-battery';
const stamp = Date.now();
const host = (await call('POST', `${API}/auth/register`, { body: { email: `scoring-host-${stamp}@quizpub.dev`, password, displayName: 'Quiz Master' } })).body.accessToken;
const otherHost = (await call('POST', `${API}/auth/register`, { body: { email: `scoring-other-${stamp}@quizpub.dev`, password, displayName: 'Other Host' } })).body.accessToken;
expect('two hosts registered', typeof host === 'string' && typeof otherHost === 'string', true);

const pack = (await call('POST', `${API}/packs`, { token: host, body: { name: 'E2E scoring pack', category: 'test' } })).body;
// Game picks the questions in random order, so the script finds each one's answer by its text.
const TIME_LIMIT = 5;
const CORRECT = { 'Question 1?': 0, 'Question 2?': 1, 'Question 3?': 2 };
for (const [text, correctIndex] of Object.entries(CORRECT)) {
  await call('POST', `${API}/packs/${pack.id}/questions`, {
    token: host,
    body: { text, options: ['A', 'B', 'C', 'D'], correctIndex, timeLimitSeconds: TIME_LIMIT },
  });
}

const room = (await call('POST', `${API}/rooms`, { token: host, body: { packId: pack.id } })).body;
const join = async (code, nickname) => (await call('POST', `${API}/rooms/${code}/join`, { body: { nickname } })).body;
const ana = await join(room.code, 'Ana');
const bob = await join(room.code, 'Bob');
const cleo = await join(room.code, 'Cleo');
const room2 = (await call('POST', `${API}/rooms`, { token: host, body: { packId: pack.id, questionCount: 2 } })).body;
const dan = await join(room2.code, 'Dan');
expect('room with 3 players and a second room with 1', [ana, bob, cleo, dan].every((p) => typeof p.accessToken === 'string'), true);
console.log(`      game ${room.id} (code ${room.code})`);

const answer = (player, questionId, choice, gameId = room.id) =>
  call('POST', `${API}/games/${gameId}/answers`, { token: player.accessToken, body: { questionId, choice } });
/** The question on screen: its id, and its correct option (from the pack we wrote above). */
const currentQuestion = async (gameId = room.id, token = ana.accessToken) => {
  const q = (await call('GET', `${API}/rooms/${gameId}`, { token })).body.currentQuestion;
  return { id: q.questionId, correct: CORRECT[q.text], wrong: (CORRECT[q.text] + 1) % 4 };
};
const correctOrder = []; // correct option of round 1, 2, 3, in the order they were played

// --- question 1: Ana right (and tries to change her mind), Bob wrong, Cleo silent
await call('POST', `${API}/rooms/${room.id}/start`, { token: host });
const q1 = await currentQuestion();
correctOrder.push(q1.correct);

const first = await answer(ana, q1.id, q1.correct);
expect('player answers -> 202 Accepted', first.status, 202);
expect('the answer is stamped by the gateway (submittedAt)', typeof first.body?.submittedAt, 'string');
expect('second answer to the same question -> 202 too (but ignored, the first one wins)', (await answer(ana, q1.id, q1.wrong)).status, 202);
await answer(bob, q1.id, q1.wrong);

expect('answer without a token -> 401', (await call('POST', `${API}/games/${room.id}/answers`, { body: { questionId: q1.id, choice: 0 } })).status, 401);
expect('the host tries to answer -> 403', (await call('POST', `${API}/games/${room.id}/answers`, { token: host, body: { questionId: q1.id, choice: 0 } })).status, 403);
expect("a player of another room answers in this game -> 403", (await answer(dan, q1.id, 0)).status, 403);
expect('choice out of range -> 400', (await answer(ana, q1.id, 9)).status, 400);
expect('questionId that is not a uuid -> 400', (await answer(ana, 'abc', 0)).status, 400);

const whileOpen = await waitFor(
  () => call('GET', `${API}/games/${room.id}/players/${ana.playerId}/result`, { token: ana.accessToken }),
  (r) => r.status === 200 && r.body.rounds?.[0]?.choice !== null && r.body.rounds?.[0]?.choice !== undefined,
);
expect("Ana's result while question 1 is open: outcome pending", whileOpen.body?.rounds?.[0]?.outcome, 'pending');
expect('...and the correct answer is still secret (correctIndex null)', whileOpen.body?.rounds?.[0]?.correctIndex, null);
expect('...and no points yet', whileOpen.body?.score, 0);

// --- question 2 (the host skips question 1): Ana fast, Bob slower, Cleo answers question 1 late and question 2 wrong
await call('POST', `${API}/rooms/${room.id}/next`, { token: host });
const q2 = await currentQuestion();
correctOrder.push(q2.correct);
await answer(ana, q2.id, q2.correct);
await answer(cleo, q1.id, q1.correct); // question 1 is closed: late, 0 points
await answer(cleo, q2.id, q2.wrong);
await sleep(1500);
await answer(bob, q2.id, q2.correct);

// --- question 3: Ana and Bob right, Cleo answers after the timer ran out
await call('POST', `${API}/rooms/${room.id}/next`, { token: host });
const q3 = await currentQuestion();
correctOrder.push(q3.correct);
await answer(ana, q3.id, q3.correct);
await answer(bob, q3.id, q3.correct);
console.log(`      waiting ${TIME_LIMIT + 1} seconds for the timer of question 3...`);
await sleep((TIME_LIMIT + 1) * 1000);
expect('an answer after the deadline is still accepted by the gateway (202)', (await answer(cleo, q3.id, q3.correct)).status, 202);
const finished = await call('POST', `${API}/rooms/${room.id}/next`, { token: host });
expect('the game is FINISHED', finished.body.state, 'FINISHED');

// --- the leaderboard, computed by Scoring from Kafka
const board = await waitFor(
  () => call('GET', `${API}/games/${room.id}/leaderboard`, { token: host }),
  (r) => r.status === 200 && r.body.finished === true && r.body.entries.length === 3 && r.body.entries[0].score > 0,
);
expect('GET /games/{id}/leaderboard as the host -> 200', board.status, 200);
console.log('      leaderboard:', board.body.entries?.map((e) => `${e.rank}. ${e.nickname} ${e.score}`).join(', '), `(version ${board.body.version})`);
expect('leaderboard is marked finished', board.body.finished, true);
expect('1st place: Ana', board.body.entries?.[0]?.nickname, 'Ana');
expect('2nd place: Bob', board.body.entries?.[1]?.nickname, 'Bob');
expect('3rd place: Cleo with 0 points', `${board.body.entries?.[2]?.nickname} ${board.body.entries?.[2]?.score}`, 'Cleo 0');
expect('a player reads the leaderboard -> 200', (await call('GET', `${API}/games/${room.id}/leaderboard`, { token: bob.accessToken })).status, 200);
expect('leaderboard without a token -> 401', (await call('GET', `${API}/games/${room.id}/leaderboard`)).status, 401);
expect("another host reads it -> 404", (await call('GET', `${API}/games/${room.id}/leaderboard`, { token: otherHost })).status, 404);
expect('a player of another room reads it -> 404', (await call('GET', `${API}/games/${room.id}/leaderboard`, { token: dan.accessToken })).status, 404);

// --- one player's result, question by question
const anaResult = (await call('GET', `${API}/games/${room.id}/players/${ana.playerId}/result`, { token: ana.accessToken })).body;
const outcomes = (r) => r?.rounds?.map((x) => x.outcome).join(',');
expect("Ana: correct, correct, correct", outcomes(anaResult), 'correct,correct,correct');
expect("Ana's first answer counted, not her second", anaResult?.rounds?.[0]?.choice, q1.correct);
expect('the correct answers are revealed after closing', anaResult?.rounds?.map((x) => x.correctIndex).join(','), correctOrder.join(','));
expect("Ana's streak grows 1,2,3", anaResult?.rounds?.map((x) => x.streak).join(','), '1,2,3');
const recomputed = anaResult?.rounds?.map((x) => expectedPoints(x.elapsedMs, TIME_LIMIT * 1000, x.streak));
expect("Ana's points follow the rules (speed points + streak bonus)", anaResult?.rounds?.map((x) => x.points).join(','), recomputed?.join(','));
expect("Ana's score is the sum of her points", anaResult?.score, anaResult?.rounds?.reduce((s, x) => s + x.points, 0));
expect('Ana is ranked 1 of 3', `${anaResult?.rank}/${anaResult?.totalPlayers}`, '1/3');

const bobResult = (await call('GET', `${API}/games/${room.id}/players/${bob.playerId}/result`, { token: host })).body;
expect('the host reads Bob: wrong, correct, correct', outcomes(bobResult), 'wrong,correct,correct');
const cleoResult = (await call('GET', `${API}/games/${room.id}/players/${cleo.playerId}/result`, { token: cleo.accessToken })).body;
expect('Cleo: late, wrong, late', outcomes(cleoResult), 'late,wrong,late');
expect("Bob reads Ana's result -> 403", (await call('GET', `${API}/games/${room.id}/players/${ana.playerId}/result`, { token: bob.accessToken })).status, 403);

// --- replay: rebuild the scores from Kafka and compare
expect('a player asks for a replay -> 403', (await call('POST', `${API}/games/${room.id}/replay`, { token: ana.accessToken })).status, 403);
const replay = await call('POST', `${API}/games/${room.id}/replay`, { token: host });
expect('POST /games/{id}/replay as the host -> 200', replay.status, 200);
console.log(`      replay read ${replay.body?.messagesRead} Kafka messages`);
expect('replaying Kafka gives the same leaderboard', replay.body?.identical, true);

// --- ending early: the open question is closed and scored
await call('POST', `${API}/rooms/${room2.id}/start`, { token: host });
const r2q1 = await currentQuestion(room2.id, dan.accessToken);
await answer(dan, r2q1.id, r2q1.correct, room2.id);
await call('POST', `${API}/rooms/${room2.id}/end`, { token: host });
const board2 = await waitFor(
  () => call('GET', `${API}/games/${room2.id}/leaderboard`, { token: dan.accessToken }),
  (r) => r.status === 200 && r.body.finished === true && r.body.entries[0]?.score > 0,
);
expect('ending a game early still scores the open question (Dan > 0 points)', (board2.body.entries?.[0]?.score ?? 0) > 0, true);

// --- clean up: the scores stay, because Scoring keeps its own copy of the answer keys
await call('DELETE', `${API}/packs/${pack.id}`, { token: host });
const after = await call('GET', `${API}/games/${room.id}/leaderboard`, { token: host });
expect('after deleting the pack the leaderboard is unchanged', after.body.entries?.[0]?.score, board.body.entries?.[0]?.score);

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
