# QuizPub

A live multiplayer trivia pub quiz built for the UBB Service Oriented Architecture master course.

A host opens a room on a big screen, players join from their phones with a room code or quick match,
answer timed questions and watch a leaderboard update after every answer. The system is a TypeScript
monorepo of NestJS microservices behind an API gateway, with Kafka, RabbitMQ, Redis, React micro
frontends (Module Federation) and an OpenFaaS function.

## Repository layout

```
packages/contracts       Shared constants, DTOs and event schemas (no framework code)
packages/nest-common     Shared NestJS code: service bootstrap, /health module (auth guards in milestone 2)
services/gateway         Public REST API (port 3000); later auth, Socket.IO hub
services/game            Rooms and game flow (port 3001)
services/questions       Question packs (port 3002)
services/scoring         Scoring and leaderboards (port 3003)
deploy/compose           docker-compose.yml and .env.example
deploy/postgres          Creates one database per service on first start
deploy/kafka             Creates the Kafka topics (one-shot init job)
docs/c4                  C4 diagrams as PlantUML (context, containers)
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
| Gateway | http://localhost:3000/health | REST API under `/api/v1` from milestone 2 |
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

Requirements: Node.js 22 or newer and pnpm 10 (`npm install -g pnpm@10`).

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

REST endpoints live under `/api/v1`.

## Documentation

C4 diagrams are in `docs/c4` as PlantUML text. Render them with the VS Code PlantUML extension or
`java -jar plantuml.jar docs/c4/*.puml`.
