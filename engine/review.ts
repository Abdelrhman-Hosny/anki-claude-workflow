// Serves subjects/<subject>/flashcards_<slug>.ts as one HTML review page (a comma-separated <slug,slug> puts several files on one page, in order); per-card Keep/Fix/Drop/Comment verdicts save to
// subjects/<subject>/reviews/<name>.json, each with the `hash` (cardHash) and the `cardAtVerdict` ({type, front, back}) of the card it was given on,
// and `suggested` ({verdict, code}), the page's suggestion at that moment. A Drop from a card's own buttons also saves `dropReason` (DROP_REASONS):
// `not-worth` (Drop · not worth, also Space on a suggested drop) or `known` (Drop · know it); a duplicate panel's drops save none.
// Run: bun engine/review.ts <subject> <slug[,slug...]> --title <title> --name <review-name> [--ids <id,id,...>] [--findings <f.json>]
//        [--questions <q.json>] [--why <why.json>] [--by concept|deck|importance|difficulty|layer] [--port 4321] [--out <page.html>]
//        [--suggest <s.json>] [--uncarded <u.json>] [--replies <r.json>] [--reviews <dir>] [--no-open]
//      bun engine/review.ts --resume <review.json> [--ids <id,id,...>] [--port <n>] [--no-open]
// --findings, --questions, --why, --suggest, --uncarded and --replies default to <reviews>/<first slug>-findings.json (and so on) when that file exists.
// The page polls GET /data every 5 s; the server rebuilds it from the deck and input files, so Claude's edits and replies show without a reload.
// --why {"<id>": "<reason>"}: those ids, each showing its reason, lead the page; the rest go under "Minor or no changes".
// --suggest {"<id>": {"verdict": "keep"|"drop", "code": "<SUGGESTION_CODES>", "reason": "<line>"}}: shown on the card, never applied.
// --uncarded [{"id", "point", "code", "location", "cardId"?}]: one-line points with an Add toggle, saved as uncarded.<id>.shouldAdd; a point's
// cardId (its drafted card) is shown even outside --ids, under "Back from your requests".
// --replies {"<id>": {"text", "at"}}: Claude's answer to a Fix or Comment; newer than the verdict, the card comes back undecided with it.
// A card whose Fix or Comment verdict was given on different text comes back under "Back from your requests" with the diff and counts as undecided.
// duplicate-fact findings become one panel per group, its cards side by side under one group verdict; a finding's `droppedRow` (a dropped.md
// row, verbatim) is a side of its own. An id in the group from another subject stays plain text.
// Send writes `submittedAt`, `undecidedCountAtSubmit` (0 on the final send; more is a checkpoint, "Send what's done") and `appliedAt: null` the
// first time; the session that applies the verdicts sets `appliedAt` (engine/pending-reviews.ts lists the files it has not).
// Each topic's scope (its `// scope:` first line, none = source-only) can be changed on the page and saves under `scope`.
// Its `<slug>_issues.md` claim lines ending "Ask the teacher." are listed read-only.
// --by concept (the default when any shown card sets `concept`): one group per concept in deck order, cards easiest first inside each
// (too-easy and easy, medium, hard, unrated). A card's `coveredBy` ids show as "Covered by" links.
// --by deck (the default otherwise): the cards in deck order, the topic files in registry (topics.ts) order and each file's array order, one group per
// topic; the leading groups keep that order too. --by importance: Core, Good to know, Unrated importance; each split by difficulty, easiest
// first. --by difficulty or layer: one group each. --file <deck.ts[,deck.ts]> reads cards from other files.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, join, resolve } from 'node:path';
import { cardHash, loadTopics, mdToHtml, validate } from './to-anki';
import { DROP_REASONS, SUGGESTION_CODES, type Card, type SuggestionCode } from './types';

const LEVELS = ['too-easy', 'easy', 'medium', 'hard', 'unrated'];
const IMPORTANCE: Record<string, string> = { core: 'Core', 'good-to-know': 'Good to know', unrated: 'Unrated importance' };
const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;
const CARD_ID = /\b[a-z][a-z0-9_]*-\d{4}\b/g;
const SCOPES = ['source-only', 'supplemented'];
const ASK_TEACHER = /\bclaim:.*Ask the teacher\.\s*$/;

// The page gives each line its own direction (unicode-bidi: plaintext), so a line with no letter, such as a lone [...] blank, would fall back to
// left to right; in a right-to-left card it starts with an RLM instead. Page only: Anki gets mdToHtml's output.
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/; // any right-to-left script
function pageHtml(text: string): string {
  const html = mdToHtml(text);
  if (!RTL.test(html)) return html;
  return html.split('<br>').map((line) => (/\p{L}/u.test(line.replace(/<[^>]+>/g, '')) ? line : '&rlm;' + line)).join('<br>');
}

// Anki's card N: cN blanks show [...] (or [hint]) on the front and the highlighted text on the answer; other numbers show plain.
function clozeSide(text: string, n: number, answer: boolean): string {
  return pageHtml(
    text.replace(CLOZE, (_, m, body, hint) =>
      Number(m) !== n ? body : `<span class="cloze">${answer ? body : `[${hint ?? '...'}]`}</span>`,
    ),
  );
}

// Word diff: each word of `a` outside its LCS with `b` gets \uE000…\uE001 sentinels and each shared word \uE002…\uE003, swapped for tags after
// rendering. Cloze, hint and bold markers, HTML tags and punctuation are their own tokens and never wrapped, so every wrapped word sits wholly inside or outside a cloze.
const TOKEN = /\{\{c\d+::|\}\}|::|\*\*|<[^>]+>|\s+|[^\s*{}:<.,;()\-]+|[\s\S]/g;
const UNWRAPPED = /^(\s+|\{\{c\d+::|\}\}|::|\*\*|<[^>]+>)$/;
function markWords(a: string, b: string): string {
  const x = a.match(TOKEN) ?? [], y = b.match(TOKEN) ?? [];
  const L = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let out = '';
  for (let i = 0, j = 0; i < x.length; ) {
    if (j < y.length && x[i] === y[j]) (out += UNWRAPPED.test(x[i]) ? x[i++] : `\uE002${x[i++]}\uE003`), j++;
    else if (j < y.length && L[i][j + 1] >= L[i + 1][j]) j++;
    else out += UNWRAPPED.test(x[i]) ? x[i++] : `\uE000${x[i++]}\uE001`;
  }
  return out.replace(/\uE001([ \t]*)\uE000/g, '$1').replace(/\uE003([ \t]*)\uE002/g, '$1');
}

// `card`'s views with the words that differ from `other` wrapped in <tag class="changed"> and shared runs in <span class="shared">,
// which only a duplicate panel highlights.
function diffViews(card: Card, other: Card, tag: string) {
  const tags = (html: string) =>
    html.replace(/\uE000/g, `<${tag} class="changed">`).replace(/\uE001/g, `</${tag}>`).replace(/\uE002/g, '<span class="shared">').replace(/\uE003/g, '</span>');
  return views({ ...card, front: markWords(card.front, other.front), back: markWords(card.back, other.back) }).map((v) => ({
    label: v.label,
    front: tags(v.front),
    answer: tags(v.answer),
    back: tags(v.back),
  }));
}

function views(card: Card) {
  const front = pageHtml(card.front);
  const back = pageHtml(card.back);
  if (card.type === 'Basic') return [{ label: 'Card 1', front, answer: front, back }];
  if (card.type === 'Basic (reversed)') {
    return [
      { label: 'Front → back', front, answer: front, back },
      { label: 'Back → front', front: back, answer: back, back: front },
    ];
  }
  const numbers = [...new Set([...card.front.matchAll(CLOZE)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  return numbers.map((n) => ({
    label: `c${n}`,
    front: clozeSide(card.front, n, false),
    answer: clozeSide(card.front, n, true),
    back,
  }));
}

// The `//` lines directly above a card's `id:` line, inside its object literal.
function sourceComment(lines: string[], id: string): string {
  const at = lines.findIndex((l) => l.includes(`id: '${id}'`));
  const comments: string[] = [];
  for (let i = at - 1; i >= 0 && lines[i].trim().startsWith('//'); i--) {
    comments.unshift(lines[i].trim().replace(/^\/\/\s?/, ''));
  }
  return comments.join('\n');
}

const LAUNCH_OPTION_KEYS = ['subject', 'file', 'title', 'name', 'reviews', 'ids', 'by', 'port', 'findings', 'questions', 'why', 'suggest', 'uncarded', 'replies'] as const;

function parseFlags(tokens: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < tokens.length; i++) {
    const key = tokens[i].replace(/^--/, '');
    flags[key] = tokens[i + 1] && !tokens[i + 1].startsWith('--') ? tokens[++i] : 'true';
  }
  return flags;
}

function args(): Record<string, string> {
  const argv = process.argv.slice(2);
  if (argv[0] === '--resume') {
    const flags = parseFlags(argv);
    const resumePath = flags.resume && flags.resume !== 'true' ? resolve(flags.resume) : '';
    if (!resumePath || !existsSync(resumePath)) throw new Error(`Usage: bun engine/review.ts --resume <existing-review.json> [--ids <id,id,...>] [--port <n>] [--no-open]`);
    const savedLaunchOptions = JSON.parse(readFileSync(resumePath, 'utf-8')).launchOptions;
    if (!savedLaunchOptions?.subject || !savedLaunchOptions?.file || !savedLaunchOptions?.title) {
      throw new Error(`No saved launchOptions in ${resumePath}; launch with <subject> <slug> --title ... --name ...`);
    }
    return {
      ...savedLaunchOptions,
      reviews: dirname(resumePath),
      name: basename(resumePath, '.json'),
      ...flags,
    };
  }
  const [subject, slug, ...rest] = argv;
  const dir = join(import.meta.dir, '../subjects', subject ?? '');
  const opts: Record<string, string> = { subject, file: slug?.split(',').map((s) => join(dir, `flashcards_${s}.ts`)).join(','), reviews: join(dir, 'reviews'), ...parseFlags(rest) };
  if (!subject || !slug || slug.startsWith('--') || !opts.name || !opts.title) {
    throw new Error('Usage: bun engine/review.ts <subject> <slug[,slug...]> --title <title> --name <review-name> [--ids <id,id,...>] [--findings <f.json>] [--questions <q.json>] [--why <why.json>] [--by concept|deck|importance|difficulty|layer] [--port 4321] [--out <page.html>] [--suggest <s.json>] [--uncarded <u.json>] [--replies <r.json>] [--reviews <dir>] [--no-open]\n       bun engine/review.ts --resume <review.json> [--ids <id,id,...>] [--port <n>] [--no-open]');
  }
  return opts;
}

// Groups in `order` first (dropped when empty), then any other key in first-seen order; array order within a group.
function groupBy(cards: Card[], key: (c: Card) => string, order: string[] = []): [string, Card[]][] {
  const groups = new Map<string, Card[]>(order.map((k) => [k, []]));
  for (const c of cards) groups.set(key(c), [...(groups.get(key(c)) ?? []), c]);
  return [...groups].filter(([, list]) => list.length);
}

// Bun caches imports, so a deck the agent edited since the last load is dropped from the cache first.
const loadedMtimes = new Map<string, number>();
async function loadFile(file: string): Promise<Card[]> {
  const path = resolve(file);
  const mtime = statSync(path).mtimeMs;
  if (loadedMtimes.get(path) !== mtime) delete require.cache[path];
  const mod = await import(path);
  loadedMtimes.set(path, mtime);
  const deck = Object.values(mod).find(Array.isArray) as Card[] | undefined;
  if (!deck) throw new Error(`No Card[] export found in ${file}`);
  return deck;
}

type Verdict = { verdict: string | null; comment?: string; hash?: string; cardAtVerdict?: Pick<Card, 'type' | 'front' | 'back'>; updatedAt?: string };
type UncardedPoint = { id: string; point: string; code: string; location?: string; cardId?: string };

async function main() {
  const opts = args();
  // Topic files in registry order, so the page and --by deck follow the deck; a file the registry does not name keeps its place after them.
  const registry = existsSync(join(import.meta.dir, '../subjects', opts.subject, 'topics.ts')) ? (await loadTopics(opts.subject)).ALL_TOPICS.map((t) => t.file) : [];
  const rank = (f: string) => (registry.includes(basename(f)) ? registry.indexOf(basename(f)) : registry.length);
  opts.file = opts.file.split(',').map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map((x) => x.f).join(',');
  const firstSlug = basename(opts.file.split(',')[0]).replace(/^flashcards_|\.ts$/g, '');
  const subjectDir = join(import.meta.dir, '../subjects', opts.subject);
  const dir = opts.reviews;
  const saveTo = resolve(dir, `${opts.name}.json`);
  const readInput = (kind: string, empty: unknown) => {
    const path = opts[kind] ?? [join(opts.reviews, `${firstSlug}-${kind}.json`)].find((p) => existsSync(p));
    return path ? JSON.parse(readFileSync(path, 'utf-8')) : empty;
  };
  // Cards the page has shown under "Back from your requests" since it started, with the request; a card stays there after the user's new verdict.
  const requests = new Map<string, Verdict>();

  // Everything the page shows, rebuilt from the deck and input files on each load so the agent's edits and replies reach an open page.
  const build = async () => {
    const files = opts.file.split(',');
    const cardsByFile = await Promise.all(files.map(loadFile));
    const deck = cardsByFile.flat();
    const findings = readInput('findings', {});
    const questions = readInput('questions', []);
    for (const q of questions) if (q.default && !q.options?.includes(q.default)) throw new Error(`Question ${q.id}: default "${q.default}" is not one of its options`);
    const why: Record<string, string> | null = readInput('why', null);
    const suggest: Record<string, { verdict: string; code: string; reason: string }> = readInput('suggest', {});
    const uncarded: UncardedPoint[] = readInput('uncarded', []);
    const replies: Record<string, { text: string; at: string }> = readInput('replies', {});
    if (new Set(uncarded.map((p) => p.id)).size !== uncarded.length) throw new Error('Uncarded points: duplicate id');
    for (const p of uncarded) if (!SUGGESTION_CODES.includes(p.code as SuggestionCode)) throw new Error(`Uncarded point ${p.id}: code "${p.code}" is not one of ${SUGGESTION_CODES.join(', ')}`);
    const added = new Map(uncarded.filter((p) => p.cardId).map((p) => [p.cardId!, p]));
    const only = opts.ids ? new Set([...opts.ids.split(','), ...added.keys()]) : null;
    const cards = only ? deck.filter((c) => only.has(c.id)) : deck;
    const lines = opts.file.split(',').flatMap((f) => readFileSync(f, 'utf-8').split('\n'));
    const topics = opts.file.split(',').map((f) => {
      const slug = basename(f).replace(/^flashcards_|\.ts$/g, '');
      const issues = join(subjectDir, `${slug}_issues.md`);
      return {
        slug,
        scope: readFileSync(f, 'utf-8').match(/^\/\/ scope: (source-only|supplemented)\b/)?.[1] ?? 'source-only',
        askTeacher: existsSync(issues) ? readFileSync(issues, 'utf-8').split('\n').filter((l) => ASK_TEACHER.test(l)).map((l) => l.replace(/^-\s*/, '')) : [],
      };
    });
    const shownCards = new Set(cards);
    for (const e of validate(files.map((file, i) => ({ name: topics[i].slug, file, cards: cardsByFile[i].filter((c) => shownCards.has(c)) })))) console.warn(e);

    // Card ids a shown finding or a question names that are not on the page, looked up in the deck and the subject's topics so the page can show them inline.
    const shownIds = new Set(cards.map((c) => c.id));
    const deckIds = new Set(deck.map((c) => c.id));
    for (const [id, s] of Object.entries(suggest)) {
      // A card retired after its verdict (a Drop applied) keeps its suggestion; only a live card missing from the page is an error.
      if (!deckIds.has(id)) continue;
      if (!shownIds.has(id)) throw new Error(`Suggestion ${id}: not a card on this page`);
      if (!['keep', 'drop'].includes(s.verdict)) throw new Error(`Suggestion ${id}: verdict "${s.verdict}" is not keep or drop`);
      if (!SUGGESTION_CODES.includes(s.code as SuggestionCode)) throw new Error(`Suggestion ${id}: code "${s.code}" is not one of ${SUGGESTION_CODES.join(', ')}`);
    }
    const named = [
      ...cards.flatMap((c) => findings[c.id] ?? []).flatMap((f: { text: string; related?: string[] }) => [...(f.text.match(CARD_ID) ?? []), ...(f.related ?? [])]),
      ...questions.flatMap((q: { question: string; cards?: string[] }) => [...(q.question.match(CARD_ID) ?? []), ...(q.cards ?? [])]),
      ...cards.flatMap((c) => c.coveredBy ?? []),
    ];
    const offPage = [...new Set(named)].filter((id) => !shownIds.has(id));
    const known = new Map(
      offPage.length
        ? [
            ...deck.map((c) => [c.id, { card: c, topic: firstSlug }] as const),
            // Dedup spans every subject, so a finding can name another subject's card.
            ...(
              await Promise.all(
                readdirSync(join(import.meta.dir, '../subjects'))
                  .filter((s) => existsSync(join(import.meta.dir, '../subjects', s, 'topics.ts')))
                  .map(async (s) => (await loadTopics(s)).ALL_TOPICS.flatMap((t) => t.cards.map((c) => [c.id, { card: c, topic: s === opts.subject ? t.name : `${s}/${t.name}` }] as const))),
              )
            ).flat(),
          ]
        : [],
    );
    const extra = Object.fromEntries(offPage.filter((id) => known.has(id)).map((id) => [id, { views: views(known.get(id)!.card), topic: known.get(id)!.topic }]));
    const hashes = new Map(cards.map((c) => [c.id, cardHash(c)]));

    // A Fix or Comment whose card changed since, or that Claude answered in the replies file: the card comes back with the user's request.
    const verdicts: Record<string, Verdict> = (existsSync(saveTo) ? JSON.parse(readFileSync(saveTo, 'utf-8')) : {}).verdicts ?? {};
    for (const c of cards) {
      const v = verdicts[c.id];
      if (!v?.cardAtVerdict || !['fix', 'comment'].includes(v.verdict ?? '')) continue;
      if (v.hash !== hashes.get(c.id) || (replies[c.id]?.at ?? '') > (v.updatedAt ?? '')) requests.set(c.id, v);
    }
    const isReturned = (c: Card) => requests.has(c.id) || added.has(c.id);
    const toData = (card: Card) => {
      const asked = requests.get(card.id);
      const cardAtVerdict = asked && asked.hash !== hashes.get(card.id) ? { ...card, ...asked.cardAtVerdict } : null;
      return {
        id: card.id,
        type: card.type,
        layer: card.layer,
        tag: card.tag,
        hash: hashes.get(card.id),
        difficulty: card.difficulty ?? null,
        importance: card.importance ?? null,
        pointKind: card.pointKind ?? null,
        whyInLesson: card.whyInLesson ?? null,
        concept: card.concept ?? null,
        coveredBy: card.coveredBy ?? [],
        source: sourceComment(lines, card.id),
        views: cardAtVerdict ? diffViews(card, cardAtVerdict, 'mark') : views(card),
        before: cardAtVerdict ? diffViews(cardAtVerdict, card, 'del') : null,
        request: asked ? (asked.comment ?? '') : added.has(card.id) ? `Add: ${added.get(card.id)!.point}` : null,
        reply: replies[card.id] ?? null,
        why: why?.[card.id] ?? null,
        suggest: suggest[card.id] ?? null,
        findings: findings[card.id] ?? [],
      };
    };

    // One group per set of ids that duplicate-fact findings link, merged where they share a card on the page. A finding's droppedRow is a side
    // of its own, so a group never shows one card alone. A card back from the user's request is shown alone with its diff instead.
    const returned = cards.filter(isReturned);
    let dupGroups: { ids: string[]; droppedRows: string[]; texts: string[] }[] = [];
    for (const c of cards) {
      for (const f of findings[c.id] ?? []) {
        if (String(f.category).toLowerCase() !== 'duplicate-fact' || returned.includes(c)) continue;
        const ids = [...new Set([c.id, ...(f.text.match(CARD_ID) ?? []), ...(f.related ?? [])])];
        if (ids.some((id) => returned.some((r) => r.id === id))) continue;
        const overlapping = dupGroups.filter((g) => g.ids.some((id) => shownIds.has(id) && ids.includes(id)));
        dupGroups = dupGroups.filter((g) => !overlapping.includes(g)).concat({
          ids: [...new Set([...ids, ...overlapping.flatMap((g) => g.ids)])].sort(),
          droppedRows: [...new Set([...(f.droppedRow ? [f.droppedRow] : []), ...overlapping.flatMap((g) => g.droppedRows)])],
          texts: [...new Set([...overlapping.flatMap((g) => g.texts), f.text])],
        });
      }
    }
    dupGroups = dupGroups.filter((g) => g.ids.length + g.droppedRows.length > 1);
    const inDupGroup = new Set(dupGroups.flatMap((g) => g.ids));
    const byId = new Map(cards.map((c) => [c.id, c]));
    // Each side marked against the first other side: words it shares and words it does not.
    const dups = dupGroups.map((g) => {
      const sideCards = g.ids.map((id) => byId.get(id) ?? known.get(id)?.card);
      return {
        ids: g.ids.filter((id) => shownIds.has(id)),
        sides: g.ids.map((id, i) => {
          const card = sideCards[i], other = sideCards.find((o, j) => o && j !== i);
          return { id, topic: shownIds.has(id) ? null : (known.get(id)?.topic ?? null), views: card ? (other ? diffViews(card, other, 'mark') : views(card)) : [] };
        }),
        droppedRows: g.droppedRows,
        texts: g.texts,
      };
    });

    // Leading groups: cards back from a Fix, Comment or added point, then cards likely dropped or disputed (with the duplicate panels). --why names
    // exactly the other cards that lead, with --suggest ids; the rest go under "Minor or no changes", still needing a verdict. Without --why the rest are grouped --by.
    const isLikelyDrop = (c: Card) =>
      suggest[c.id]?.verdict === 'drop' ||
      questions.some((q: { cards?: string[] }) => q.cards?.[0] === c.id) ||
      (findings[c.id] ?? []).some((f: { open?: boolean; severity: string }) => f.open === true && ['CRITICAL', 'MAJOR'].includes(f.severity)) ||
      inDupGroup.has(c.id);
    const likelyDrop = cards.filter((c) => !returned.includes(c) && isLikelyDrop(c));
    const minor = why ? cards.filter((c) => !(c.id in why) && !returned.includes(c) && !likelyDrop.includes(c)) : [];
    const toReview = cards.filter((c) => !returned.includes(c) && !likelyDrop.includes(c) && !minor.includes(c));
    const difficulty = (c: Card) => c.difficulty ?? 'unrated';
    const by = opts.by ?? (cards.some((c) => c.concept) ? 'concept' : 'deck');
    if (!['concept', 'deck', 'importance', 'difficulty', 'layer'].includes(by)) throw new Error(`--by must be concept, deck, importance, difficulty or layer, not ${by}`);
    const EASE: Record<string, number> = { 'too-easy': 0, easy: 0, medium: 1, hard: 2 };
    const ease = (c: Card) => EASE[c.difficulty ?? ''] ?? 3;
    const topicOf = new Map(cardsByFile.flatMap((list, i) => list.map((c) => [c, topics[i].slug] as const)));
    const groups = [
      ...(returned.length ? [{ name: 'Back from your requests', cards: returned.map(toData) }] : []),
      ...(likelyDrop.length ? [{ name: 'Likely drop or disputed', dups, cards: likelyDrop.map(toData) }] : []),
      ...(by === 'importance'
        ? groupBy(toReview, (c) => c.importance ?? 'unrated', Object.keys(IMPORTANCE)).map(([key, list]) => ({
            name: IMPORTANCE[key],
            levels: groupBy(list, difficulty, LEVELS).map(([name, l]) => ({ name, cards: l.map(toData) })),
          }))
        : by === 'concept'
        ? groupBy(toReview, (c) => c.concept ?? 'No concept').map(([name, list]) => ({ name, cards: [...list].sort((a, b) => ease(a) - ease(b)).map(toData) }))
        : groupBy(toReview, by === 'deck' ? (c) => topicOf.get(c)! : by === 'difficulty' ? difficulty : (c) => c.layer, by === 'difficulty' ? LEVELS : []).map(([name, list]) => ({
            name,
            cards: list.map(toData),
          }))),
    ];

    const data = { title: opts.title, groups, minor: minor.map(toData), questions, extra, topics, uncarded };
    const json = JSON.stringify(data);
    const version = createHash('sha1').update(json).digest('hex').slice(0, 12);
    return {
      cards, hashes, byId, questions, topics, suggest, data, by, dups,
      version,
      page: PAGE.replace('__TITLE__', () => opts.title.replace(/&/g, '&amp;').replace(/</g, '&lt;'))
        .replace('__VERSION__', version)
        .replace('__DATA__', () => json.replace(/</g, '\\u003c')),
      ids: {
        verdicts: new Set(hashes.keys()),
        answers: new Set(questions.map((q: { id: unknown }) => String(q.id))),
        scope: new Set(topics.map((t) => t.slug)),
        uncarded: new Set(uncarded.map((p) => p.id)),
      } as Record<string, Set<string>>,
    };
  };
  const deckPaths = opts.file.split(',').map((f) => resolve(f));
  const hasDeckChangedOnDisk = () => deckPaths.some((path) => statSync(path).mtimeMs !== loadedMtimes.get(path));
  let built = await build();
  // The agent may be mid-edit: a deck or input file that fails to load keeps the last good page.
  const rebuild = async () => {
    try {
      built = await build();
    } catch (e) {
      console.error(`Reload failed, keeping the last good page: ${(e as Error).message}`);
    }
  };
  if (opts.out) writeFileSync(opts.out, built.page, 'utf-8');

  // A question with no saved answer starts on its default choice, a topic on its file's scope. A card's suggested verdict is never applied for the user.
  const load = () => {
    const state = { verdicts: {}, answers: {}, general: {}, scope: {}, uncarded: {}, ...(existsSync(saveTo) ? JSON.parse(readFileSync(saveTo, 'utf-8')) : {}) };
    for (const q of built.questions) if (q.default && !state.answers[q.id]) state.answers[q.id] = { choice: q.default, comment: '' };
    for (const t of built.topics) state.scope[t.slug] ??= { scope: t.scope };
    return state;
  };
  const save = (state: object) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${saveTo}.tmp`, JSON.stringify(state, null, 2) + '\n', 'utf-8');
    renameSync(`${saveTo}.tmp`, saveTo);
  };
  const launchOptions = Object.fromEntries(LAUNCH_OPTION_KEYS.flatMap((key) => (opts[key] ? [[key, opts[key]]] : [])));
  const existingState = existsSync(saveTo) ? JSON.parse(readFileSync(saveTo, 'utf-8')) : { verdicts: {}, answers: {}, general: {}, scope: {}, uncarded: {} };
  if (JSON.stringify(existingState.launchOptions) !== JSON.stringify(launchOptions)) {
    save({ ...existingState, launchOptions });
  }

  const server = createServer(async (req, res) => {
    const send = (status: number, body: string, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` }).end(body);
    };
    if (req.method === 'GET' && req.url === '/') {
      await rebuild();
      return send(200, built.page, 'text/html');
    }
    if (req.method === 'GET' && req.url === '/data') {
      await rebuild();
      return send(200, JSON.stringify({ version: built.version, data: built.data }));
    }
    const unreadable = () => send(500, JSON.stringify(`${saveTo} is not valid JSON`));
    if (req.method === 'GET' && req.url === '/state') {
      try {
        return send(200, JSON.stringify(load()));
      } catch {
        return unreadable();
      }
    }
    // The Claude session that started the server watches its log for this line; a later one finds the file with engine/pending-reviews.ts.
    // A send with cards still undecided is a checkpoint: the session applies what is decided while the user goes on.
    if (req.method === 'POST' && req.url === '/submit') {
      let body = '';
      for await (const chunk of req) body += chunk;
      let state;
      try {
        state = load();
      } catch {
        return unreadable();
      }
      state.submittedAt = new Date().toISOString();
      state.undecidedCountAtSubmit = Number(JSON.parse(body || '{}').undecidedCount ?? 0);
      state.appliedAt ??= null;
      save(state);
      console.log(`SUBMITTED ${state.submittedAt} ${saveTo} ${state.undecidedCountAtSubmit ? `checkpoint, ${state.undecidedCountAtSubmit} undecided` : 'final'}`);
      return send(200, JSON.stringify(state.submittedAt));
    }
    // Lets the session mark appliedAt through the server so it never races with verdicts clicked during a checkpoint.
    if (req.method === 'POST' && req.url === '/applied') {
      let body = '';
      for await (const chunk of req) body += chunk;
      let state;
      try {
        state = load();
      } catch {
        return unreadable();
      }
      let appliedAt;
      try {
        appliedAt = JSON.parse(body || '{}').appliedAt ?? state.submittedAt;
      } catch {
        return send(400, '"Body is not JSON"');
      }
      if (typeof appliedAt !== 'string') return send(400, '"Body needs appliedAt string"');
      state.appliedAt = appliedAt;
      save(state);
      return send(200, JSON.stringify(state.appliedAt));
    }
    if (req.url === '/favicon.ico') return res.writeHead(204).end();
    const [, coll, rawId, shownHash] = req.url?.match(/^\/(verdicts|answers|general|scope|uncarded)\/([^/?]+)(?:\?shown=(\w*))?$/) ?? [];
    const remove = req.method === 'DELETE' && coll === 'general';
    if (!coll || !(req.method === 'PUT' || remove)) return send(404, '"Not found"');
    const id = decodeURIComponent(rawId);
    if (!(coll === 'general' ? /^g-\d+$/.test(id) : built.ids[coll].has(id))) return send(400, JSON.stringify(`Unknown id: ${id}`));
    let body = '';
    for await (const chunk of req) body += chunk;
    let state;
    try {
      state = load();
    } catch {
      return unreadable();
    }
    // The page drew the card before the server's last rebuild: a verdict on text the user never saw is refused, and the page redraws the card.
    if (coll === 'verdicts' && hasDeckChangedOnDisk()) await rebuild();
    if (coll === 'verdicts' && shownHash !== built.hashes.get(id)) return send(409, JSON.stringify(state.verdicts[id] ?? null));
    try {
      if (remove) delete state[coll][id];
      else state[coll][id] = JSON.parse(body);
    } catch {
      return send(400, '"Body is not JSON"');
    }
    const verdict = coll === 'verdicts' && state[coll][id]?.verdict;
    if (verdict && !['keep', 'fix', 'drop', 'comment'].includes(verdict)) return send(400, JSON.stringify(`Unknown verdict: ${verdict}`));
    // No dropReason stays valid: a duplicate panel's drops and older pages send none.
    const dropReason = verdict === 'drop' ? state.verdicts[id].dropReason : undefined;
    if (dropReason !== undefined && !DROP_REASONS.includes(dropReason)) return send(400, JSON.stringify(`Unknown dropReason: ${dropReason}`));
    // The text the verdict was given on: sync's review gate compares its hash, and a Fix or Comment that comes back shows its diff against it.
    // Beside it, the page's suggestion at that moment, which engine/suggestion-agreement.ts compares with the verdict.
    // Always the server's own stamp: an undo that resent an earlier stamp could save a Fix without cardAtVerdict, which the gate approves.
    if (coll === 'verdicts' && state.verdicts[id]) {
      const card = built.byId.get(id)!, suggested = built.suggest[id];
      Object.assign(state.verdicts[id], {
        hash: built.hashes.get(id),
        cardAtVerdict: { type: card.type, front: card.front, back: card.back },
        suggested: suggested ? { verdict: suggested.verdict, code: suggested.code } : undefined,
      });
    }
    if (coll === 'scope' && !SCOPES.includes(state.scope[id]?.scope)) return send(400, JSON.stringify(`Unknown scope: ${state.scope[id]?.scope}`));
    if (coll === 'uncarded' && typeof state.uncarded[id]?.shouldAdd !== 'boolean') return send(400, '"Body needs shouldAdd: true or false"');
    save(state);
    send(200, JSON.stringify(state[coll][id] ?? null));
  });
  const port = Number(opts.port ?? 4321);
  const url = `http://localhost:${port}/`;
  server.listen(port, 'localhost', () => {
    const { cards, data, by, dups } = built;
    console.log(`${cards.length} cards in ${data.groups.length} groups (by ${by}), ${data.questions.length} questions, ${data.minor.length} minor, ${dups.length} duplicate groups, ${data.uncarded.length} uncarded points`);
    console.log(data.groups.map((g) => `${g.name}: ${'levels' in g ? g.levels.flatMap((l) => l.cards).length : g.cards.length}`).join(', '));
    if (data.minor.length) console.log(`Minor or no changes: ${data.minor.map((c) => c.id).join(', ')}`);
    console.log(`Review page: ${url}\nSaving to:   ${saveTo}\nCtrl-C to stop.`);
    if (!opts['no-open']) execFile('open', [url]);
  });
}

// The client script avoids backticks and `${` so it can sit inside this raw template string.
const PAGE = String.raw`<meta charset="utf-8">
<title>__TITLE__</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&family=Noto+Serif:wght@400;600;700&display=swap">
<style>
/* Sticky progress bar, questions, then cards grouped by category; each card is a bordered sheet whose cloze panels tile side by side. */
:root {
  --bg: #f3f4f1; --sheet: #ffffff; --fg: #1d2421; --muted: #5d6a64; --line: #d6dbd6;
  --accent: #23577a; --accent-soft: #e2edf4; --cloze: #1f5fbf;
  --keep: #2c7a4b; --fix: #a96a00; --drop: #b8322a; --comment: #6a4c9c; --minor: #5d6a64;
  --keep-soft: #e3f1e8; --fix-soft: #f8edd6; --drop-soft: #f8e1df; --comment-soft: #ece6f5;
  --content: "Noto Serif", Georgia, serif;
  --ui: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
  --mono: "IBM Plex Mono", ui-monospace, Menlo, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #141917; --sheet: #1c2320; --fg: #e3e8e4; --muted: #95a39c; --line: #2f3a35;
  --accent: #7fb3d6; --accent-soft: #1f3341; --cloze: #7fb0ff;
  --keep: #6cc28e; --fix: #e2a83c; --drop: #ef7f76; --comment: #b69ae6; --minor: #95a39c;
  --keep-soft: #1d3326; --fix-soft: #3a2e14; --drop-soft: #3d1f1d; --comment-soft: #2c2340; color-scheme: dark;
} }
:root[data-theme="dark"] {
  --bg: #141917; --sheet: #1c2320; --fg: #e3e8e4; --muted: #95a39c; --line: #2f3a35;
  --accent: #7fb3d6; --accent-soft: #1f3341; --cloze: #7fb0ff;
  --keep: #6cc28e; --fix: #e2a83c; --drop: #ef7f76; --comment: #b69ae6; --minor: #95a39c;
  --keep-soft: #1d3326; --fix-soft: #3a2e14; --drop-soft: #3d1f1d; --comment-soft: #2c2340; color-scheme: dark;
}
body { background: var(--bg); color: var(--fg); font: 15px/1.5 var(--ui); padding-inline: 16px; }
main { max-width: 1160px; margin: 0 auto; display: grid; gap: 28px; padding-block: 8px 64px; }
h1 { font-size: 1.35rem; margin: 0; text-wrap: balance; }
h2 { font-size: 1.15rem; margin: 0; display: flex; gap: 10px; align-items: baseline; text-wrap: balance; }
h2 .count, h3 .count { font: 500 0.8rem var(--mono); color: var(--muted); }
h3 { font-size: 0.95rem; margin: 0; display: flex; gap: 10px; align-items: baseline; color: var(--muted); }
.level { display: grid; gap: 14px; }
.bar { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 5; background: var(--bg); border-bottom: 1px solid var(--line);
  margin-inline: -16px; padding: 12px 16px; display: grid; gap: 8px; }
.bar-inner { max-width: 1160px; margin: 0 auto; width: 100%; display: grid; gap: 8px; }
.progress { font-variant-numeric: tabular-nums; color: var(--muted); display: flex; flex-wrap: wrap; gap: 4px 14px; }
.progress b { color: var(--fg); }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: 5px; vertical-align: 1px; }
.dot.keep { background: var(--keep); } .dot.fix { background: var(--fix); } .dot.drop { background: var(--drop); } .dot.comment { background: var(--comment); }
.filters { display: flex; flex-wrap: wrap; gap: 6px; }
[hidden] { display: none !important; }
.status { font-size: 0.85rem; color: var(--muted); }
.status.error { color: var(--drop); }
button { font: inherit; color: inherit; cursor: pointer; border: 1px solid var(--line); background: var(--sheet); border-radius: 6px; padding: 5px 12px; }
button:hover:not(:disabled) { border-color: var(--accent); }
button:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
button:disabled, textarea:disabled { opacity: 0.55; cursor: not-allowed; }
button[aria-pressed="true"] { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 600; }
section.group { display: grid; gap: 14px; }
.card, .question { background: var(--sheet); border: 1px solid var(--line); border-radius: 8px; padding: 16px; display: grid; gap: 14px; min-width: 0; }
.card.v-keep { border-inline-start: 4px solid var(--keep); }
.card.v-fix { border-inline-start: 4px solid var(--fix); }
.card.v-drop { border-inline-start: 4px solid var(--drop); }
.card.v-comment { border-inline-start: 4px solid var(--comment); }
/* min(100%, …) lets a panel shrink below 320px so a phone gets one column with no horizontal scroll. */
.views { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); }
.view { background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; display: grid; gap: 8px; min-width: 0; }
.vlabel { font: 500 0.75rem var(--mono); color: var(--muted); letter-spacing: 0.04em; text-transform: uppercase; }
.card-text { font-family: var(--content); font-size: 1.1rem; line-height: 1.7; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.card-text b { font-weight: 700; color: var(--accent); }
.view .back { border-top: 1px solid var(--line); padding-top: 8px; }
.cloze { color: var(--cloze); font-weight: 700; }
.view button { justify-self: start; font-size: 0.85rem; }
.meta { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 0.85rem; color: var(--muted); }
.meta .id { font-family: var(--mono); color: var(--fg); }
.point-line { font-size: 0.95rem; color: var(--muted); }
.point-line span[dir] { font-family: var(--content); font-size: 1.05rem; }
.point-line .kind, .uncarded .kind { font: 500 0.8rem var(--mono); color: var(--fg); }
.uncarded { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.uncarded li { display: flex; gap: 10px; align-items: baseline; background: var(--sheet); border: 1px solid var(--line); border-radius: 6px; padding: 6px 12px; }
.uncarded .point { flex: 1; font-family: var(--content); font-size: 1.1rem; line-height: 1.8; unicode-bidi: plaintext; }
.uncarded .where { font: 0.78rem var(--mono); color: var(--muted); }
.source { font-family: var(--content); font-size: 1.05rem; line-height: 1.9; color: var(--muted); white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.source a { color: var(--accent); }
.findings { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.findings li { border-inline-start: 3px solid var(--minor); padding: 4px 10px; font-size: 0.92rem; }
.findings .sev { font: 600 0.72rem var(--mono); letter-spacing: 0.05em; margin-inline-end: 8px; }
.findings .cat { font: 0.78rem var(--mono); color: var(--muted); margin-inline-end: 8px; }
.findings li.sev-critical { border-color: var(--drop); background: var(--drop-soft); } .sev-critical .sev { color: var(--drop); }
.findings li.sev-major { border-color: var(--fix); background: var(--fix-soft); } .sev-major .sev { color: var(--fix); }
.findings li.sev-minor .sev { color: var(--minor); }
.verdict { display: flex; flex-wrap: wrap; gap: 6px; }
.verdict button[data-v="keep"][aria-pressed="true"] { background: var(--keep-soft); border-color: var(--keep); color: var(--keep); }
.verdict button[data-v="fix"][aria-pressed="true"] { background: var(--fix-soft); border-color: var(--fix); color: var(--fix); }
.verdict button[data-v="drop"][aria-pressed="true"] { background: var(--drop-soft); border-color: var(--drop); color: var(--drop); }
.verdict button[data-v="comment"][aria-pressed="true"] { background: var(--comment-soft); border-color: var(--comment); color: var(--comment); }
textarea { width: 100%; box-sizing: border-box; min-height: 3.2em; resize: vertical; font: 1rem/1.6 var(--content), var(--ui); color: var(--fg);
  background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; }
.question .q { font-size: 1.05rem; unicode-bidi: plaintext; }
.question blockquote { margin: 0; border-inline-start: 3px solid var(--line); padding: 4px 12px; font-family: var(--content); font-size: 1.1rem; line-height: 1.9;
  white-space: pre-wrap; overflow-wrap: anywhere; }
.empty { color: var(--muted); text-align: center; }
.filters .label, .verdict .label { align-self: center; color: var(--muted); font-size: 0.85rem; }
.notes { display: grid; gap: 10px; }
.note { display: flex; gap: 8px; align-items: start; }
#add-note { justify-self: start; }
.send { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
#submit { background: var(--accent); border-color: var(--accent); color: var(--sheet); font-weight: 600; }
details.before { color: var(--muted); border: 1px dashed var(--line); border-radius: 6px; padding: 8px 12px; }
details.before summary { cursor: pointer; font: 500 0.75rem var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
details.before .views { margin-top: 10px; opacity: 0.75; }
a.ref, .ref-off { font-family: var(--mono); font-size: 0.85em; }
a.ref { color: var(--accent); }
details.peek { margin-top: 6px; }
details.peek summary { cursor: pointer; font: 500 0.8rem var(--mono); color: var(--muted); }
details.peek .views { margin-top: 6px; }
@keyframes flash { from { box-shadow: 0 0 0 4px var(--accent); } to { box-shadow: 0 0 0 4px transparent; } }
.card.flash { animation: flash 1.8s ease-out; }
mark.changed { background: var(--fix-soft); color: inherit; box-shadow: inset 0 -2px 0 var(--fix); border-radius: 3px; }
del.changed { background: var(--drop-soft); color: inherit; text-decoration-color: var(--drop); border-radius: 3px; }
.why-review { font-size: 0.95rem; background: var(--accent-soft); border-radius: 6px; padding: 6px 10px; unicode-bidi: plaintext; }
.suggest-reason { font-size: 0.95rem; font-weight: 500; unicode-bidi: plaintext; }
.request, .reply { font-size: 0.95rem; background: var(--comment-soft); border-radius: 6px; padding: 6px 10px; unicode-bidi: plaintext; white-space: pre-wrap; }
.reply { background: var(--accent-soft); }
/* A duplicate group: one column per side, the words a side shares with the other highlighted. */
.dup-side { display: grid; gap: 8px; align-content: start; min-width: 0; }
.dup .shared { background: var(--keep-soft); border-radius: 3px; }
.dup-why { font-size: 0.92rem; color: var(--muted); unicode-bidi: plaintext; }
#sent { color: var(--keep); font-weight: 600; }
/* The card the keyboard acts on; its verdict row stays on screen while a long answer is open. */
.card.current { outline: 2px solid var(--accent); outline-offset: 3px; }
.card.current > .verdict { position: sticky; bottom: 0; z-index: 2; background: var(--sheet); padding-block: 8px; }
@media (hover: hover) { .card.current > .verdict { padding-inline-end: 24rem; } }
.keys { position: fixed; right: 12px; bottom: 12px; z-index: 6; max-width: 23rem; font-size: 0.75rem; line-height: 1.8; color: var(--muted);
  background: var(--sheet); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; opacity: 0.92; }
.keys kbd { font: 500 0.72rem var(--mono); color: var(--fg); border: 1px solid var(--line); border-radius: 3px; padding: 0 4px; }
#hint { display: block; color: var(--fix); }
#hint:empty { display: none; }
@media (hover: none) { .keys { display: none; } }
.q-block, .card-questions { display: grid; gap: 10px; }
.question .cat { font: 0.78rem var(--mono); color: var(--muted); }
.card-questions h4 { margin: 0; font: 500 0.75rem var(--mono); letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); }
</style>
<script type="application/json" id="review-data">__DATA__</script>
<header class="bar"><div class="bar-inner">
  <h1 id="page-title"></h1>
  <div class="progress" id="progress"></div>
  <div class="filters" id="filters"></div>
  <div class="send"><button type="button" id="submit">Send to Claude</button><span class="status" id="sent" hidden></span><span class="status" id="status">Loading&hellip;</span><span class="status" id="todo"></span><span class="status" id="submit-status"></span></div>
</div></header>
<main>
  <section class="group" id="scopes"><h2>Source scope</h2><div class="notes" id="scope-rows"></div></section>
  <section class="group" id="ask-teacher" hidden><h2>Ask the teacher</h2><ul class="findings" id="ask-list"></ul></section>
  <section class="group" id="general"><h2>General notes</h2><div class="notes" id="notes"></div>
    <button type="button" id="add-note">Add note</button></section>
  <section class="group" id="questions" hidden><h2>Questions</h2><div class="q-block" id="question-list"></div></section>
  <section class="group" id="uncarded" hidden><h2>Not carded: add?</h2><ul class="uncarded" id="uncarded-list"></ul></section>
  <div id="groups" style="display: grid; gap: 28px;"></div>
  <p class="empty" id="empty" hidden>No cards match this filter.</p>
</main>
<aside class="keys" aria-label="Keyboard shortcuts"><span id="hint"></span>
  <kbd>s</kbd> show/hide answer &middot; <kbd>Space</kbd> accept suggestion &middot; <kbd>1</kbd> keep &middot; <kbd>2</kbd> fix &middot; <kbd>3</kbd> drop, not worth &middot; <kbd>4</kbd> drop, know it &middot; <kbd>c</kbd> comment &middot; <kbd>u</kbd> undo<br>
  Duplicate group: <kbd>1</kbd> to <kbd>5</kbd> its buttons in order<br>
  <kbd>j</kbd> <kbd>k</kbd> next, previous &middot; <kbd>g</kbd> <kbd>G</kbd> first, last &middot; <kbd>Enter</kbd> first undecided, or send when all are decided &middot; <kbd>Esc</kbd> leave comment &middot; <kbd>&#8984;/Ctrl</kbd>+<kbd>Enter</kbd> comment done, next</aside>
<script>
var DATA = JSON.parse(document.getElementById('review-data').textContent);
var state = { verdicts: {}, answers: {}, general: {}, scope: {}, uncarded: {} };
var filter = 'all', saving = 0, loaded = false, enabled = false, sending = false, current = null, unsaved = {};
var cardEls = {}, questionEls = {}, noteEls = {}, scopeEls = {}, uncardedEls = {}, groupEls = [], queues = {}, timers = {};
// units: what the keyboard moves over, one per single card and one per duplicate panel ({ root, ids }, panels also { choices, buttons, suggested }).
var units = [], unitOf = {}, undoSteps = [], scrolledTo = null;
var FILTERS = [
  ['all', 'All', 'Every card'],
  ['findings', 'With findings', 'Only cards the audit flagged'],
  ['unreviewed', 'Unreviewed', "Cards you haven't marked yet"],
  ['flagged', 'Fix or drop', 'Cards you marked Fix or Drop'],
];

function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function linkify(text) {
  var span = el('span');
  text.split(/(https?:\/\/\S+)/).forEach(function (part, i) {
    if (i % 2 === 0) { span.appendChild(document.createTextNode(part)); return; }
    var a = el('a', null, decodeURI(part)); a.href = part; a.target = '_blank'; a.rel = 'noopener';
    span.appendChild(a);
  });
  return span;
}

// Card ids in finding text: a card on the page becomes a link that scrolls to it, one off the page opens inline, else plain text.
var CARD_ID = /(\b[a-z][a-z0-9_]*-\d{4}\b)/;
var onPage = {}, inPanel = {};
// A question lives inside the first card it names that is on the page, so that card is not shown twice.
function homeOf(q) { return (q.cards || []).filter(function (id) { return onPage[id]; })[0]; }
// Below the sticky bar, so the card's first line (its suggestion) is in view.
function scrollToCard(root) {
  root.style.scrollMarginTop = document.querySelector('.bar').offsetHeight + 12 + 'px';
  root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  scrolledTo = root;
}
// The page's own smooth scroll is still moving when the next key arrives; only the user's scroll makes a key scroll back first.
addEventListener('wheel', function () { scrolledTo = null; }, { passive: true });
addEventListener('touchmove', function () { scrolledTo = null; }, { passive: true });
function goTo(id) {
  var root = unitOf[id].root;
  setCurrent(unitOf[id]);
  if (root.hidden) filters.querySelector('button').click();
  scrollToCard(root);
  root.classList.remove('flash'); void root.offsetWidth; root.classList.add('flash');
}
function cardRef(id) {
  if (onPage[id]) {
    var a = el('a', 'ref', id); a.href = '#card-' + id;
    a.onclick = function (ev) { ev.preventDefault(); goTo(id); };
    return a;
  }
  return el('span', DATA.extra[id] ? 'ref-off' : null, id);
}
function peek(id) {
  var d = el('details', 'peek'), vs = el('div', 'views');
  (onPage[id] ? onPage[id].views : DATA.extra[id].views).forEach(function (v) { vs.appendChild(renderView(v)); });
  d.append(el('summary', null, id + (onPage[id] ? '' : ' (' + DATA.extra[id].topic + ', not on this page)')), vs);
  return d;
}
function withRefs(text) {
  var span = el('span');
  text.split(CARD_ID).forEach(function (part, i) { span.append(i % 2 ? cardRef(part) : part); });
  return span;
}
function findingIds(f) { return (f.text.match(new RegExp(CARD_ID.source, 'g')) || []).concat(f.related || []); }
// Open: a serious finding that needs the user. The rest collapses.
function findingShown(f) { return f.open === true && (f.severity === 'CRITICAL' || f.severity === 'MAJOR'); }
function findingList(list) {
  var ul = el('ul', 'findings');
  list.forEach(function (f) {
    var li = el('li', 'sev-' + String(f.severity).toLowerCase()), text = withRefs(f.short || f.text); text.dir = 'auto';
    if (f.short) li.title = f.text;
    li.append(el('span', 'sev', f.severity), el('span', 'cat', f.category || ''), text);
    var related = (f.related || []).filter(function (id) { return f.text.indexOf(id) < 0; });
    if (related.length) {
      var rel = el('div', 'cat', 'Related: ');
      related.forEach(function (id, i) { rel.append(i ? ', ' : '', cardRef(id)); });
      li.appendChild(rel);
    }
    findingIds(f).filter(function (id, i, all) { return DATA.extra[id] && all.indexOf(id) === i; }).forEach(function (id) { li.appendChild(peek(id)); });
    ul.appendChild(li);
  });
  return ul;
}
function appendFindings(box, list) {
  var shown = list.filter(findingShown), other = list.filter(function (f) { return !findingShown(f); });
  if (shown.length) box.appendChild(findingList(shown));
  if (!other.length) return;
  var det = el('details');
  det.append(el('summary', null, other.length + (other.length === 1 ? ' other finding' : ' other findings')), findingList(other));
  box.appendChild(det);
}

function showStatus() {
  var n = document.getElementById('status'), errors = Object.keys(unsaved).map(function (k) { return unsaved[k]; });
  n.textContent = errors.length ? 'Not saved, retrying: ' + errors[0] : saving ? 'Saving…' : loaded ? 'Saved' : 'Earlier verdicts not loaded: server stopped';
  n.className = 'status' + (errors.length || !loaded ? ' error' : '');
}

function renderView(v) {
  var box = el('div', 'view');
  var face = el('div', 'card-text'); face.dir = 'auto'; face.innerHTML = v.front;
  var back = el('div', 'card-text back'); back.dir = 'auto'; back.innerHTML = v.back; back.hidden = true;
  var isAnswerShown = false;
  var btn = el('button', null, 'Show answer'); btn.type = 'button';
  btn.onclick = function () {
    isAnswerShown = !isAnswerShown;
    box.dataset.shown = String(isAnswerShown);
    face.innerHTML = isAnswerShown ? v.answer : v.front;
    back.hidden = !isAnswerShown || !v.back;
    btn.textContent = isAnswerShown ? 'Hide answer' : 'Show answer';
  };
  box.append(el('div', 'vlabel', v.label), face, btn, back);
  return box;
}

function commentBox(id, onPause) {
  var ta = el('textarea'); ta.id = id; ta.dir = 'auto'; ta.placeholder = 'Comment';
  ta.oninput = function () { clearTimeout(timers[id]); timers[id] = setTimeout(onPause, 800); };
  ta.onblur = function () { if (timers[id]) onPause(); };
  return ta;
}

function suggestLine(text) { var d = el('div', 'suggest-reason', text); d.dir = 'auto'; return d; }
function addUnit(root, ids) {
  var unit = { root: root, ids: ids };
  units.push(unit);
  ids.forEach(function (id) { unitOf[id] = unit; });
  root.addEventListener('click', function () { setCurrent(unit); });
  return unit;
}
function appendCardQuestions(box, id) {
  var mine = DATA.questions.filter(function (q) { return homeOf(q) === id; });
  if (!mine.length) return;
  var qbox = el('div', 'card-questions');
  qbox.appendChild(el('h4', null, 'Questions on ' + id));
  mine.forEach(function (q) { qbox.appendChild(renderQuestion(q, id)); });
  box.appendChild(qbox);
}

function renderCard(c) {
  var art = el('article', 'card'); art.id = 'card-' + c.id; art.dataset.ui = art.id;
  if (c.suggest) art.appendChild(suggestLine('Suggest ' + c.suggest.verdict + ' · ' + c.suggest.code + ': ' + c.suggest.reason));
  if (c.pointKind || c.whyInLesson) {
    // The kind leads; the reason is its own isolate, so a right-to-left reason with Latin inside keeps its order.
    var point = el('div', 'point-line'), reason = el('span', null, c.whyInLesson || ''); reason.dir = 'auto';
    point.append(el('span', 'kind', c.pointKind || '?'), c.whyInLesson ? ' · ' : '', reason);
    art.appendChild(point);
  }
  if (c.coveredBy && c.coveredBy.length) {
    var cov = el('div', 'cat', 'Covered by: ');
    c.coveredBy.forEach(function (id, i) { cov.append(i ? ', ' : '', cardRef(id)); });
    c.coveredBy.filter(function (id) { return !onPage[id] && DATA.extra[id]; }).forEach(function (id) { cov.appendChild(peek(id)); });
    art.appendChild(cov);
  }
  if (c.why) { var why = el('div', 'why-review'); why.dir = 'auto'; why.append(el('b', null, 'Why review: '), c.why); art.appendChild(why); }
  var vs = el('div', 'views');
  c.views.forEach(function (v) { vs.appendChild(renderView(v)); });
  var meta = el('div', 'meta'), idEl = el('span', 'id', c.id);
  idEl.title = [c.type, c.layer, c.tag, c.importance, c.difficulty].filter(Boolean).join(' · ');
  meta.appendChild(idEl);
  art.appendChild(meta);
  if (c.request != null) {
    var req = el('div', 'request'); req.dir = 'auto';
    req.append(el('b', null, 'Your request: '), c.request || '(no comment)');
    art.appendChild(req);
  }
  if (c.reply) { var reply = el('div', 'reply'); reply.dir = 'auto'; reply.append(el('b', null, 'Claude: '), c.reply.text); art.appendChild(reply); }
  if (c.before) {
    var det = el('details', 'before'), old = el('div', 'views');
    c.before.forEach(function (v) { old.appendChild(renderView(v)); });
    det.append(el('summary', null, 'Before: struck words were removed or replaced'), old);
    art.append(det, el('div', 'vlabel', 'After: highlighted words are new or changed'));
  }
  art.appendChild(vs);
  if (c.source) { var src = el('div', 'source'); src.dir = 'auto'; src.appendChild(linkify(c.source)); art.appendChild(src); }
  appendFindings(art, c.findings);
  var row = el('div', 'verdict'), buttons = {};
  var ta = commentBox('comment-' + c.id, function () { saveComment('verdicts', c.id, ta); });
  // Two Drop buttons, one per dropReason; a suggested drop comes from the rules, so "not worth" carries the "(suggested)".
  VERDICT_BUTTONS.forEach(function (p) {
    var key = buttonKey(p[0], p[2]);
    var isSuggested = c.suggest && c.suggest.verdict === p[0] && (!p[2] || p[2] === 'not-worth');
    var b = el('button', null, isSuggested ? p[1] + ' (suggested)' : p[1]); b.type = 'button'; b.dataset.v = p[0];
    b.onclick = function () {
      var pressed = pressedKey(c.id) === key;
      saveUndoStep([c.id]);
      commit('verdicts', c.id, verdictBody(pressed ? null : p[0], ta.value, p[2]));
    };
    buttons[key] = b; row.appendChild(b);
  });
  appendCardQuestions(art, c.id);
  art.append(row, ta);
  cardEls[c.id] = { root: art, buttons: buttons, comment: ta, card: c };
  addUnit(art, [c.id]);
  return art;
}

var VERDICT_BUTTONS = [['keep', 'Keep'], ['fix', 'Fix'], ['drop', 'Drop · not worth', 'not-worth'], ['drop', 'Drop · know it', 'known'], ['comment', 'Comment']];
function buttonKey(verdict, dropReason) { return dropReason ? verdict + ':' + dropReason : verdict; }
// The card button the saved verdict presses; a drop with no dropReason (an older review) presses neither Drop button.
function pressedKey(id) { var v = verdictOf(id); return v === 'drop' ? buttonKey(v, state.verdicts[id].dropReason || '?') : v; }
function verdictBody(verdict, comment, dropReason) {
  var body = { verdict: verdict, comment: comment };
  if (verdict === 'drop' && dropReason) body.dropReason = dropReason;
  return body;
}

function verdictsFor(ids, verdictOf) {
  var out = {};
  ids.forEach(function (id) { out[id] = verdictOf(id); });
  return out;
}
// Each choice sets every on-page card's own verdict, which sync's review gate reads.
function dupChoices(g) {
  var ids = g.ids, keep = function () { return { verdict: 'keep', comment: '' }; };
  if (ids.length === 1) {
    var other = g.sides.filter(function (s) { return s.id !== ids[0]; })[0];
    var drop = { verdict: 'drop', comment: other ? 'duplicate of ' + other.id : 'repeats a dropped.md point' };
    return [
      { label: 'Keep', verdicts: verdictsFor(ids, keep) },
      { label: 'Drop', verdicts: verdictsFor(ids, function () { return drop; }) },
      { label: 'Fix', verdicts: verdictsFor(ids, function () { return { verdict: 'fix', comment: '' }; }) },
    ];
  }
  var isPair = ids.length === 2 && g.sides.length === 2 && !g.droppedRows.length;
  var choices = ids.map(function (kept, i) {
    return {
      label: isPair ? (i ? 'Keep right' : 'Keep left') : 'Keep ' + kept,
      verdicts: verdictsFor(ids, function (id) { return id === kept ? keep() : { verdict: 'drop', comment: 'duplicate of ' + kept }; }),
    };
  });
  choices.push({ label: ids.length === 2 ? 'Keep both' : 'Keep all', verdicts: verdictsFor(ids, keep) });
  if (ids.length === 2) {
    choices.push({ label: 'Merge', verdicts: verdictsFor(ids, function (id) {
      return id === ids[0] ? { verdict: 'fix', comment: 'merge ' + ids[1] + ' into this card' } : { verdict: 'drop', comment: 'merged into ' + ids[0] };
    }) });
  }
  choices.push({ label: ids.length === 2 ? 'Drop both' : 'Drop all', verdicts: verdictsFor(ids, function () { return { verdict: 'drop', comment: 'duplicate group dropped' }; }) });
  return choices;
}
// From the cards' own suggestions: one card alone takes its suggestion; of several, keeping the one card not suggested for drop, or dropping all when every card is suggested drop.
function dupSuggestion(g, choices) {
  var suggests = g.ids.map(function (id) { return onPage[id].suggest; });
  if (g.ids.length === 1) return suggests[0] && { choice: choices[suggests[0].verdict === 'keep' ? 0 : 1], reason: suggests[0].reason };
  var kept = g.ids.filter(function (id, i) { return !suggests[i] || suggests[i].verdict !== 'drop'; });
  var dropped = suggests.filter(function (s) { return s && s.verdict === 'drop'; })[0];
  if (kept.length === 0 && dropped) return { choice: choices[choices.length - 1], reason: dropped.reason };
  if (kept.length !== 1) return null;
  return { choice: choices[g.ids.indexOf(kept[0])], reason: dropped.reason };
}
function renderDupGroup(g) {
  var art = el('article', 'card dup'), choices = dupChoices(g), suggested = dupSuggestion(g, choices);
  art.dataset.ui = 'dup-' + g.ids.join(',');
  if (suggested) art.appendChild(suggestLine('Suggest ' + suggested.choice.label.toLowerCase() + ': ' + suggested.reason));
  var meta = el('div', 'meta');
  meta.appendChild(el('span', 'id', 'Duplicate group: ' + g.ids.join(', ')));
  art.appendChild(meta);
  g.texts.forEach(function (t) { var w = el('div', 'dup-why'); w.dir = 'auto'; w.appendChild(withRefs(t)); art.appendChild(w); });
  var cols = el('div', 'views');
  g.sides.forEach(function (s) {
    var col = el('div', 'dup-side');
    col.appendChild(el('div', 'vlabel', s.id + (onPage[s.id] ? '' : s.topic ? ' · ' + s.topic + ', read-only' : ' · not found in any subject')));
    s.views.forEach(function (v) { col.appendChild(renderView(v)); });
    if (onPage[s.id]) {
      appendFindings(col, onPage[s.id].findings.filter(function (f) { return String(f.category).toLowerCase() !== 'duplicate-fact'; }));
      appendCardQuestions(col, s.id);
    }
    cols.appendChild(col);
  });
  // A dropped.md row: | date | topic | point | question line | comment |
  g.droppedRows.forEach(function (row) {
    var cells = row.trim().replace(/^\||\|$/g, '').split('|').map(function (x) { return x.trim(); });
    var col = el('div', 'dup-side'), view = el('div', 'view');
    col.appendChild(el('div', 'vlabel', 'dropped.md, ' + cells.slice(0, 2).filter(Boolean).join(', ')));
    cells.slice(2).filter(Boolean).forEach(function (text) { var d = el('div', 'card-text'); d.dir = 'auto'; d.innerHTML = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); view.appendChild(d); });
    col.appendChild(view);
    cols.appendChild(col);
  });
  var unit;
  var ta = commentBox('dup-comment-' + g.ids[0], function () { saveDupComment(unit, ta); });
  ta.placeholder = 'Optional note for this group';
  var row = el('div', 'verdict'), buttons = choices.map(function (ch) {
    var b = el('button', null, suggested && suggested.choice === ch ? ch.label + ' (suggested)' : ch.label); b.type = 'button';
    b.onclick = function () { choose(unit, ch); };
    row.appendChild(b);
    return b;
  });
  art.append(cols, row, ta);
  unit = addUnit(art, g.ids);
  unit.choices = choices; unit.buttons = buttons; unit.suggested = suggested; unit.comment = ta;
  return art;
}
function saveDupComment(unit, ta) {
  clearTimeout(timers[ta.id]); delete timers[ta.id];
  var id = unit.ids[0], v = verdictOf(id), cur = state.verdicts[id] || {};
  var matchedChoice = unit.choices.filter(function (ch) {
    return unit.ids.every(function (cid) { return verdictOf(cid) === ch.verdicts[cid].verdict; });
  })[0];
  var base = matchedChoice ? matchedChoice.verdicts[id].comment : '';
  var note = ta.value.trim();
  var comment = base && note ? base + ' (' + note + ')' : base || note;
  if ((cur.comment || '') !== comment) commit('verdicts', id, { verdict: v, comment: comment });
}
function choose(unit, choice) {
  var note = unit.comment ? unit.comment.value.trim() : '';
  saveUndoStep(unit.ids);
  unit.ids.forEach(function (id) {
    var base = choice.verdicts[id].comment;
    var comment = base && note ? base + ' (' + note + ')' : base || note;
    commit('verdicts', id, { verdict: choice.verdicts[id].verdict, comment: comment });
  });
  if (unit.ids.length === 1 && choice.verdicts[unit.ids[0]].verdict === 'fix' && unit.comment) unit.comment.focus();
  else advance();
}

// home: the card the question sits under, shown there once; its other cards are links.
function renderQuestion(q, home) {
  var art = el('article', 'question'); art.dataset.ui = 'q-' + q.id;
  art.appendChild(el('div', 'q')).appendChild(withRefs(q.question));
  if (q.source) { var quote = el('blockquote', null, q.source); quote.dir = 'auto'; art.appendChild(quote); }
  var others = (q.cards || []).filter(function (id) { return id !== home; });
  if (others.length) {
    var also = el('div', 'cat', 'Also about: ');
    others.forEach(function (id, i) { also.append(i ? ', ' : '', cardRef(id)); });
    art.appendChild(also);
  }
  var buttons = {};
  var ta = commentBox('answer-' + q.id, function () { saveComment('answers', q.id, ta); });
  if (q.options && q.options.length) {
    var row = el('div', 'verdict');
    q.options.forEach(function (o) {
      var b = el('button', null, o === q.default ? o + ' (default)' : o); b.type = 'button'; b.dir = 'auto';
      b.onclick = function () {
        var cur = state.answers[q.id] || {};
        commit('answers', q.id, { choice: cur.choice === o ? null : o, comment: ta.value });
      };
      buttons[o] = b; row.appendChild(b);
    });
    art.appendChild(row);
  }
  ta.placeholder = 'Comment (works alone, no option needed)';
  art.appendChild(ta);
  questionEls[q.id] = { buttons: buttons, comment: ta };
  return art;
}

function renderNote(id) {
  var row = el('div', 'note');
  var ta = commentBox('note-' + id, function () {
    clearTimeout(timers[ta.id]); delete timers[ta.id];
    if ((state.general[id] || {}).text !== ta.value) commit('general', id, { text: ta.value });
  });
  ta.placeholder = 'Note about many cards, e.g. every card in one layer';
  ta.addEventListener('blur', function () { if (!ta.value.trim()) removeNote(id); });
  var del = el('button', null, '×'); del.type = 'button'; del.title = 'Delete note'; del.setAttribute('aria-label', 'Delete note');
  del.onclick = function () { removeNote(id); };
  row.append(ta, del);
  document.getElementById('notes').appendChild(row);
  noteEls[id] = { root: row, comment: ta };
  return ta;
}

function removeNote(id) {
  var e = noteEls[id];
  if (!e) return;
  clearTimeout(timers[e.comment.id]); delete timers[e.comment.id];
  e.root.remove(); delete noteEls[id];
  if (!state.general[id]) return;
  delete state.general[id];
  write('general', id, null);
}

function saveComment(coll, id, ta) {
  clearTimeout(timers[ta.id]); delete timers[ta.id];
  var cur = state[coll][id] || {};
  if ((cur.comment || '') === ta.value) return;
  // A verdict given on other text is not resent: the comment alone must not approve the card's new text.
  var body = coll === 'verdicts' ? verdictBody(verdictOf(id), ta.value, cur.dropReason) : { choice: cur.choice || null, comment: ta.value };
  commit(coll, id, body);
}

function commit(coll, id, body) {
  body.updatedAt = new Date().toISOString();
  state[coll][id] = body;
  refresh();
  write(coll, id, body);
}

// One undo step holds the verdicts one action replaced (a panel choice replaces several); the u key restores them.
// The server stamps every save with the card's current text, so a verdict that no longer counted comes back as undecided.
function saveUndoStep(ids) {
  undoSteps.push(ids.map(function (id) {
    var v = state.verdicts[id];
    return { id: id, body: v && !decided(id) ? { verdict: null, comment: v.comment || '' } : v || null };
  }));
}
function undo() {
  var last = undoSteps.pop();
  if (!last) return hint('Nothing to undo');
  last.forEach(function (s) { commit('verdicts', s.id, s.body ? Object.assign({}, s.body) : { verdict: null, comment: '' }); });
  setCurrent(unitOf[last[0].id], true);
}

// One write at a time per doc: a newer body waits in q.next and only the latest is sent; a failed one retries every 3s.
// A null body deletes.
function write(coll, id, body) {
  var key = coll + '/' + id;
  var q = queues[key] || (queues[key] = { busy: false, next: null });
  // A verdict carries the hash of the card text on the page when it was given; the server refuses it if the card has changed since.
  q.next = { body: body, shownHash: coll === 'verdicts' ? onPage[id].hash : null };
  if (q.busy) return;
  q.busy = true;
  (async function () {
    while (q.next) {
      var sent = q.next; q.next = null;
      if (await put(key, coll, id, sent.body, sent.shownHash)) continue;
      q.next = q.next || sent;
      await new Promise(function (done) { setTimeout(done, 3000); });
    }
    q.busy = false;
  })();
}

async function put(key, coll, id, body, shownHash) {
  saving++; showStatus();
  try {
    var r = await fetch('/' + coll + '/' + encodeURIComponent(id) + (shownHash ? '?shown=' + shownHash : ''), body ? {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : { method: 'DELETE' });
    // The server stamps a verdict with the hash of the text it was given on; the page needs it to see when the card changes.
    serverAnswered();
    if (r.ok) { delete unsaved[key]; var stamped = await r.json(); if (body && stamped && stamped.hash) body.hash = stamped.hash; }
    else if (r.status === 409) { delete unsaved[key]; await showChangedCard(id, body, await r.json()); }
    else unsaved[key] = await r.json();
  } catch (e) {
    unsaved[key] = 'server stopped';
    serverDown = true;
  }
  saving--; showStatus();
  return !unsaved[key];
}

function syncComment(ta, value) {
  if (document.activeElement !== ta && !timers[ta.id]) ta.value = value || '';
}

// A verdict given on other text than the card's (it came back from a Fix or Comment), or older than Claude's reply to it, counts as
// undecided. One not yet saved has no hash: the server stamps it.
function decided(id) {
  var v = state.verdicts[id] || {}, c = onPage[id];
  return !!v.verdict && (!v.hash || v.hash === c.hash) && !(c.reply && c.reply.at > (v.updatedAt || ''));
}
function verdictOf(id) { return decided(id) ? state.verdicts[id].verdict : null; }
function visible(c) {
  var v = verdictOf(c.id);
  if (filter === 'findings') return c.findings.length > 0;
  if (filter === 'unreviewed') return !v;
  if (filter === 'flagged') return v === 'fix' || v === 'drop';
  return true;
}
// Sent, and nothing changed or came back since: the page waits for Claude.
function isLocked() { return !!state.submittedAt && !undecided().length && !unsent(); }
// Entries changed since the last send across every saved collection.
function unsent() {
  return ['verdicts', 'uncarded', 'answers', 'scope', 'general'].reduce(function (n, coll) {
    return n + Object.keys(state[coll]).filter(function (id) { return (state[coll][id].updatedAt || '') > (state.submittedAt || ''); }).length;
  }, 0);
}

function refresh() {
  var counts = { keep: 0, fix: 0, drop: 0, comment: 0 }, ids = Object.keys(onPage), shown = 0;
  ids.forEach(function (id) { if (decided(id)) counts[state.verdicts[id].verdict]++; });
  Object.keys(cardEls).forEach(function (id) {
    var e = cardEls[id], v = verdictOf(id);
    var pk = pressedKey(id);
    Object.keys(e.buttons).forEach(function (k) { e.buttons[k].setAttribute('aria-pressed', String(pk === k)); });
    e.root.className = 'card' + (v ? ' v-' + v : '') + (unitOf[id] === current ? ' current' : '');
    syncComment(e.comment, (state.verdicts[id] || {}).comment);
  });
  units.forEach(function (u) {
    u.root.hidden = !u.ids.some(function (id) { return visible(onPage[id]); });
    if (!u.root.hidden) shown++;
    if (!u.choices) return;
    u.choices.forEach(function (ch, i) {
      u.buttons[i].setAttribute('aria-pressed', String(u.ids.every(function (id) { return verdictOf(id) === ch.verdicts[id].verdict; })));
    });
    u.root.className = 'card dup' + (u === current ? ' current' : '');
  });
  groupEls.forEach(function (g) { g.hidden = !g.querySelector('article.card:not([hidden])'); });
  document.getElementById('empty').hidden = shown > 0;
  var answered = 0;
  Object.keys(questionEls).forEach(function (id) {
    var e = questionEls[id], s = state.answers[id] || {};
    if (s.choice || s.comment) answered++;
    Object.keys(e.buttons).forEach(function (k) { e.buttons[k].setAttribute('aria-pressed', String(s.choice === k)); });
    syncComment(e.comment, s.comment);
  });
  Object.keys(noteEls).forEach(function (id) { syncComment(noteEls[id].comment, (state.general[id] || {}).text); });
  Object.keys(uncardedEls).forEach(function (id) {
    uncardedEls[id].setAttribute('aria-pressed', String(uncardedEls[id].dataset.drafted === 'true' || !!(state.uncarded[id] || {}).shouldAdd));
  });
  Object.keys(scopeEls).forEach(function (slug) {
    var cur = (state.scope[slug] || {}).scope;
    Object.keys(scopeEls[slug]).forEach(function (k) { scopeEls[slug][k].setAttribute('aria-pressed', String(cur === k)); });
  });
  var p = document.getElementById('progress');
  p.innerHTML = '';
  var reviewed = el('span'); reviewed.append('Reviewed ', el('b', null, String(counts.keep + counts.fix + counts.drop + counts.comment)), ' of ' + ids.length);
  p.appendChild(reviewed);
  ['keep', 'fix', 'drop', 'comment'].forEach(function (k) {
    var s = el('span'); s.append(el('span', 'dot ' + k), k + ' ' + counts[k]); p.appendChild(s);
  });
  if (DATA.questions.length) p.appendChild(el('span', null, 'Questions answered ' + answered + ' of ' + DATA.questions.length));
  var todo = ids.filter(function (id) { return !decided(id); }).length, locked = isLocked(), sent = document.getElementById('sent');
  document.getElementById('todo').textContent = todo ? todo + (todo === 1 ? ' card still needs' : ' cards still need') + ' a verdict (Enter jumps to the first)' : '';
  var submit = document.getElementById('submit'), changed = unsent();
  // With cards left, a send is a checkpoint: Claude applies what is decided while the user goes on.
  submit.textContent = todo ? "Send what's done (" + changed + ')' : 'Send to Claude';
  submit.disabled = !enabled || sending || (todo > 0 && !changed);
  submit.hidden = locked;
  sent.hidden = !state.submittedAt;
  sent.textContent = !state.submittedAt ? '' : locked
    ? 'Sent ' + new Date(state.submittedAt).toLocaleString() + '. Claude applies it; cards that need you again will appear here.'
    : 'Last sent ' + new Date(state.submittedAt).toLocaleTimeString() + '. Cards Claude sends back appear under "Back from your requests".';
  document.querySelectorAll('.verdict button, .uncarded button, textarea, #add-note').forEach(function (n) { n.disabled = !enabled || locked || n.dataset.drafted === 'true'; });
}

document.getElementById('page-title').textContent = DATA.title;
var filters = document.getElementById('filters');
filters.appendChild(el('span', 'label', 'Show:'));
FILTERS.forEach(function (f) {
  var b = el('button', null, f[1]); b.type = 'button'; b.title = f[2];
  b.onclick = function () {
    filter = f[0];
    filters.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    refresh();
  };
  b.setAttribute('aria-pressed', String(f[0] === filter));
  filters.appendChild(b);
});
function countLabel(n) { return '· ' + n + (n === 1 ? ' card' : ' cards'); }

// A redraw keeps what the user opened: each [data-ui] block's revealed answers and open <details> by position, every textarea's
// text (an unsent edit included) and the focused textarea with its selection.
function ownedBy(root, sel) { return [].filter.call(root.querySelectorAll(sel), function (n) { return n.parentElement.closest('[data-ui]') === root; }); }
function snapshotUi() {
  var snap = { blocks: {}, text: {}, focus: null };
  document.querySelectorAll('main [data-ui]').forEach(function (root) {
    snap.blocks[root.dataset.ui] = {
      shown: ownedBy(root, '.view').map(function (v) { return v.dataset.shown === 'true'; }),
      open: ownedBy(root, 'details').map(function (d) { return d.open; }),
    };
  });
  document.querySelectorAll('main textarea').forEach(function (ta) { if (ta.id) snap.text[ta.id] = ta.value; });
  var a = document.activeElement;
  if (a && a.tagName === 'TEXTAREA' && a.id) snap.focus = { id: a.id, start: a.selectionStart, end: a.selectionEnd };
  return snap;
}
function restoreUi(snap) {
  document.querySelectorAll('main [data-ui]').forEach(function (root) {
    var b = snap.blocks[root.dataset.ui];
    if (!b) return;
    ownedBy(root, '.view').forEach(function (v, i) {
      if (i < b.shown.length && (v.dataset.shown === 'true') !== b.shown[i]) v.querySelector(':scope > button').click();
    });
    ownedBy(root, 'details').forEach(function (d, i) { if (i < b.open.length) d.open = b.open[i]; });
  });
  document.querySelectorAll('main textarea').forEach(function (ta) { if (ta.id in snap.text) ta.value = snap.text[ta.id]; });
  var f = snap.focus && document.getElementById(snap.focus.id);
  if (f && f !== document.activeElement) { f.focus({ preventScroll: true }); f.setSelectionRange(snap.focus.start, snap.focus.end); }
}
// A card or duplicate panel whose data is unchanged since the last render keeps its element (and the keyboard unit and the
// question controls it registered); only changed ones are built again.
var blockCache = {}, nextCache = {}, lastContext = null, contextId = 0;
function cachedBlock(key, build) {
  var hit = blockCache[key];
  if (hit) {
    hit.units.forEach(function (u) { units.push(u); u.ids.forEach(function (id) { unitOf[id] = u; }); });
    Object.assign(cardEls, hit.cardEls); Object.assign(questionEls, hit.questionEls);
  } else {
    var nUnits = units.length, cardsBefore = Object.assign({}, cardEls), questionsBefore = Object.assign({}, questionEls);
    var art = build();
    var only = function (now, before) { var out = {}; Object.keys(now).forEach(function (k) { if (now[k] !== before[k]) out[k] = now[k]; }); return out; };
    hit = { art: art, units: units.slice(nUnits), cardEls: only(cardEls, cardsBefore), questionEls: only(questionEls, questionsBefore) };
  }
  nextCache[key] = hit;
  return hit.art;
}

// Builds everything that comes from DATA; runs again when the server has new data (Claude edited a card or replied).
function render() {
  var snap = snapshotUi();
  nextCache = {};
  onPage = {}; inPanel = {}; cardEls = {}; questionEls = {}; scopeEls = {}; uncardedEls = {}; groupEls = []; units = []; unitOf = {};
  DATA.groups.forEach(function (g) {
    (g.levels || [g]).forEach(function (l) { l.cards.forEach(function (c) { onPage[c.id] = c; }); });
    (g.dups || []).forEach(function (d) { d.ids.forEach(function (id) { inPanel[id] = true; }); });
  });
  DATA.minor.forEach(function (c) { onPage[c.id] = c; });
  // Source-only: cards state nothing the source doesn't. Supplemented: outside content allowed, marked on the back.
  var scopesEl = document.getElementById('scope-rows');
  scopesEl.innerHTML = '';
  DATA.topics.forEach(function (t) {
    var row = el('div', 'verdict'), buttons = {};
    row.appendChild(el('span', 'label', t.slug + ':'));
    ['source-only', 'supplemented'].forEach(function (s) {
      var b = el('button', null, s === t.scope ? s + ' (current)' : s); b.type = 'button';
      b.onclick = function () { commit('scope', t.slug, { scope: s }); };
      buttons[s] = b; row.appendChild(b);
    });
    scopeEls[t.slug] = buttons;
    scopesEl.appendChild(row);
  });
  var askList = document.getElementById('ask-list');
  askList.innerHTML = '';
  DATA.topics.forEach(function (t) {
    t.askTeacher.forEach(function (line) {
      var li = el('li'), text = el('span', null, line); text.dir = 'auto';
      li.append(el('span', 'cat', t.slug), text);
      askList.appendChild(li);
    });
  });
  document.getElementById('ask-teacher').hidden = !askList.children.length;
  var qs = document.getElementById('question-list');
  qs.innerHTML = '';
  // The rest, one block per first card, showing that card once above its questions.
  var qBlocks = {};
  DATA.questions.forEach(function (q) {
    if (homeOf(q)) return;
    var id = (q.cards || [])[0];
    if (!id) return qs.appendChild(renderQuestion(q));
    if (!qBlocks[id]) {
      qBlocks[id] = qs.appendChild(el('div', 'q-block')); qBlocks[id].dataset.ui = 'qb-' + id;
      if (onPage[id] || DATA.extra[id]) { var d = peek(id); d.open = true; qBlocks[id].appendChild(d); }
      else qBlocks[id].appendChild(cardRef(id));
    }
    qBlocks[id].appendChild(renderQuestion(q, id));
  });
  document.getElementById('questions').hidden = !qs.querySelector('.question');
  // Points the draft left as one line: an untoggled one becomes a dropped.md row, a toggled one comes back as a card.
  var pointList = document.getElementById('uncarded-list');
  pointList.innerHTML = '';
  DATA.uncarded.forEach(function (p) {
    var li = el('li'), text = el('span', 'point', p.point), b = el('button', null, p.cardId ? 'Added' : 'Add'); text.dir = 'auto'; b.type = 'button';
    if (p.cardId) b.dataset.drafted = 'true';
    else b.onclick = function () { commit('uncarded', p.id, { shouldAdd: !(state.uncarded[p.id] || {}).shouldAdd }); };
    li.append(b, el('span', 'kind', p.code), text, el('span', 'where', p.location || ''));
    if (p.cardId) li.append(cardRef(p.cardId));
    uncardedEls[p.id] = b;
    pointList.appendChild(li);
  });
  document.getElementById('uncarded').hidden = !DATA.uncarded.length;
  // What a card's or panel's element depends on beyond its own data: the questions it may hold and the cards its links and peeks name.
  var contextText = JSON.stringify([DATA.questions, Object.keys(onPage), DATA.extra]);
  if (contextText !== lastContext) { lastContext = contextText; contextId++; }
  var context = contextId + ':';
  var cardBlock = function (c) { return cachedBlock('c' + context + JSON.stringify(c), function () { return renderCard(c); }); };
  var dupBlock = function (d) {
    return cachedBlock('d' + context + JSON.stringify([d, d.ids.map(function (id) { return onPage[id]; })]), function () { return renderDupGroup(d); });
  };
  var groupsEl = document.getElementById('groups');
  groupsEl.innerHTML = '';
  DATA.groups.forEach(function (g) {
    var sec = el('section', 'group'), h = el('h2'), name = el('span', null, g.name);
    name.dir = 'auto';
    var levels = g.levels || [{ cards: g.cards }];
    h.append(name, el('span', 'count', countLabel(levels.reduce(function (n, l) { return n + l.cards.length; }, 0))));
    sec.appendChild(h);
    (g.dups || []).forEach(function (d) { sec.appendChild(dupBlock(d)); });
    levels.forEach(function (l) {
      var box = sec;
      if (l.name) {
        box = el('div', 'level');
        var h3 = el('h3'); h3.append(el('span', null, l.name), el('span', 'count', countLabel(l.cards.length)));
        box.appendChild(h3); sec.appendChild(box); groupEls.push(box);
      }
      l.cards.forEach(function (c) { if (!inPanel[c.id]) box.appendChild(cardBlock(c)); });
    });
    groupsEl.appendChild(sec);
    groupEls.push(sec);
  });
  if (DATA.minor.length) {
    var minorSec = el('section', 'group'), minorH = el('h2');
    minorH.append(el('span', null, 'Minor or no changes'), el('span', 'count', countLabel(DATA.minor.length)));
    minorSec.appendChild(minorH);
    DATA.minor.forEach(function (c) { minorSec.appendChild(cardBlock(c)); });
    groupsEl.appendChild(minorSec);
    groupEls.push(minorSec);
  }
  blockCache = nextCache;
  restoreUi(snap);
}
render();
document.getElementById('add-note').onclick = function () { renderNote('g-' + Date.now()).focus(); };
refresh();

// New data from the server re-renders the page, keeping the current card where it was on screen; never while the user types.
var dataVersion = '__VERSION__';
async function fetchData() {
  var r = await fetch('/data');
  if (!r.ok) throw new Error('GET /data ' + r.status);
  return r.json();
}
function drawData(next) {
  var keep = current && current.ids[0], top = current ? current.root.getBoundingClientRect().top : 0;
  DATA = next.data; dataVersion = next.version;
  render();
  setCurrent(unitOf[keep] || undecided()[0] || units[0]);
  if (current && unitOf[keep]) scrollBy(0, current.root.getBoundingClientRect().top - top);
  refresh();
}
setInterval(async function () {
  try {
    var next = await fetchData();
    serverAnswered();
    if (next.version === dataVersion || (document.activeElement && document.activeElement.tagName === 'TEXTAREA')) return;
    drawData(next);
  } catch (e) { serverDown = true; }
}, 5000);

// The server answered after failing, or the saved state never loaded: fetch it again and merge it. The server's entry wins for
// every doc with no write of the page's own still waiting or failing; those keep the page's.
var serverDown = false, reloading = false, COLLS = ['verdicts', 'answers', 'general', 'scope', 'uncarded'];
function serverAnswered() { if ((serverDown || !loaded) && enabled) { serverDown = false; reloadState(); } }
function isPending(coll, id) { var key = coll + '/' + id, q = queues[key]; return !!unsaved[key] || !!(q && (q.busy || q.next)); }
async function reloadState() {
  if (reloading) return;
  reloading = true;
  try {
    var r = await fetch('/state');
    if (!r.ok) throw new Error('GET /state ' + r.status);
    var saved = await r.json();
    Object.keys(saved).forEach(function (k) { if (COLLS.indexOf(k) < 0) state[k] = saved[k]; });
    COLLS.forEach(function (coll) {
      var mine = state[coll] || (state[coll] = {}), theirs = saved[coll] || {};
      Object.keys(mine).concat(Object.keys(theirs)).forEach(function (id) {
        if (isPending(coll, id)) return;
        if (id in theirs) mine[id] = theirs[id]; else delete mine[id];
      });
    });
    loaded = true;
    Object.keys(state.general).sort().forEach(function (id) { if (!noteEls[id]) renderNote(id); });
    Object.keys(noteEls).forEach(function (id) {
      if (!state.general[id] && noteEls[id].comment !== document.activeElement && !isPending('general', id)) { noteEls[id].root.remove(); delete noteEls[id]; }
    });
  } catch (e) {
    serverDown = true;
  }
  reloading = false;
  showStatus(); refresh();
}
// The server refused a verdict because the card changed after the page drew it: draw the new text with the saved verdict,
// which no longer counts as decided, and save a typed comment again on the new text.
async function showChangedCard(id, body, saved) {
  if (saved) state.verdicts[id] = saved; else delete state.verdicts[id];
  drawData(await fetchData());
  hint(id + ' changed: read it again before deciding');
  if (body.comment && body.comment !== (saved || {}).comment) commit('verdicts', id, { verdict: null, comment: body.comment });
}

// Only the focused textarea can hold an unsaved edit (blur saves the rest), so blurring it starts every pending write;
// then wait for the write queues to drain. A failed write keeps retrying, so stop and report it instead of waiting.
async function flush() {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  while (Object.keys(queues).some(function (k) { return queues[k].busy; })) {
    var errors = Object.keys(unsaved);
    if (errors.length) throw unsaved[errors[0]];
    await new Promise(function (done) { setTimeout(done, 100); });
  }
}
document.getElementById('submit').onclick = async function () {
  var btn = this, status = document.getElementById('submit-status');
  sending = true; btn.disabled = true; status.className = 'status'; status.textContent = 'Sending…';
  try {
    await flush();
    var r = await fetch('/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ undecidedCount: undecided().length }) });
    if (!r.ok) throw await r.json();
    state.submittedAt = await r.json();
    status.textContent = '';
  } catch (e) {
    status.className = 'status error';
    status.textContent = 'Not sent: ' + (typeof e === 'string' ? e : 'server stopped');
  }
  sending = false; refresh();
};

// Controls stay disabled until saved state arrives, so an early click can't be overwritten by it. Without it the page
// starts empty and writes retry until the server is back.
function setEnabled(on) {
  enabled = on;
  refresh();
}
setEnabled(false);
fetch('/state').then(function (r) { return r.ok ? r.json() : Promise.reject(); }).then(function (saved) {
  state = saved;
  loaded = true;
  Object.keys(state.general).sort().forEach(renderNote);
  refresh();
}).catch(function () { serverDown = true; }).then(function () {
  setCurrent(undecided()[0] || units[0]);
  setEnabled(true);
  showStatus();
});

// Anki-style keys act on the current card or panel. The first action key on one that is off screen only scrolls to it.
function undecided() { return units.filter(function (u) { return u.ids.some(function (id) { return !decided(id); }); }); }
function setCurrent(unit, scroll) {
  if (current) current.root.classList.remove('current');
  current = unit;
  if (!unit) return;
  unit.root.classList.add('current');
  if (!scroll) return;
  if (unit.root.hidden) filters.querySelector('button').click();
  scrollToCard(unit.root);
}
function advance() {
  var at = units.indexOf(current), open = undecided();
  var visibleOpen = open.filter(function (u) { return !u.root.hidden; });
  var openUnits = visibleOpen.length ? visibleOpen : open;
  for (var i = 1; i <= units.length; i++) {
    var u = units[(at + i) % units.length];
    if (openUnits.indexOf(u) >= 0) return setCurrent(u, true);
  }
  hint('Every card has a verdict: Enter sends to Claude');
}
function step(dir) {
  var list = units.filter(function (u) { return !u.root.hidden; });
  var next = dir === 'first' ? list[0] : dir === 'last' ? list[list.length - 1] : list[list.indexOf(current) + dir];
  if (next) setCurrent(next, true);
}
function decide(verdict, dropReason) {
  var id = current.ids[0], e = cardEls[id];
  saveUndoStep([id]);
  commit('verdicts', id, verdictBody(verdict, e.comment.value, dropReason));
  if (verdict === 'fix' || verdict === 'comment') e.comment.focus(); else advance();
}
var hintTimer;
function hint(text) {
  var h = document.getElementById('hint');
  h.textContent = text;
  clearTimeout(hintTimer); hintTimer = setTimeout(function () { h.textContent = ''; }, 2500);
}
// [verdict, dropReason]
var VERDICT_KEYS = { '1': ['keep'], '2': ['fix'], '3': ['drop', 'not-worth'], '4': ['drop', 'known'], c: ['comment'] };
var NAV_KEYS = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1, g: 'first', G: 'last' };
document.addEventListener('keydown', function (ev) {
  var t = ev.target;
  if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') {
    if (ev.key === 'Escape') t.blur();
    else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); t.blur(); advance(); }
    return;
  }
  if (!enabled || isLocked() || !current || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  // Enter on a focused button or link keeps its native click.
  if (ev.key === 'Enter' && t !== document.body) return;
  var isDigit = /^[1-9]$/.test(ev.key);
  if (!(isDigit || ev.key in VERDICT_KEYS || ev.key in NAV_KEYS || ev.key === ' ' || ev.key === 'Enter' || ev.key === 's' || ev.key === 'u')) return;
  ev.preventDefault();
  // A focused button would otherwise take the Space as a click.
  if (t !== document.body && t.blur) t.blur();
  if (ev.key in NAV_KEYS) return step(NAV_KEYS[ev.key]);
  if (ev.key === 'u') return undo();
  if (ev.key === 's') return current.root.querySelectorAll(':scope > .views > .view > button, :scope > .views > .dup-side > .view > button').forEach(function (b) { b.click(); });
  if (ev.key === 'Enter') return undecided().length ? setCurrent(undecided()[0], true) : document.getElementById('submit').click();
  var r = current.root.getBoundingClientRect();
  if (current.root.hidden || (scrolledTo !== current.root && (r.bottom < 0 || r.top > innerHeight))) return setCurrent(current, true);
  if (current.choices) {
    var choice = ev.key === ' ' ? current.suggested && current.suggested.choice : current.choices[Number(ev.key) - 1];
    return choice ? choose(current, choice) : hint(ev.key === ' ' ? 'No suggestion on this group' : 'Keys 1 to ' + current.choices.length + ' pick a button');
  }
  if (ev.key in VERDICT_KEYS) return decide(VERDICT_KEYS[ev.key][0], VERDICT_KEYS[ev.key][1]);
  if (isDigit) return;
  var s = onPage[current.ids[0]].suggest;
  // A suggested drop comes from the rules: accepting it records not-worth.
  if (s) decide(s.verdict, 'not-worth'); else hint('No suggestion on this card: 1 keep, 2 fix, 3 drop not worth, 4 drop know it');
});
</script>
`;

main();
