// Per suggestion code: how often the user's verdict matched the page's suggestion, across every saved review.
// An uncarded point counts as a suggested drop: left untoggled at send it agreed, toggled to add it did not.
// A `known` drop of a card suggested keep (a good card whose fact the user already knows) is left out of the tally: it does not dispute it.
// After the table, each code's drops by dropReason (known, not-worth, none: duplicate panels and reviews before 2026-12).
// Run: bun engine/suggestion-agreement.ts [<review.json> ...]   (default: every subjects/*/reviews/*.json)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { DropReason } from './types';

const subjectsDir = join(import.meta.dir, '../subjects');
const files = process.argv.length > 2
  ? process.argv.slice(2)
  : readdirSync(subjectsDir).flatMap((s) => {
      const dir = join(subjectsDir, s, 'reviews');
      return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => join(dir, f)) : [];
    });

const readJson = (path: string) => {
  try {
    return JSON.parse(readFileSync(path, 'utf-8'));
  } catch {
    return null;
  }
};

const tally = new Map<string, { agreed: number; total: number }>();
const count = (code: string, agreed: boolean) => {
  const t = tally.get(code) ?? { agreed: 0, total: 0 };
  tally.set(code, { agreed: t.agreed + Number(agreed), total: t.total + 1 });
};
const drops = new Map<string, { known: number; 'not-worth': number; none: number }>();
let reviewCount = 0;
const latestFinalByPointsPath = new Map<string, { submittedAt: string; uncarded: Record<string, { shouldAdd?: boolean }> }>();
for (const file of files) {
  const review = readJson(file);
  if (!review?.verdicts) continue;
  reviewCount++;
  // Reviews before 2026-12 saved `suggested: true` or nothing, with no code to group by.
  for (const v of Object.values(review.verdicts) as { verdict: string | null; dropReason?: DropReason; suggested?: { verdict: string; code: string } }[]) {
    if (!v.suggested?.code || !v.verdict) continue;
    if (v.verdict === 'drop') {
      const d = drops.get(v.suggested.code) ?? { known: 0, 'not-worth': 0, none: 0 };
      d[v.dropReason ?? 'none']++;
      drops.set(v.suggested.code, d);
    }
    if (!(v.dropReason === 'known' && v.suggested.verdict === 'keep')) count(v.suggested.code, v.verdict === v.suggested.verdict);
  }
  // The points sit beside the review in <slug>-uncarded.json, and a review's name starts with its slug.
  // Count each uncarded file once, against the latest final send (never mid-checkpoint or once per round file).
  const points = readdirSync(dirname(file)).find((f) => f.endsWith('-uncarded.json') && basename(file).startsWith(f.replace(/uncarded\.json$/, '')));
  if (!review.submittedAt || review.undecidedCountAtSubmit || !points) continue;
  const pointsPath = join(dirname(file), points);
  const prev = latestFinalByPointsPath.get(pointsPath);
  if (!prev || review.submittedAt > prev.submittedAt) latestFinalByPointsPath.set(pointsPath, { submittedAt: review.submittedAt, uncarded: review.uncarded ?? {} });
}
for (const [pointsPath, { uncarded }] of latestFinalByPointsPath) {
  for (const p of readJson(pointsPath) ?? []) count(p.code, !uncarded[p.id]?.shouldAdd);
}

if (!tally.size) console.log(`No saved verdict carries a suggestion code yet (${reviewCount} review files read; the page saves one from 2026-12 on).`);
for (const [code, { agreed, total }] of [...tally].sort((a, b) => b[1].total - a[1].total)) {
  console.log(`${code.padEnd(14)} ${`${agreed}/${total}`.padStart(7)}  ${Math.round((100 * agreed) / total)}%`);
}
if (drops.size) console.log('\nDrops by reason (known / not-worth / none):');
for (const [code, d] of [...drops].sort((a, b) => a[0].localeCompare(b[0]))) {
  console.log(`${code.padEnd(14)} ${d.known} / ${d['not-worth']} / ${d.none}`);
}
