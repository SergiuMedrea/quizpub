# QuizPub

A live multiplayer trivia pub quiz built for the UBB Service Oriented Architecture master course.

A host opens a room on a big screen, players join from their phones with a room code,
answer timed questions and watch a leaderboard update after every answer. The system is a TypeScript
monorepo of NestJS microservices behind an API gateway, with Kafka, RabbitMQ, Redis, React micro
frontends (Module Federation) and a FaaS function (AWS Lambda style).

## Repository layout

```
packages/contracts       Shared constants, DTOs and event schemas (no framework code)
packages/nest-common     Shared NestJS code: service bootstrap, /health module, JWT auth guards
services/gateway         Public REST API + Socket.IO (port 3000, 2 instances): accounts, tokens, JWKS, forwards to services
services/game            Rooms, players, question timers and game flow (port 3001)
services/questions       Question packs and questions (port 3002)
services/scoring         Scoring and leaderboards (port 3003)
deploy/compose           docker-compose.yml and .env.example
deploy/postgres          Creates one database per service on first start
deploy/kafka             Creates the Kafka topics (one-shot init job)
deploy/nginx             Load balancer / reverse proxy config (the only public port, 15080)
functions/results-card   FaaS function: renders the results card (AWS Lambda handler)
frontends/shell          Micro frontend shell (Module Federation host)
frontends/host           Micro frontend for the quiz host (remote)
frontends/player         Micro frontend for players (remote)
frontends/common         Small shared browser helpers (REST + Socket.IO)
docs/c4                  C4 diagrams as PlantUML (context, containers)
scripts                  e2e.mjs and e2e/: end-to-end tests against a running stack
```

## Run everything with Docker Compose

Requirements: Docker Desktop (or Docker Engine) with Compose v2. Nothing else is needed on the host.

```bash
docker compose -f deploy/compose/docker-compose.yml up -d --build
docker compose -f deploy/compose/docker-compose.yml ps
```

The first start takes a few minutes (image pulls and builds). Every container has a healthcheck, and
the services wait for the infrastructure, so when `ps` shows all of them as `healthy` the stack is up.
`kafka-init` runs once, creates the topics and exits with code 0.

Check the gateway, which also checks every dependency and the three other services:

```bash
curl http://localhost:15080/health
```

| What | URL / port | Notes |
| --- | --- | --- |
| **Web app (play here)** | http://localhost:15080 | nginx: shell + host and player micro frontends |
| Gateway (through nginx) | http://localhost:15080/health | REST API under `/api/v1`, Socket.IO at `/socket.io` |
| Gateway API docs (Swagger UI) | http://localhost:15080/api/docs | "Authorize" takes a bearer token |
| Gateway JWKS | http://localhost:15080/.well-known/jwks.json | Public keys that verify every token |
| RabbitMQ management UI | http://localhost:15672 | user `quizpub`, password `quizpub` |
| Kafka UI (optional) | http://localhost:18081 | start with `--profile tools` |
| PostgreSQL | localhost:15432 | databases `gateway`, `game`, `questions`, `scoring` |
| Redis | localhost:16379 | |
| Kafka (host clients) | localhost:19094 | containers use `kafka:9092` |
| RabbitMQ AMQP | localhost:15673 | containers use `rabbitmq:5672` |
| results-card function | http://localhost:15090 | Lambda invoke API, see the walkthrough |

Every host port can be changed in `deploy/compose/.env` (see `.env.example`). The defaults avoid the
standard ports (5432, 6379, ...) so they don't clash with a local Postgres or Redis, or with port
ranges that Windows and Hyper-V reserve. If `up` fails with "ports are not available" or "access
forbidden", list the reserved ranges with `netsh interface ipv4 show excludedportrange protocol=tcp`
and pick a free port in `.env`.

Infrastructure ports are bound to `127.0.0.1` only. The only public port is nginx (15080). The two
gateways, Game, Questions and Scoring are not published; they are reachable only inside the Docker
network.

Stop with `docker compose -f deploy/compose/docker-compose.yml down` (add `-v` to delete the data volumes).

Default credentials are for development only. To change them, copy `deploy/compose/.env.example` to
`deploy/compose/.env` (git-ignored) and edit it; Compose loads that file automatically.

## Develop a service on the host

Requirements: Node.js 22.12 or newer and pnpm 10 (`npm install -g pnpm@10`).

```bash
pnpm install
pnpm build                 # builds packages and services
pnpm dev                   # all four services in watch mode
```

`pnpm dev` expects the infrastructure from Compose. Start only that part with:

```bash
docker compose -f deploy/compose/docker-compose.yml up -d postgres redis kafka kafka-init rabbitmq
```

The services read their connection settings from environment variables (`DATABASE_URL`, `REDIS_URL`,
`KAFKA_BROKERS`, `RABBITMQ_URL`, and the `*_SERVICE_URL`s on the gateway). The defaults point at
`localhost` with the default host ports above; if you change a port in `.env`, set the matching
variable when running `pnpm dev`.

## Health endpoints

Every service exposes:

- `GET /health`: readiness. Checks the service and every dependency it needs (TCP checks for
  Postgres, Redis, Kafka and RabbitMQ; HTTP checks of the other services on the gateway). Returns
  503 with the failing dependency when something is down. Used by the Docker healthchecks.
- `GET /health/live`: liveness. Answers 200 when the process is up, without checking dependencies.

REST endpoints live under `/api/v1`. Every service also serves Swagger UI at `/api/docs`.

## Authentication

The gateway is the only token issuer. It signs JWTs with an RSA private key (RS256) and publishes
the public key at `/.well-known/jwks.json`. Game, Questions and Scoring download that key set and
verify tokens themselves, so no service shares a secret with the gateway.

| Token | How to get it | Role claim | Lifetime |
| --- | --- | --- | --- |
| Host access + refresh token | `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh` | `host` | 15 min (refresh: 7 days, single use) |
| Guest token | `POST /api/v1/auth/guest` with a nickname | `player` | 4 h |
| Service token | `POST /api/v1/auth/service-token` with a client id and secret from `SERVICE_CLIENTS` | `service` | 5 min |

Every route on every service needs `Authorization: Bearer <token>` (401 otherwise), except the ones
marked `@Public()`: `/health`, `/health/live`, the JWKS, `/api/v1/auth/*` and the Questions
service's `/api/v1/ping`. `@Roles(...)` then restricts a route to some roles (403 otherwise).
`GET /api/v1/whoami` on any service returns the claims of the token you sent.

Question packs (`/api/v1/packs`, host only on the gateway) are forwarded to the Questions service
with the host's own token. Hosts see the built-in "General knowledge" pack (seeded on first start,
read-only) and their own packs.

Check that an internal service refuses a call without a token (it is not published, so ask from
inside its container):

```bash
docker compose -f deploy/compose/docker-compose.yml exec questions wget -q -S -O- http://127.0.0.1:3002/api/v1/packs
```

## Rooms and game flow

A host creates a room from a pack, players join with the 6-character room code, and the host moves
through the questions. Each question closes by itself when its timer runs out. All through the gateway:

| Method and path | Who | What happens |
| --- | --- | --- |
| `POST /api/v1/rooms` `{ "packId": "...", "questionCount": 5 }` | host | Creates a room in `LOBBY`, returns it with its `code` |
| `POST /api/v1/rooms/{code}/join` `{ "nickname": "Ana" }` | public | Adds a player, returns a guest token with the `roomId` claim |
| `GET /api/v1/rooms/{id}` | host of the room, players of the room | Room state, players and the current question (never the answer) |
| `POST /api/v1/rooms/{id}/start` | host | `LOBBY` to `QUESTION_OPEN`: picks random questions, opens the first one |
| `POST /api/v1/rooms/{id}/next` | host | Next question; on an open question it skips; after the last one the game is `FINISHED` |
| `POST /api/v1/rooms/{id}/end` | host | `FINISHED` right away |

States: `LOBBY -> QUESTION_OPEN -> QUESTION_CLOSED -> QUESTION_OPEN -> ... -> FINISHED`. Players can join
only in the lobby (409 afterwards), nicknames are unique per room, and a room holds at most 50 players.

Behind the gateway, the Game service owns the `game` database (`rooms`, `players`, `rounds`). When a
game starts it asks Questions for random questions with its own service token (it gets one from the
gateway with `SERVICE_CLIENT_ID`/`SERVICE_CLIENT_SECRET`) and copies them into `rounds`, without the
correct answers.

## Answers and scoring through Kafka

Players answer over REST; the answer travels through Kafka to the Scoring service, which computes
the points and keeps a leaderboard per game. A game's id is its room's id.

| Method and path | Who | What happens |
| --- | --- | --- |
| `POST /api/v1/games/{id}/answers` `{ "questionId": "...", "choice": 0 }` | player of the game | 202 Accepted: the gateway stamps the time and writes the answer to `answers.submitted` |
| `GET /api/v1/games/{id}/leaderboard` | host of the game, players of the game | Ranked scores from the Redis sorted set |
| `GET /api/v1/games/{id}/players/{playerId}/result` | host, or the player themselves | Points per question, with the correct option once the question is closed |
| `POST /api/v1/games/{id}/replay` | host of the game | Scoring re-reads the game from Kafka and checks that it gives the same leaderboard |

How the events flow (Kafka key = gameId, so the events of one game stay in order in one partition):

- **Game** writes `RoomCreated`, `PlayerJoined`, `QuestionOpened`, `QuestionClosed` and `GameFinished` to
  `game.events`. It saves each event in an `outbox` table in the same transaction as the state change,
  and a relay publishes the table to Kafka (transactional outbox), so no event is lost or invented.
- **Gateway** writes `AnswerSubmitted` to `answers.submitted`. It never sees the correct answer.
- **Scoring** (consumer group `scoring`) stores the facts in its own `scoring` database, idempotently
  (the first answer per game, player and question wins), asks Questions for the correct option with a
  service token (`GET /questions/{id}/answer`) and caches it, then recomputes the game's scores with a
  pure function. When they change it updates the Redis sorted set `quizpub:leaderboard:{gameId}` and
  publishes `leaderboard.updated` (and `game.results` once the game is over).

Points: a correct answer before the deadline gets 500 to 1000 points (faster is more), plus 100 for
each earlier correct answer in an unbroken run (at most +300). Wrong, late or missing answers get 0 and
reset the run. A question is scored only when it closes, so the leaderboard never gives the answer away.

Watch the events go by:

```bash
docker compose -f deploy/compose/docker-compose.yml exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic leaderboard.updated --from-beginning --property print.key=true
```

Full replay (rebuild every score from Kafka): stop `scoring`, empty its tables, move its consumer group
back to the beginning, start it again.

```bash
docker compose -f deploy/compose/docker-compose.yml stop scoring
docker compose -f deploy/compose/docker-compose.yml exec postgres psql -U quizpub -d scoring -c "TRUNCATE games, players, rounds, answers"
docker compose -f deploy/compose/docker-compose.yml exec kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group scoring --reset-offsets --to-earliest --all-topics --execute
docker compose -f deploy/compose/docker-compose.yml start scoring
```

## Live notifications, load balancing, RabbitMQ, FaaS and micro frontends

```
browser --> nginx :15080 --+--> gateway-1 --+                     Redis (Socket.IO adapter, pub/sub)
                           +--> gateway-2 --+  both consume Kafka game.events + leaderboard.updated
                           +--> mfe-shell, mfe-host, mfe-player (static micro frontends)

Scoring --(game over)--> RabbitMQ results-card.render --> one gateway --> results-card function (FaaS)
                                                              |--> Redis (card) --> Socket.IO "ResultsCardReady"
```

- **Load balancing (nginx).** `deploy/nginx/nginx.conf` round-robins `/api`, `/health` and
  `/socket.io` over `gateway-1` and `gateway-2`, and adds an `X-Upstream` header that shows which
  one answered. If a gateway stops, nginx moves to the other one. No sticky sessions are needed:
  the browsers use the WebSocket transport only.
- **Server-side notifications (Socket.IO + Redis).** The gateway hosts a Socket.IO endpoint. A
  browser connects with its JWT (`auth: { token }`, refused in the handshake if invalid), emits
  `join { gameId }` and then receives `event` messages: `PlayerJoined`, `QuestionOpened`,
  `QuestionClosed`, `GameFinished`, `LeaderboardUpdated` and `ResultsCardReady` (contract:
  `packages/contracts/src/realtime.ts`). Both gateways read Kafka in one consumer group, so each
  event is read once, and the Socket.IO **Redis adapter** delivers it to the sockets on both
  gateways. The host and a player can sit on different gateways and still see the same game.
- **Message broker (RabbitMQ).** When a game is over, Scoring sends a persistent
  "render the results card" job to the `quizpub.jobs` exchange, queue `results-card.render`. Both
  gateways consume it as competing consumers (prefetch 1, manual ack), so exactly one renders the
  card. A failed job goes to the dead-letter queue `results-card.render.dlq`. This is a job for one
  worker, which is why it goes through a queue and not through Kafka.
- **FaaS.** `functions/results-card/index.mjs` is a stateless AWS Lambda handler (event in, SVG out).
  It runs in the official Lambda base image, whose Runtime Interface Emulator serves the Lambda
  invoke API, and deploys to AWS Lambda unchanged. The gateway invokes it, stores the SVG in Redis
  for a day and pushes `ResultsCardReady`. `GET /api/v1/games/{id}/results-card` (host or players
  of the game) returns it.
- **Micro frontends (Module Federation).** `frontends/shell` is the host application; it loads
  `frontends/host` (quiz host screen) and `frontends/player` (phone screen) at runtime from their own
  containers (`/mfe/host/remoteEntry.js`, `/mfe/player/remoteEntry.js`) and shares one React with
  them. Each remote is built and deployed on its own, and the shell shows a message instead of
  crashing if one of them is down. They call the REST API through nginx and follow the game over
  Socket.IO.

## End-to-end tests

With the stack running and Node.js 22.12+ on the host (no npm packages needed), run every test:

```bash
node scripts/e2e.mjs http://localhost:15080      # or: pnpm test:e2e
```

It takes about a minute and runs four scripts from `scripts/e2e`, which can also be run on their own:

| Script | What it checks |
| --- | --- |
| `auth-and-packs.mjs` | Public routes, JWKS, register/login/refresh, guest and service tokens, roles, question packs |
| `game-flow.mjs` | Rooms, joining with a code, start/next/end, question timers, access rules between rooms |
| `scoring.mjs` | Answers through Kafka, points, leaderboards, per-player results, replay from Kafka |
| `realtime.mjs` | nginx over both gateways, Socket.IO events on both, RabbitMQ job, FaaS results card |

## Walkthrough: play a game in the browser (Windows cmd)

```bat
cd quizpub
docker compose -f deploy/compose/docker-compose.yml up -d --build
docker compose -f deploy/compose/docker-compose.yml ps
start http://localhost:15080/#/host
```

1. Wait until `ps` shows the services as `healthy` (`lb` starts last).
2. In the browser tab that opened: **Host a quiz**, "No account yet? Register", then pick the
   "General knowledge" pack and **Create room**. Note the 6-letter code.
3. Open a second window in private mode (or a phone on the same network, using your PC's IP
   instead of localhost) at `http://localhost:15080`, choose **Play**, type the code and a nickname.
   The host screen shows the player at once (pushed, no refresh).
4. Host: **Start game**. The player sees the question, taps an answer; the host clicks
   **Skip question** / **Next question**, and both leaderboards update live. **End game** at the end.
5. A moment later both screens show the results card (Scoring, RabbitMQ, gateway, function, Socket.IO).
   The small grey text at the top says which gateway each browser's socket is on: usually different ones.

Show the pieces working:

```bat
:: load balancing: run a few times, X-Upstream alternates between the two gateways
curl -s -D - -o NUL http://localhost:15080/health | findstr X-Upstream

:: failover: stop one gateway, the app keeps working; start it again
docker compose -f deploy/compose/docker-compose.yml stop gateway-2
docker compose -f deploy/compose/docker-compose.yml start gateway-2

:: which gateway rendered each card (competing consumers) and which sockets joined where
docker compose -f deploy/compose/docker-compose.yml logs gateway-1 gateway-2 | findstr /C:"Results card" /C:"follows game"

:: call the FaaS function directly (Lambda invoke API)
curl -s -X POST http://localhost:15090/2015-03-31/functions/function/invocations -d "{\"gameId\":\"demo\",\"code\":\"ABC123\",\"packName\":\"Demo\",\"results\":{\"finishedAt\":\"now\",\"ranking\":[{\"rank\":1,\"nickname\":\"Ana\",\"score\":1500}]}}"
```

RabbitMQ: http://localhost:15672 (quizpub / quizpub), tab **Queues**: `results-card.render` with
2 consumers (the gateways) and the dead-letter queue.

Notes: the host's access token lasts 15 minutes; after that the host page asks to log in again.
The micro frontends are built only inside Docker (`pnpm --filter "./frontends/**" build` also works
on the host and puts each one in its `dist` folder).

## Documentation

C4 diagrams are in `docs/c4` as PlantUML text, with rendered PNGs next to them. Render them again
with the VS Code PlantUML extension or `java -jar plantuml.jar docs/c4/*.puml`.

![System context](docs/c4/context.png)

![Containers](docs/c4/containers.png)
