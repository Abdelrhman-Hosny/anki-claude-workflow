// Card ids that differ between the sync tag and the working tree, compared by rendered Anki note,
// so a key that never reaches Anki (difficulty, importance, ...) is never an edit.
// Ids the tag's commit message lists under "Skipped (not reviewed):" were never pushed, so they count as added.
// Run: bun engine/changed-cards.ts <subject>   (prints `<id> added|edited|removed|type-changed`)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { loadTopics, toNote } from './to-anki';
import type { Card, Topic } from './types';

$.cwd(join(import.meta.dir, '..'));

type NoteByCard = Map<string, { card: Card; note: string }>;

function notesByCard(topics: Topic[], defaultDeck: string): NoteByCard {
  return new Map(topics.flatMap((t) => t.cards.map((card) => [card.id, { card, note: JSON.stringify(toNote(card, t.deck ?? defaultDeck)) }] as const)));
}

export async function loadTopicsAt(subject: string, base: string) {
  const dir = mkdtempSync(join(tmpdir(), 'changed-cards-'));
  try {
    await $`git archive ${base} -- ${`subjects/${subject}/topics.ts`} ${`subjects/${subject}/flashcards_*.ts`} | tar -x -C ${dir}`.quiet();
    return (await import(join(dir, 'subjects', subject, 'topics.ts'))) as { ALL_TOPICS: Topic[]; DEFAULT_DECK: string };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const getSkippedIds = (message: string) => new Set([...message.matchAll(/^Skipped \(not reviewed\): (.+)$/gm)].flatMap((m) => m[1].split(/,\s*/)));

export async function changedCards(subject: string, base = `sync/${subject}`) {
  const now = await loadTopics(subject);
  const current = notesByCard(now.ALL_TOPICS, now.DEFAULT_DECK);
  const hasBase = (await $`git rev-parse --verify -q ${base}`.nothrow().quiet()).exitCode === 0;
  if (!hasBase) return { added: [...current.keys()], edited: [], removed: [], typeChanged: [] };

  const then = await loadTopicsAt(subject, base);
  const synced = notesByCard(then.ALL_TOPICS, then.DEFAULT_DECK);
  const skipped = getSkippedIds(await $`git log -1 --format=%B ${base}`.text());

  const added: string[] = [], edited: string[] = [], typeChanged: string[] = [];
  for (const [id, { card, note }] of current) {
    const old = synced.get(id);
    if (!old || skipped.has(id)) added.push(id);
    else if (old.card.type !== card.type) typeChanged.push(id);
    else if (old.note !== note) edited.push(id);
  }
  return { added, edited, removed: [...synced.keys()].filter((id) => !current.has(id) && !skipped.has(id)), typeChanged };
}

if (import.meta.main) {
  const [subject] = process.argv.slice(2);
  if (!subject) {
    console.error('Usage: bun engine/changed-cards.ts <subject>');
    process.exit(1);
  }
  const { added, edited, removed, typeChanged } = await changedCards(subject);
  for (const id of added) console.log(id, 'added');
  for (const id of edited) console.log(id, 'edited');
  for (const id of typeChanged) console.log(id, 'type-changed');
  for (const id of removed) console.log(id, 'removed');
}
