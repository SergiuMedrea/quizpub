# QuizPub

A live multiplayer trivia pub quiz built for the UBB Service Oriented Architecture master course.

A host opens a room on a big screen, players join from their phones with a room code or quick match,
answer timed questions and watch a leaderboard update after every answer. The system is a TypeScript
monorepo of NestJS microservices behind an API gateway, with Kafka, RabbitMQ, Redis, React micro
frontends (Module Federation) and an OpenFaaS function.

## Repository layout

```
packages/contracts       Shared constants, DTOs and event schemas (no framework code)
packages/nest-common     Shared NestJS code: service bootstrap, /health module, JWT auth guards
services/gateway         Public REST API (port 3000): accounts, tokens, JWKS, forwards to services
services/game            Rooms, players, question timers and game flow (port 3001)
services/questions       Question packs and questions (port 3002)
services/scoring         Scoring and leaderboards (port 3003)
deploy/compose           docker-compose.yml and .env.example
deploy/postgres          Creates one database per service on first start
deploy/kafka             Creates the Kafka topics (one-shot init job)
docs/c4                  C4 diagrams as PlantUML (context, containers)
scripts                  smoke-m2.mjs, smoke-m3.mjs: end-to-end checks of milestones 2 and 3
```

Planned folders: `functions/results-card`, `frontends/{shell,player,host,admin}`, `deploy/k8s`,
`deploy/nginx`, `tutorial/`.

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
curl http://localhost:3000/health
```

| What | URL / port | Notes |
| --- | --- | --- |
| Gateway | http://localhost:3000/health | REST API under `/api/v1` |
| Gateway API docs (Swagger UI) | http://localhost:3000/api/docs | "Authorize" takes a bearer token |
| Gateway JWKS | http://localhost:3000/.well-known/jwks.json | Public keys that verify every token |
| RabbitMQ management UI | http://localhost:15672 | user `quizpub`, password `quizpub` |
| Kafka UI (optional) | http://localhost:18081 | start with `--profile tools` |
| PostgreSQL | localhost:15432 | databases `gateway`, `game`, `questions`, `scoring` |
| Redis | localhost:16379 | |
| Kafka (host clients) | localhost:19094 | containers use `kafka:9092` |
| RabbitMQ AMQP | localhost:15673 | containers use `rabbitmq:5672` |

Every host port can be changed in `deploy/compose/.env` (see `.env.example`). The defaults avoid the
standard ports (5432, 6379, ...) so they don't clash with a local Postgres or Redis, or with port
ranges that Windows and Hyper-V reserve. If `up` fails with "ports are not available" or "access
forbidden", list the reserved ranges with `netsh interface ipv4 show excludedportrange protocol=tcp`
and pick a free port in `.env`.

Infrastructure ports are bound to `127.0.0.1` only. Game, Questions and Scoring are not published;
they are reachable only inside the Docker network, as the plan requires.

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
  503 with the failing dependency when something is down. Used by the Docker healthchecks and,
  later, by Kubernetes readiness probes.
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

Check milestone 2 end to end (Node.js 22.12+ on the host, stack running):

```bash
node scripts/smoke-m2.mjs http://localhost:3000
```

Check that an internal service refuses a call without a token (it is not published, so ask from
inside its container):

```bash
docker compose -f deploy/compose/docker-compose.yml exec questions wget -q -S -O- http://127.0.0.1:3002/api/v1/packs
```

## Rooms and game flow (milestone 3)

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
correct answers. Answers and scoring come in milestone 4.

Play a whole game end to end (takes about 10 seconds):

```bash
node scripts/smoke-m3.mjs http://localhost:3000
```

## Documentation

C4 diagrams are in `docs/c4` as PlantUML text. Render them with the VS Code PlantUML extension or
`java -jar plantuml.jar docs/c4/*.puml`.
