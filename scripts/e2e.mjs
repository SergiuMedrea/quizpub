// End-to-end tests: runs every script in scripts/e2e against a running stack, one after the other.
//
//   node scripts/e2e.mjs                         (nginx at http://localhost:15080)
//   node scripts/e2e.mjs http://localhost:15081  (another port, see deploy/compose/.env)
//   pnpm test:e2e                                (same, default URL)
//
// Needs Node.js 22.12+ (built-in fetch and WebSocket) and the whole stack running. About a minute.
// Each script can also be run on its own: node scripts/e2e/<name>.mjs [url]

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = (process.argv[2] ?? process.env.QUIZPUB_URL ?? 'http://localhost:15080').replace(/\/$/, '');
const dir = join(dirname(fileURLToPath(import.meta.url)), 'e2e');

const suites = [
  ['auth-and-packs', 'Auth, tokens and question packs'],
  ['game-flow', 'Rooms and game flow over REST'],
  ['scoring', 'Answers and scoring through Kafka, replay'],
  ['realtime', 'Load balancing, Socket.IO, RabbitMQ job, FaaS results card'],
];

const failed = [];
for (const [name, title] of suites) {
  console.log(`\n=== ${title} (${name}.mjs)\n`);
  const { status } = spawnSync(process.execPath, [join(dir, `${name}.mjs`), BASE], { stdio: 'inherit' });
  if (status !== 0) failed.push(name);
}

console.log(failed.length === 0 ? '\nAll end-to-end tests passed.' : `\nFailed: ${failed.join(', ')}`);
process.exit(failed.length === 0 ? 0 : 1);
