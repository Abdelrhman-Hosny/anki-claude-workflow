// Sync's review gate: whether each card's latest saved verdict lets it be pushed as a new note.
// pass: latest verdict (by updatedAt, across reviews/*.json) is `keep`, or a `fix` saved before verdicts carried
// cardAtVerdict (review-page used to re-stamp those), and its hash equals the card's current cardHash.
// topic-incomplete: the card passes, but another added card of its topic does not, so the topic waits whole.
// Run: bun engine/review-gate.ts <subject>   (prints `<id> pass|not-reviewed|stale-review|topic-incomplete`)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changedCards } from './changed-cards';
import { cardHash, loadTopics } from './to-anki';

type Status = 'pass' | 'not-reviewed' | 'stale-review' | 'topic-incomplete';
type Verdict = { verdict: string; hash?: string; updatedAt?: string; cardAtVerdict?: unknown };

export async function reviewGate(subject: string) {
  const dir = join(import.meta.dir, '../subjects', subject, 'reviews');
  const latest: Record<string, Verdict> = {};
  for (const file of (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith('.json'))) {
    let savedReview;
    try {
      savedReview = JSON.parse(readFileSync(join(dir, file), 'utf-8'));
    } catch {
      continue; // a file still being written
    }
    for (const [id, v] of Object.entries<Verdict>(savedReview?.verdicts ?? {}))
      if (!latest[id] || (v.updatedAt ?? '') > (latest[id].updatedAt ?? '')) latest[id] = v;
  }

  const statusById = new Map<string, Status>();
  const { ALL_TOPICS } = await loadTopics(subject);
  for (const card of ALL_TOPICS.flatMap((t) => t.cards)) {
    const v = latest[card.id];
    const isApproved = v?.verdict === 'keep' || (v?.verdict === 'fix' && !v.cardAtVerdict);
    statusById.set(card.id, !isApproved ? 'not-reviewed' : v.hash === cardHash(card) ? 'pass' : v.hash ? 'stale-review' : 'not-reviewed');
  }

  const added = new Set((await changedCards(subject)).added);
  for (const topic of ALL_TOPICS) {
    const addedIds = topic.cards.map((c) => c.id).filter((id) => added.has(id));
    if (addedIds.every((id) => statusById.get(id) === 'pass')) continue;
    for (const id of addedIds) if (statusById.get(id) === 'pass') statusById.set(id, 'topic-incomplete');
  }
  return statusById;
}

if (import.meta.main) {
  const [subject] = process.argv.slice(2);
  if (!subject) {
    console.error('Usage: bun engine/review-gate.ts <subject>');
    process.exit(1);
  }
  for (const [id, status] of await reviewGate(subject)) console.log(id, status);
}
