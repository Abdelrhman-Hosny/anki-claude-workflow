// Mechanical leak checks from lessons.md #1. Findings may be intended cues: the reviewer judges.
// Run: bun engine/check-leaks.ts <subject> [<id,id,...>]   (exit 1 if any finding)
import { loadTopics } from './to-anki';

const BLANK = /\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g;

export function normalize(s: string): string {
  return s
    .replace(/\*\*/g, '')
    // Compare letters only: decompose, then drop combining marks (accents, diacritics).
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

if (import.meta.main) {
  const [subject, ids] = process.argv.slice(2);
  if (!subject) {
    console.error('Usage: bun engine/check-leaks.ts <subject> [<id,id,...>]');
    process.exit(1);
  }
  const only = ids ? new Set(ids.split(',')) : undefined;
  const cards = (await loadTopics(subject)).ALL_TOPICS.flatMap((t) => t.cards).filter((c) => !only || only.has(c.id));

  const findings: string[] = [];
  for (const card of cards) {
    const visible = normalize(card.front.replace(BLANK, ' '));
    const flag = (check: string, terms: string[]) => {
      for (const term of new Set(terms)) if (term && visible.includes(normalize(term))) findings.push(`${card.id} [leak] ${check}: "${term}"`);
    };
    flag('bold-in-front', [...card.back.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1].trim()));
    if (card.type === 'Cloze') flag('blank-in-front', [...card.front.matchAll(BLANK)].map((m) => m[1].replace(/\*\*/g, '').trim()).filter((a) => normalize(a).length >= 3));
  }
  for (const f of findings) console.log(f);
  process.exit(findings.length ? 1 : 0);
}
