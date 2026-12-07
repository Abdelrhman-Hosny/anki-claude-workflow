// The order /sync adds a topic's new notes to Anki (card-rules.md → Card order), so new cards come up easy first and mixed:
// difficulty tiers easy (with too-easy), medium, hard, then cards with no difficulty; within a tier, round-robin across the
// concepts in a shuffled order seeded by `<slug>:<tier>` (deterministic, so the dry run and the apply agree). Cards with no concept (older decks)
// keep array order, after the others.
import type { Card } from './types';

const TIERS = [['too-easy', 'easy'], ['medium'], ['hard']] as const;
const tierOf = (card: Card) => (card.difficulty ? TIERS.findIndex((t) => (t as readonly string[]).includes(card.difficulty!)) : TIERS.length);

// mulberry32 seeded by an FNV-1a hash of the string.
function seededRandom(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], seed: string): T[] {
  const out = [...items], random = seededRandom(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** `cards` are one topic's new cards in array order; returns them in Anki insertion order. */
export function insertOrder(slug: string, cards: Card[]): Card[] {
  const out: Card[] = [];
  const tiers = [...Map.groupBy(cards.filter((c) => c.concept), tierOf)].sort(([a], [b]) => a - b);
  for (const [tier, tierCards] of tiers) {
    // Round-robin, picking the concept with the most cards left that is not the last one placed (ties: shuffled order),
    // which avoids two adjacent cards of one concept whenever possible, across tier boundaries too.
    const queues = shuffle([...Map.groupBy(tierCards, (c) => c.concept!).values()], `${slug}:${tier}`);
    for (let left = tierCards.length; left > 0; left--) {
      const last = out.at(-1)?.concept;
      const open = queues.filter((q) => q.length);
      const pick = open.reduce((best, q) => ((q[0].concept !== last && (best[0].concept === last || q.length > best.length)) ? q : best), open[0]);
      out.push(pick.shift()!);
      queues.push(...queues.splice(queues.indexOf(pick), 1));
    }
  }
  return out.concat(cards.filter((c) => !c.concept));
}
