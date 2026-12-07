// Mechanical card rules (card-rules.md), on new and edited cards only (changed-cards.ts), plus topic-level checks.
// `error` lines block the draft and the sync; `audit` lines are candidates for /audit to rule on.
// Run: bun engine/lint.ts <subject> [<slug>]   (prints `<id|slug> error|audit <check>: <detail>`, exit 1 on any error)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { changedCards } from './changed-cards';
import { normalize } from './check-leaks';
import { loadTopics, validate } from './to-anki';
import type { Card, Topic } from './types';

const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g;
const SKELETON = /(id|type|tag): '[^']*'/g;
const SOURCE_LINE = /^\(Source: .+\)$/;
const EXAMPLE_WORD = /\be\.g\.|\b(for example|for instance|such as|like)\b/i;

const hits: string[] = [];
const hit = (where: string, level: 'error' | 'audit', check: string, detail: string) => hits.push(`${where} ${level} ${check}: ${detail}`);

function lineNumbersByCloze(front: string): Map<string, Set<number>> {
  const lines = new Map<string, Set<number>>();
  for (const m of front.matchAll(CLOZE)) {
    const first = front.slice(0, m.index).split('\n').length;
    const last = first + m[0].split('\n').length - 1;
    const set = lines.get(m[1]) ?? new Set<number>();
    for (let n = first; n <= last; n++) set.add(n);
    lines.set(m[1], set);
  }
  return lines;
}

function checkTopic(subject: string, topic: Topic, source: string, index: string) {
  if (!/^\/\/ scope: (source-only|supplemented)\n/.test(source)) hit(topic.name, 'error', 'scope-line', `first line of ${topic.file} is not "// scope: source-only|supplemented"`);

  const row = index.split('\n').find((l) => l.startsWith(`| ${topic.name} |`));
  if (!row) return hit(topic.name, 'error', 'registry', `no row in subjects/${subject}/_index.md`);
  const [basic, cloze, reversed, , nextId] = row.split('|').map((c) => c.trim()).slice(4, 9).map(Number);
  const count = (type: Card['type']) => topic.cards.filter((c) => c.type === type).length;
  if (basic !== count('Basic') || cloze !== count('Cloze') || reversed !== count('Basic (reversed)'))
    hit(topic.name, 'error', 'registry', `_index.md counts ${basic}/${cloze}/${reversed}, file has ${count('Basic')}/${count('Cloze')}/${count('Basic (reversed)')} (basic/cloze/reversed)`);
  const retired = [...source.matchAll(/RETIRED: [a-z0-9_]+-(\d+)/g)].map((m) => Number(m[1]));
  const highest = Math.max(0, ...topic.cards.map((c) => Number(c.id.split('-').pop())), ...retired);
  if (!(nextId > highest)) hit(topic.name, 'error', 'registry', `_index.md next id ${nextId} is not above the highest used or retired id ${highest}`);
}

const RANK = { 'too-easy': 0, easy: 0, medium: 1, hard: 2 } as const;

// card-rules.md → Card order: each concept's cards contiguous, easy → hard. Cards with no concept (older decks) are skipped.
function checkOrder(topic: Topic) {
  const cards = topic.cards.filter((c) => c.concept);
  const closed = new Set<string>();
  cards.forEach((card, i) => {
    const prev = cards[i - 1];
    if (prev?.concept === card.concept) {
      if (card.difficulty && prev.difficulty && RANK[card.difficulty] < RANK[prev.difficulty])
        hit(card.id, 'error', 'concept-order', `${card.difficulty} after ${prev.id} (${prev.difficulty}) in concept ${card.concept}: easy → hard within a concept`);
      return;
    }
    if (prev) closed.add(prev.concept!);
    if (closed.has(card.concept!)) hit(card.id, 'error', 'concept-split', `concept ${card.concept} resumes here after other concepts: keep its cards together`);
  });
}

async function checkSkeleton(subject: string, topic: Topic, source: string) {
  const path = `subjects/${subject}/${topic.file}`;
  const atHead = await $`git show HEAD:${path}`.cwd(join(import.meta.dir, '..')).nothrow().quiet();
  if (atHead.exitCode !== 0) return;
  const now: string[] = source.match(SKELETON) ?? [];
  for (const line of atHead.text().match(SKELETON) ?? []) {
    const i = now.indexOf(line);
    if (i >= 0) now.splice(i, 1);
    else hit(topic.name, 'audit', 'skeleton', `${line} is at HEAD but not in ${topic.file}: confirm it was removed or changed on purpose`);
  }
}

const words = (s: string) => normalize(s).split(/[^\p{L}]+/u).filter(Boolean);

function checkCard(card: Card, isAdded: boolean, usesConcepts: boolean, source: string, dropped: ReturnType<typeof readDropped>) {
  const error = (check: string, detail: string) => hit(card.id, 'error', check, detail);
  const audit = (check: string, detail: string) => hit(card.id, 'audit', check, detail);
  const clozeLines = lineNumbersByCloze(card.front);

  if (isAdded && card.type !== 'Cloze') error('not-cloze', `new card is ${card.type}; every new card is a Cloze`);
  if (clozeLines.size > 1) audit('multi-number', `cloze numbers ${[...clozeLines.keys()].map((n) => 'c' + n).join(', ')}: confirm it is a rule card`);
  if (/<\/?b>/.test(card.front + card.back)) error('bold-tag', 'write **bold**, not <b>');

  const block = source.slice(source.indexOf(`id: '${card.id}'`)).split(/\n\s*id: '/)[0];
  for (const field of ['front', 'back'] as const)
    if (card[field].includes('\n') && !/^\[/.test(block.split(`${field}:`)[1]?.trimStart() ?? '')) error('unjoined-field', `multi-line ${field} is one string; write an array joined with '\\n'`);

  const lastBackLine = card.back.split('\n').pop() ?? '';
  if (!SOURCE_LINE.test(lastBackLine)) error('source-line', `back's last line is not "(Source: ...)": "${lastBackLine.slice(0, 60)}"`);
  // Older synced cards predate these fields and are not retrofitted, so an edit to one does not need them.
  if (isAdded) for (const key of ['difficulty', 'importance', 'pointKind', 'whyInLesson'] as const) if (!card[key]) error('missing-field', `${key} is not set`);
  // An edited card needs a concept only in a topic that already uses them; older decks are not retrofitted.
  if ((isAdded || usesConcepts) && !card.concept?.trim()) error('missing-field', 'concept is not set');

  for (const [n, lines] of clozeLines) if (lines.size > 4) audit('set-size', `c${n} spans ${lines.size} lines; a set recalled whole holds at most 4 (a whole rule may hold ~5)`);

  const frontLines = card.front.split('\n');
  if (/^(\*\*)?Define\b/.test(frontLines[0]) && !EXAMPLE_WORD.test(card.front)) audit('no-example', 'definition with no example on the front');
  if (clozeLines.size > 1)
    for (const [, lines] of clozeLines) for (const n of lines) if (!EXAMPLE_WORD.test(frontLines[n - 1]) && !frontLines[n - 1].includes('**')) audit('no-example', `rule line ${n} has no example: "${frontLines[n - 1].slice(0, 60)}"`);

  const headwords = [...card.front.matchAll(/\*\*(.+?)\*\*/g)].map((m) => normalize(m[1])).filter((t) => t.length >= 3);
  const clozeWords = new Set([...card.front.matchAll(CLOZE)].flatMap((m) => words(m[2])).filter((w) => w.length >= 4));
  for (const { row, text, rowWords } of dropped) {
    const shared = [...clozeWords].filter((w) => rowWords.has(w));
    if (headwords.some((h) => text.includes(h)) || shared.length >= 2) audit('dropped-match', row);
  }
}

function readDropped(subject: string) {
  const path = join(import.meta.dir, '../subjects', subject, 'dropped.md');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf-8')
    .split('\n')
    .filter((l) => /^\| \d{4}-\d\d-\d\d /.test(l))
    .map((row) => {
      const [, , , point, question] = row.split('|');
      const text = normalize(`${point} ${question}`);
      return { row: row.trim(), text, rowWords: new Set(words(text)) };
    });
}

if (import.meta.main) {
  const [subject, slug] = process.argv.slice(2);
  if (!subject) {
    console.error('Usage: bun engine/lint.ts <subject> [<slug>]');
    process.exit(1);
  }
  const dir = join(import.meta.dir, '../subjects', subject);
  const { ALL_TOPICS } = await loadTopics(subject);
  for (const e of validate(ALL_TOPICS)) hit(subject, 'error', 'validate', e);
  const registered = new Set(ALL_TOPICS.map((t) => t.file));
  for (const file of readdirSync(dir).filter((f) => /^flashcards_.*\.ts$/.test(f) && !registered.has(f))) hit(subject, 'error', 'unregistered-topic', `${file} is not in topics.ts ALL_TOPICS`);

  const { added, edited, typeChanged } = await changedCards(subject);
  const addedIds = new Set(added);
  const inScope = new Set([...added, ...edited, ...typeChanged]);
  const index = readFileSync(join(dir, '_index.md'), 'utf-8');
  const dropped = readDropped(subject);
  for (const topic of ALL_TOPICS.filter((t) => !slug || t.name === slug)) {
    const source = readFileSync(join(dir, topic.file), 'utf-8');
    checkTopic(subject, topic, source, index);
    await checkSkeleton(subject, topic, source);
    checkOrder(topic);
    const usesConcepts = topic.cards.some((c) => c.concept);
    for (const card of topic.cards.filter((c) => inScope.has(c.id))) checkCard(card, addedIds.has(card.id), usesConcepts, source, dropped);
  }
  for (const h of hits) console.log(h);
  process.exit(hits.some((h) => /^\S+ error /.test(h)) ? 1 : 0);
}
