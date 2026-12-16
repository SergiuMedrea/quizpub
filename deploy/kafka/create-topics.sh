#!/bin/sh
# One-shot job: creates the QuizPub Kafka topics (3 partitions each, keyed by gameId).
# Topic names must match KafkaTopic in packages/contracts/src/messaging.ts.
set -eu

BOOTSTRAP="${KAFKA_BOOTSTRAP:-kafka:9092}"
PARTITIONS="${KAFKA_TOPIC_PARTITIONS:-3}"

for topic in game.events answers.submitted leaderboard.updated game.results; do
  /opt/kafka/bin/kafka-topics.sh --bootstrap-server "$BOOTSTRAP" \
    --create --if-not-exists --topic "$topic" \
    --partitions "$PARTITIONS" --replication-factor 1
done

/opt/kafka/bin/kafka-topics.sh --bootstrap-server "$BOOTSTRAP" --list
