# Reliable event-driven scoring: transactional outbox, idempotent consumers and replay with Kafka

## 1. The problem

QuizPub is a live pub quiz built from microservices. The **Game** service runs the rooms (start the
game, open and close questions), the **gateway** accepts the players' answers, and the **Scoring**
service computes the points. They don't call each other for this: they talk through Kafka.

Event-driven systems trade a simple function call for three hard questions:

1. **Can an event be lost or invented?** Game must change its database *and* publish to Kafka. Those
   are two systems with no shared transaction. Publish first and then fail the database update, and
   Scoring hears about a question that never opened. Update first and crash before publishing, and
   Scoring never hears about it.
2. **What if an event arrives twice?** Kafka consumers get *at-least-once* delivery: after a crash or
   a rebalance, messages are read again. A naive consumer would give a player points twice.
3. **Can we trust the result?** If Kafka is the source of truth, reading it again from the start must
   give exactly the same leaderboard.

QuizPub answers them with three patterns: the **transactional outbox** (no lost events), the
**idempotent consumer** (duplicates are harmless) and a **pure scoring function with replay**
(the result can be rebuilt and checked at any time).

## 2. Architecture

```mermaid
flowchart LR
  H[Host] -- REST start/next --> G[Game service]
  G -- one DB transaction --> GDB[(game DB:\nrooms, rounds + outbox)]
  GDB -- relay, in id order --> K1[[Kafka: game.events]]
  P[Players] -- REST answer --> GW[Gateway]
  GW -- 202 Accepted --> K2[[Kafka: answers.submitted]]
  K1 --> S[Scoring\nconsumer group 'scoring']
  K2 --> S
  S -- INSERT ... ON CONFLICT DO NOTHING --> SDB[(scoring DB: facts)]
  SDB -- pure function --> L[leaderboard:\nRedis + leaderboard.updated]
  K1 -. replay from offset 0 .-> R[Replay check]
  K2 -.-> R
```

Every message uses the **game id as its Kafka key**, so all events of one game land in one partition
and stay in order.

## 3. Pattern 1: the transactional outbox (Game service)

Instead of publishing to Kafka, Game inserts the event into an `outbox` table **in the same
transaction** as the state change (`services/game/src/rooms/rooms.service.ts`, starting a game):

```ts
await this.dataSource.transaction(async (m) => {
  const result = await m.update(Room, { id: room.id, state: GameState.Lobby },
    { state: GameState.QuestionOpen, currentRound: 0, startedAt: now });
  if (result.affected !== 1) throw new ConflictException('The game was started at the same time');
  await m.insert(Round, /* the picked questions */);
  await this.queueQuestionOpened(m, room.id, 0, first.id, now, closesAt); // -> outbox.add(m, ...)
});
this.outbox.flushSoon(); // after commit: publish now instead of at the next poll
```

Postgres now guarantees "room started" and "QuestionOpened queued" are saved together or not at all.
A **relay** copies the rows to Kafka (`services/game/src/outbox/outbox.service.ts`):

```ts
private publishBatch(): Promise<number> {
  return this.dataSource.transaction(async (m) => {
    // With several Game replicas, only one relay publishes at a time, so the order holds.
    const [{ locked }] = await m.query('SELECT pg_try_advisory_xact_lock($1) AS locked', [RELAY_LOCK_ID]);
    if (!locked) return 0;
    const rows = await m.find(OutboxEvent,
      { where: { publishedAt: IsNull() }, order: { id: 'ASC' }, take: BATCH_SIZE });
    for (const group of groupByTopic(rows)) await this.publisher.publish(group.topic, group.events);
    await m.update(OutboxEvent, { id: In(rows.map((r) => r.id)) }, { publishedAt: new Date() });
    return rows.length;
  });
}
```

The relay runs every second and whenever `flushSoon()` pokes it. If Kafka is down, the rows wait and
the game keeps working; when Kafka returns, the backlog goes out in order. A partial index on
`"publishedAt" IS NULL` keeps "what is left to send" fast.

The outbox gives **at-least-once**, not exactly-once: if Game crashes after Kafka stored a batch but
before the rows were marked as sent, that batch is sent again. That is why pattern 2 is required.

## 4. Pattern 2: the idempotent consumer (Scoring service)

Scoring reads both topics in the consumer group `scoring`
(`services/scoring/src/scoring/events.consumer.ts`). kafkajs commits an offset only after
`eachMessage` returns, so a message whose handling throws (database down) is read again: nothing
is lost, but anything may be processed twice.

```ts
eachMessage: async ({ topic, partition, message }) => {
  const event = parseEnvelope(message.value);
  if (!event || event.version > EVENT_VERSION) return; // a poison message must not block the partition
  await this.scoring.handle(event, { partition, offset: message.offset });
},
```

Scoring therefore never does "add 800 points". It stores **facts** keyed by their natural identity,
and the first copy wins (`services/scoring/src/scoring/facts.store.ts`):

```ts
case AnswerEventType.AnswerSubmitted:
  await insertIgnore(m, ScoringAnswer, { gameId, playerId: p.playerId, questionId: p.questionId,
    choice: p.choice, submittedAt: new Date(p.submittedAt), kafkaPartition, kafkaOffset });
// ...
case GameEventType.QuestionClosed:
  await m.update(ScoringRound, { gameId, roundIndex: p.roundIndex, closedAt: IsNull() },
    { closedAt: new Date(p.closedAt) });

async function insertIgnore(m, entity, values) {   // INSERT ... ON CONFLICT DO NOTHING
  await m.createQueryBuilder().insert().into(entity).values(values).orIgnore().execute();
}
```

The primary key of `answers` is `(gameId, playerId, questionId)`. A duplicated Kafka message, a
retried HTTP request or a player who taps twice all hit the same key and change nothing. "Close" and
"finish" are `UPDATE ... WHERE column IS NULL`, so they happen once.

After recording a fact, Scoring **recomputes the whole game** from its facts instead of updating a
running total (`scoring.service.ts`):

```ts
await this.dataSource.transaction(async (m) => {
  await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [gameId]); // one recompute per game
  const { game, facts } = await this.facts.load(gameId, m);
  const players = await this.score(facts);
  if (sameScores(scores, game.scores) && game.version > 0 && !announceResults) return; // nothing new
  await m.update(ScoringGame, { id: gameId }, { version: game.version + 1, scores });
  await this.leaderboards.write(gameId, rank(players));            // Redis sorted set
  await this.publisher.publish(KafkaTopic.LeaderboardUpdated, [/* top 10 + deltas */]);
});
```

A duplicate gives the same scores, so the version doesn't move and nothing is published. At-least-once
delivery plus idempotent facts gives **exactly-once scoring**.

## 5. Pattern 3: a pure scoring function and replay

`services/scoring/src/scoring/scoring-rules.ts` holds the rules as one pure function: facts in,
scores out, no database, no clock, no randomness. Lateness is decided by comparing `submittedAt`
(stamped by the gateway) with the round's deadline, never by when Scoring happened to read the
message. That matters because answers and game events are on two topics, and Kafka keeps order only
inside one partition.

Because the function is pure and Kafka keeps the log, the leaderboard can be rebuilt. The
`POST /api/v1/games/{id}/replay` endpoint (`replay.service.ts`) does a **read-only check**:

```ts
// Read everything from offset 0 with a throwaway group, so the real "scoring" offsets don't move.
const consumer = this.kafka.consumer({ groupId: `scoring-replay-${randomUUID()}` });
await consumer.subscribe({ topics, fromBeginning: true });
// ... keep the messages whose key is this gameId, stop at the end offsets read before starting
const facts = buildFacts(events);                 // same "first copy wins" rules as FactsStore
const ranking = rank(await this.scoring.score(facts)); // same pure function as the live path
```

`GamesService.replayCheck` returns the stored and the replayed leaderboards and `identical: true|false`.
A full rebuild (section 6, step 4) goes further: it empties Scoring's tables and lets the real
consumer read the whole log again.

## 6. Run it yourself

You need Docker and Node.js 22.12+. The commands are for Windows `cmd` (on Linux/macOS replace
`findstr` with `grep`). To keep them short, set an alias first:

```bat
git clone https://github.com/SergiuMedrea/quizpub.git
cd quizpub
doskey dc=docker compose -f deploy/compose/docker-compose.yml $*
dc up -d --build
dc ps
```

Wait until every service is `healthy`.

**1. Automated check.** This plays a game over REST, sends a second answer to the same question (it
gets 202, but the first one wins), checks the points, and calls the replay endpoint:

```bat
node scripts/e2e/scoring.mjs
```

Look for `PASS  replaying Kafka gives the same leaderboard` and `replay read N Kafka messages`.

**2. Play a game** in the browser so there is data: open `http://localhost:15080/#/host`, register,
create a room, join from a private window at `http://localhost:15080`, start, answer a few questions,
**End game**. Then look at the stored scores and their versions:

```bat
dc exec postgres psql -U quizpub -d scoring -c "SELECT code, version, scores FROM games"
```

**3. Duplicate delivery.** Make Kafka deliver *every* message to Scoring again, without deleting
anything, by moving the group's offsets back to the start:

```bat
dc stop scoring
dc exec kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group scoring --reset-offsets --to-earliest --all-topics --execute
dc start scoring
dc logs -f scoring
```

Scoring re-reads the whole log (all games). Run the `SELECT` from step 2 again: **the versions and
scores are unchanged**, and no new `leaderboard vN` lines appear in the log. Every message was a
duplicate, every insert hit its key, and every recompute found nothing new.

**4. Full rebuild from the log.** Now delete Scoring's state and let it rebuild:

```bat
dc stop scoring
dc exec postgres psql -U quizpub -d scoring -c "TRUNCATE games, players, rounds, answers"
dc exec kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group scoring --reset-offsets --to-earliest --all-topics --execute
dc start scoring
```

After a few seconds the `SELECT` shows the same scores as before (only the version numbers can
differ, because they count recomputes). The database was a cache of the log, not the source of truth.

**5. The outbox at work.** Start a new game, then take Kafka away:

```bat
dc stop kafka
```

As the host, click **Next question**: it still works, because Game only writes to its own database.
(Players can't answer now: the gateway returns 503 because it publishes answers to Kafka directly.)
The events pile up in the outbox, and the Game log says `Outbox publish failed, will retry`:

```bat
dc exec postgres psql -U quizpub -d game -c "SELECT count(*) FROM outbox WHERE \"publishedAt\" IS NULL"
dc start kafka
dc logs game | findstr /C:"Kafka is reachable again"
```

Once Kafka is back, the count drops to 0 and Scoring receives the backlog in order.

## 7. Limits and lessons

- **The outbox delays events by up to one poll** if `flushSoon()` is missed (one second here).
  Log-tailing tools such as Debezium read the Postgres WAL instead and avoid the polling.
- **Replay only works while Kafka keeps the messages.** Topic retention must be longer than the
  period you want to rebuild, or you need compaction or snapshots.
- **Recomputing the whole game** on every message is cheap for a quiz (50 players, a few dozen
  questions). Larger aggregates need incremental updates, and then idempotency must be tracked by
  event id instead.
- **Checklist:** write state and event in one transaction; publish from the outbox in order; key
  messages by aggregate id; commit offsets after processing; store facts under natural keys with
  "first copy wins"; derive results with a pure function; keep a replay check to prove it.
