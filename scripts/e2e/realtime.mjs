// Live game test, through the nginx load balancer:
//   - nginx spreads requests over both gateway instances (X-Upstream header);
//   - the host and two players follow a game over Socket.IO and receive the pushed events,
//     whichever gateway each socket landed on (Redis adapter);
//   - when the game ends, Scoring sends a RabbitMQ job, a gateway renders the results card
//     with the FaaS function and pushes ResultsCardReady; the card is then downloadable.
//
//   node scripts/e2e/realtime.mjs                         (nginx at http://localhost:15080)
//   node scripts/e2e/realtime.mjs http://localhost:15081  (another port, see deploy/compose/.env)
//
// Needs Node.js 22+ (built-in fetch and WebSocket) and the whole stack running. About 15 seconds.

const BASE = (process.argv[2] ?? process.env.QUIZPUB_URL ?? 'http://localhost:15080').replace(/\/$/, '');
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
  return { status: res.status, body: json, headers: res.headers };
}

function expect(label, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`}`);
  return ok;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A minimal Socket.IO client over the built-in WebSocket (Engine.IO v4 protocol), so this
 * script needs no npm packages. Packets: "0" open, "2"/"3" ping/pong, "40" connect,
 * "42[...]" event, "420[...]"/"430[...]" event with acknowledgement.
 */
function socketIo(token) {
  const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/socket.io/?EIO=4&transport=websocket`);
  const events = [];
  let ackResolve;
  let connectedResolve;
  const connected = new Promise((r) => (connectedResolve = r));
  ws.onmessage = ({ data }) => {
    const msg = String(data);
    if (msg.startsWith('0')) ws.send(`40${JSON.stringify({ token })}`);
    else if (msg === '2') ws.send('3');
    else if (msg.startsWith('40')) connectedResolve(true);
    else if (msg.startsWith('44')) connectedResolve(false);
    else if (msg.startsWith('430')) ackResolve?.(JSON.parse(msg.slice(3))[0]);
    else if (msg.startsWith('42')) {
      const [name, payload] = JSON.parse(msg.slice(2));
      if (name === 'event') events.push(payload);
    }
  };
  return {
    events,
    connected,
    join: (gameId) =>
      new Promise((resolve) => {
        ackResolve = resolve;
        ws.send(`420${JSON.stringify(['join', { gameId }])}`);
      }),
    close: () => ws.close(),
  };
}

async function waitFor(fn, ms = 15000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const value = await fn();
    if (value) return value;
    await sleep(300);
  }
  return undefined;
}

console.log(`Entry point: ${BASE}\n`);

// --- load balancing
const upstreams = new Set();
for (let i = 0; i < 6; i++) upstreams.add((await call('GET', `${BASE}/health`)).headers.get('x-upstream'));
expect('nginx spreads /health over 2 gateway instances', upstreams.size, 2);

// --- setup: host, pack with two short questions, room, two players
const stamp = Date.now();
const host = (await call('POST', `${API}/auth/register`, { body: { email: `realtime-host-${stamp}@quizpub.dev`, password: 'correct-horse-battery', displayName: 'Quiz Master' } })).body.accessToken;
const pack = (await call('POST', `${API}/packs`, { token: host, body: { name: 'E2E realtime pack', category: 'test' } })).body;
for (const text of ['Question 1?', 'Question 2?']) {
  await call('POST', `${API}/packs/${pack.id}/questions`, {
    token: host,
    body: { text, options: ['A', 'B', 'C', 'D'], correctIndex: 0, timeLimitSeconds: 5 },
  });
}
const room = (await call('POST', `${API}/rooms`, { token: host, body: { packId: pack.id } })).body;
const ana = (await call('POST', `${API}/rooms/${room.code}/join`, { body: { nickname: 'Ana' } })).body;

// --- sockets: each one lands on whichever gateway nginx picks
const hostSocket = socketIo(host);
const anaSocket = socketIo(ana.accessToken);
expect('host socket connects with a host token', await hostSocket.connected, true);
expect('player socket connects with a guest token', await anaSocket.connected, true);
const badSocket = socketIo('not-a-token');
expect('a socket with a bad token is refused', await Promise.race([badSocket.connected, sleep(3000).then(() => false)]), false);
badSocket.close();

const hostAck = await hostSocket.join(room.id);
const anaAck = await anaSocket.join(room.id);
expect('host follows the game', hostAck.ok, true);
expect('player follows the game', anaAck.ok, true);
console.log(`      host socket on ${hostAck.instance}, Ana's socket on ${anaAck.instance}`);
expect("a player can't follow another game", (await anaSocket.join('00000000-0000-0000-0000-000000000000')).ok, false);

// --- play: Bob joins, the game runs, everyone gets the pushed events
const bob = (await call('POST', `${API}/rooms/${room.code}/join`, { body: { nickname: 'Bob' } })).body;
const pushed = (socket, type) => waitFor(() => socket.events.find((e) => e.type === type && e.gameId === room.id));
expect('host is told that Bob joined (PlayerJoined)', (await pushed(hostSocket, 'PlayerJoined'))?.payload.nickname, 'Bob');

await call('POST', `${API}/rooms/${room.id}/start`, { token: host });
const opened = await pushed(anaSocket, 'QuestionOpened');
expect('Ana is told that a question opened (QuestionOpened)', typeof opened?.payload.questionId, 'string');
await call('POST', `${API}/games/${room.id}/answers`, { token: ana.accessToken, body: { questionId: opened.payload.questionId, choice: 0 } });
await call('POST', `${API}/games/${room.id}/answers`, { token: bob.accessToken, body: { questionId: opened.payload.questionId, choice: 1 } });
await call('POST', `${API}/rooms/${room.id}/next`, { token: host }); // closes question 1
expect('Ana is told that the question closed (QuestionClosed)', !!(await pushed(anaSocket, 'QuestionClosed')), true);
const board = await waitFor(() => hostSocket.events.find((e) => e.type === 'LeaderboardUpdated' && e.payload.top[0]?.score > 0));
expect('host gets the live leaderboard (LeaderboardUpdated), Ana first', board?.payload.top[0]?.nickname, 'Ana');

expect('card not ready before the game ends -> 404', (await call('GET', `${API}/games/${room.id}/results-card`, { token: host })).status, 404);
await call('POST', `${API}/rooms/${room.id}/end`, { token: host });
expect('Ana is told that the game finished (GameFinished)', !!(await pushed(anaSocket, 'GameFinished')), true);

// --- RabbitMQ job -> FaaS function -> pushed to the room
const ready = await pushed(anaSocket, 'ResultsCardReady');
expect('Ana is told the results card is ready (ResultsCardReady)', ready?.payload.url, `/api/v1/games/${room.id}/results-card`);
const card = await call('GET', `${BASE}${ready?.payload.url}`, { token: ana.accessToken });
expect('GET the results card -> 200', card.status, 200);
expect('it is an SVG', card.headers.get('content-type')?.startsWith('image/svg+xml'), true);
expect('it shows the winner', String(card.body).includes('Winner: Ana'), true);
const stranger = (await call('POST', `${API}/auth/register`, { body: { email: `realtime-other-${stamp}@quizpub.dev`, password: 'correct-horse-battery', displayName: 'Other' } })).body.accessToken;
expect("another host can't download it -> 404 (Game doesn't reveal other hosts' rooms)", (await call('GET', `${BASE}${ready?.payload.url}`, { token: stranger })).status, 404);

hostSocket.close();
anaSocket.close();
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
