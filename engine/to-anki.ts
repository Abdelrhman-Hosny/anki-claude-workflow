// Card -> Anki note conversion, shaped for the anki MCP server's addNotes / updateNoteFields.
// Run: bun engine/to-anki.ts <subject> <id,id,...>   (prints a JSON array of notes, in the given id order)
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { POINT_KINDS, type Card, type Topic } from './types';

export const NOTETYPE: Record<Card['type'], string> = {
  Basic: 'Basic',
  Cloze: 'Cloze',
  'Basic (reversed)': 'Basic (and reversed card)',
};

const FIELDS: Record<Card['type'], [string, string]> = {
  Basic: ['Front', 'Back'],
  Cloze: ['Text', 'Back Extra'],
  'Basic (reversed)': ['Front', 'Back'],
};

export function mdToHtml(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .split('\n')
    .join('<br>');
}

// Fingerprint of the text a review verdict approved; sync's review gate compares it with the card's current text.
export function cardHash(card: Card): string {
  return createHash('sha1').update(JSON.stringify([card.type, card.front, card.back])).digest('hex').slice(0, 12);
}

export function toNote(card: Card, deck: string) {
  const [front, back] = FIELDS[card.type];
  return {
    id: card.id,
    deck,
    modelName: NOTETYPE[card.type],
    fields: { [front]: mdToHtml(card.front), [back]: mdToHtml(card.back) },
    tags: [card.tag, `id::${card.id}`],
  };
}

export async function loadTopics(subject: string) {
  return (await import(join(import.meta.dir, '../subjects', subject, 'topics.ts'))) as { ALL_TOPICS: Topic[]; DEFAULT_DECK: string };
}

/** Every problem that would make a card unsafe to send to Anki, across the whole subject. */
export function validate(topics: Topic[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const topic of topics) {
    for (const card of topic.cards) {
      if (!card.id) errors.push(`Empty id in topic ${topic.name}`);
      if (seen.has(card.id)) errors.push(`Duplicate id across topics: ${card.id}`);
      seen.add(card.id);
      if (!new RegExp(`^${topic.name}-\\d{4}$`).test(card.id)) errors.push(`Id ${card.id} in topic ${topic.name} is not ${topic.name}-NNNN`);
      if (!card.tag) errors.push(`Empty tag on card ${card.id}`);
      if (/\s/.test(card.tag)) errors.push(`Whitespace in tag on card ${card.id}`);
      if (!Object.hasOwn(NOTETYPE, card.type)) errors.push(`Unknown type on card ${card.id}: ${card.type}`);
      if (card.difficulty && !['too-easy', 'easy', 'medium', 'hard'].includes(card.difficulty)) errors.push(`Unknown difficulty on card ${card.id}: ${card.difficulty}`);
      if (card.importance && !['core', 'good-to-know'].includes(card.importance)) errors.push(`Unknown importance on card ${card.id}: ${card.importance}`);
      if (card.pointKind && !POINT_KINDS.includes(card.pointKind)) errors.push(`Unknown pointKind on card ${card.id}: ${card.pointKind}`);
      if (card.type === 'Cloze' && !/\{\{c\d+::/.test(card.front)) errors.push(`Cloze card ${card.id} has no {{cN::...}} marker`);
      if ([card.id, card.tag, card.front, card.back].some((s) => s.includes('\t'))) errors.push(`Literal tab in card ${card.id}`);
    }
  }
  return errors;
}

if (import.meta.main) {
  const [subject, ids] = process.argv.slice(2);
  if (!subject || !ids) {
    console.error('Usage: bun engine/to-anki.ts <subject> <id,id,...>');
    process.exit(1);
  }
  const { ALL_TOPICS, DEFAULT_DECK } = await loadTopics(subject);
  const errors = validate(ALL_TOPICS);
  if (errors.length) {
    for (const e of errors) console.error(e);
    process.exit(1);
  }
  const byId = new Map(ALL_TOPICS.flatMap((t) => t.cards.map((c) => [c.id, toNote(c, t.deck ?? DEFAULT_DECK)] as const)));
  const missing = ids.split(',').filter((id) => !byId.has(id));
  if (missing.length) {
    console.error(`Unknown id(s): ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log(JSON.stringify(ids.split(',').map((id) => byId.get(id)), null, 2));
}
