// Prints cards as JSONL ({ id, topic, front, back }), one card per line, so drafting and audit agents can grep for duplicates.
// Run: bun engine/summary.ts <subject> [--recent N] [--topic <slug>]   |   bun engine/summary.ts --all
// --recent and --topic each narrow the topics; given together, a card prints when either selects its topic.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadTopics } from './to-anki';

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const subjectsDir = join(import.meta.dir, '../subjects');
const subjects = args[0] === '--all' ? readdirSync(subjectsDir).filter((s) => existsSync(join(subjectsDir, s, 'topics.ts'))) : [args[0]];

for (const subject of subjects) {
  const { ALL_TOPICS } = await loadTopics(subject);
  const recent = option('--recent');
  const topic = option('--topic');
  const topics = recent || topic ? ALL_TOPICS.filter((t, i) => (recent && i >= ALL_TOPICS.length - Number(recent)) || t.name === topic) : ALL_TOPICS;
  for (const t of topics) for (const { id, front, back } of t.cards) console.log(JSON.stringify({ id, topic: t.name, front, back }));
}
