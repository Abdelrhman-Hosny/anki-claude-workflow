// /sync's plan, and the cards the user keeps failing. The one script that calls AnkiConnect over HTTP (root CLAUDE.md → Anki access).
// Read-only on Anki: the agent applies the plan through the anki MCP tools (/sync step 4).
// Run: bun engine/sync.ts plan <subject>                    (JSON plan, then a summary; exit 2 when Anki does not answer)
//      bun engine/sync.ts struggling <subject> [--force]    (at most once in 30 days unless --force; writes subjects/<subject>/struggling_cards.md)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { changedCards, getSkippedIds, loadTopicsAt } from './changed-cards';
import { insertOrder } from './insert-order';
import { reviewGate } from './review-gate';
import { loadTopics, toNote } from './to-anki';
import type { Card, Topic } from './types';

const ANKI_CONNECT_URL = process.env.ANKI_CONNECT_URL ?? 'http://localhost:8765';
const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g;
const DAY_MS = 86_400_000;
const repo = join(import.meta.dir, '..');
$.cwd(repo);

type Note = ReturnType<typeof toNote>;
type AnkiNote = { noteId: number; modelName: string; tags: string[]; cards: number[]; fields: Record<string, { value: string; order: number }> };
type CardInTopic = { card: Card; topic: string; note: Note };
type Review = { ease: number; type: number; time: number };

async function fetchAnki<T>(action: string, params: object = {}, timeoutMs = 60_000): Promise<T> {
  const response = await fetch(ANKI_CONNECT_URL, { method: 'POST', body: JSON.stringify({ action, version: 6, params }), signal: AbortSignal.timeout(timeoutMs) });
  const { result, error } = await response.json();
  if (error) throw new Error(`AnkiConnect ${action}: ${error}`);
  return result;
}

async function fetchAnkiVersion() {
  const version = await fetchAnki<number>('version', {}, 2000).catch(() => null);
  if (version) return version;
  console.error(`Anki does not answer on ${ANKI_CONNECT_URL}: not running, still starting, or blocked by a dialog.`);
  process.exit(2);
}

const getIdTagQuery = (slugs: string[]) => `(${slugs.map((s) => `tag:id::${s}-*`).join(' OR ')})`;
const getCardId = (ankiNote: AnkiNote) => ankiNote.tags.find((t) => t.startsWith('id::'))?.slice(4) ?? '';

function getCardsById(topics: Topic[], defaultDeck: string): Map<string, CardInTopic> {
  return new Map(topics.flatMap((t) => t.cards.map((card) => [card.id, { card, topic: t.name, note: toNote(card, t.deck ?? defaultDeck) }] as const)));
}

// Undoes what Anki's editor rewrites on save, so a note this repo pushed compares equal to its card.
function normalizeHtml(html: string): string {
  return html
    .replace(/<div>\s*<br\s*\/?>\s*<\/div>/gi, '<br>')
    .replace(/<\/div>\s*<div[^>]*>/gi, '<br>')
    .replace(/<div[^>]*>/gi, '<br>')
    .replace(/<\/div>/gi, '')
    .replace(/<br\s*\/?>/gi, '<br>')
    .replace(/<(\/?)strong>/gi, '<$1b>')
    .replace(/&nbsp;| /g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/^(<br>)+/, '')
    .replace(/(\s|<br>)+$/, '')
    .trim();
}

const htmlToMd = (html: string) => normalizeHtml(html).replace(/<b>([\s\S]*?)<\/b>/gi, '**$1**').replace(/<br>/g, '\n');

function hasSameFields(ankiNote: AnkiNote, note: Note) {
  return ankiNote.modelName === note.modelName && Object.entries(note.fields).every(([name, value]) => normalizeHtml(ankiNote.fields[name]?.value ?? '') === normalizeHtml(value));
}

function getClozeTextByNumber(card: Card): Map<number, string> {
  const textByNumber = new Map<number, string>();
  if (card.type !== 'Cloze') return textByNumber;
  for (const m of card.front.matchAll(CLOZE)) textByNumber.set(Number(m[1]), [textByNumber.get(Number(m[1])), m[2]].filter(Boolean).join(' | '));
  return textByNumber;
}

// Numbers added, removed, or moved to other text since the tag; removing or moving one moves review history (card-rules.md → Rule cards).
function getClozeNumberChange(cardAtSync: Card, cardNow: Card) {
  const before = getClozeTextByNumber(cardAtSync), after = getClozeTextByNumber(cardNow);
  const added = [...after.keys()].filter((n) => !before.has(n));
  const removed = [...before.keys()].filter((n) => !after.has(n));
  const moved = [...before].flatMap(([from, text]) => [...after].filter(([to, t]) => to !== from && t === text && before.get(to) !== text).map(([to]) => [from, to]));
  return added.length || removed.length || moved.length ? { added, removed, moved } : null;
}

async function printPlan(subject: string) {
  const ankiVersion = await fetchAnkiVersion();
  const base = `sync/${subject}`;
  const lintErrors = (await $`bun engine/lint.ts ${subject}`.nothrow().quiet()).text().split('\n').filter((l) => /^\S+ error /.test(l));
  if ((await $`git rev-parse --verify -q ${base}`.nothrow().quiet()).exitCode !== 0) {
    console.log(JSON.stringify({ subject, ankiVersion, isFirstSync: true, lintErrors }));
    return console.log(`\nNo ${base} tag: first sync of ${subject}, link notes first (/sync step 1).`);
  }

  const changed = await changedCards(subject);
  const statusById = await reviewGate(subject);
  const topicsNow = await loadTopics(subject);
  const topicsAtSync = await loadTopicsAt(subject, base);
  const cardsNow = getCardsById(topicsNow.ALL_TOPICS, topicsNow.DEFAULT_DECK);
  const cardsAtSync = getCardsById(topicsAtSync.ALL_TOPICS, topicsAtSync.DEFAULT_DECK);
  const [lastSyncSeconds, message] = (await $`git log -1 --format=%ct%n%B ${base}`.text()).split(/\n([\s\S]*)/);
  const neverPushed = getSkippedIds(message);
  const pushedIds = [...cardsAtSync.keys()].filter((id) => !neverPushed.has(id));

  const subjectNotesQuery = getIdTagQuery([...new Set([...topicsNow.ALL_TOPICS, ...topicsAtSync.ALL_TOPICS].map((t) => t.name))]);
  const ankiNotes = await fetchAnki<AnkiNote[]>('notesInfo', { notes: await fetchAnki<number[]>('findNotes', { query: subjectNotesQuery }) });
  const ankiNoteByCardId = new Map(ankiNotes.map((n) => [getCardId(n), n]));
  const fetchCardIdsWhere = async (filter: string) => {
    const noteIds = new Set(await fetchAnki<number[]>('findNotes', { query: `${subjectNotesQuery} ${filter}` }));
    return ankiNotes.filter((n) => noteIds.has(n.noteId)).map(getCardId);
  };
  // One spare day covers Anki's 4 am day rollover.
  const daysSinceSync = Math.ceil((Date.now() - Number(lastSyncSeconds) * 1000) / DAY_MS) + 1;
  const cardIdsInEditWindow = new Set(await fetchCardIdsWhere(`edited:${daysSinceSync}`));

  // A note that differs from the tagged text but was not edited since the sync is out of step: neither side is known to be newer.
  const changedInFiles = new Set([...changed.edited, ...changed.typeChanged, ...changed.removed]);
  const editedInAnki: string[] = [], deletedInAnki: string[] = [], conflicts: string[] = [], outOfStep: string[] = [];
  for (const id of pushedIds) {
    const ankiNote = ankiNoteByCardId.get(id);
    if (!ankiNote) {
      if (!changed.removed.includes(id)) (changedInFiles.has(id) ? conflicts : deletedInAnki).push(id);
      continue;
    }
    if (hasSameFields(ankiNote, cardsAtSync.get(id)!.note) || (cardsNow.has(id) && hasSameFields(ankiNote, cardsNow.get(id)!.note))) continue;
    if (!cardIdsInEditWindow.has(id)) outOfStep.push(id);
    else (changedInFiles.has(id) ? conflicts : editedInAnki).push(id);
  }
  const idsToAsk = new Set([...conflicts, ...outOfStep]);
  const editedInFiles = changed.edited.filter((id) => !idsToAsk.has(id));
  const typeChanged = changed.typeChanged.filter((id) => !idsToAsk.has(id));
  const removedLocally = changed.removed.filter((id) => !idsToAsk.has(id) && ankiNoteByCardId.has(id));

  const clozeNumberChanges = Object.fromEntries(
    [...changed.edited, ...changed.typeChanged].flatMap((id) => {
      const change = getClozeNumberChange(cardsAtSync.get(id)!.card, cardsNow.get(id)!.card);
      return change ? [[id, change]] : [];
    }),
  );
  const renumbered = Object.keys(clozeNumberChanges).filter((id) => clozeNumberChanges[id].removed.length || clozeNumberChanges[id].moved.length);
  const ruleCardsDeletedInAnki = deletedInAnki.filter((id) => getClozeTextByNumber(cardsAtSync.get(id)!.card).size > 1);

  // Safety threshold: per topic, the synced cards touched on either side, over the topic's synced cards. New cards never count.
  const touchedIds = new Set([...editedInFiles, ...typeChanged, ...removedLocally, ...editedInAnki, ...deletedInAnki, ...idsToAsk, ...renumbered]);
  const topicsOverThreshold = topicsAtSync.ALL_TOPICS.flatMap((t) => {
    const syncedIds = t.cards.map((c) => c.id).filter((id) => !neverPushed.has(id));
    const touchedCount = syncedIds.filter((id) => touchedIds.has(id)).length;
    return syncedIds.length && touchedCount / syncedIds.length > 0.25 ? [`${t.name} (${touchedCount}/${syncedIds.length})`] : [];
  });

  // Topic by topic in registry order; within a topic, insertOrder (difficulty tier, then concepts round-robin).
  const passed = new Set(changed.added.filter((id) => statusById.get(id) === 'pass'));
  const added = topicsNow.ALL_TOPICS.flatMap((t) => insertOrder(t.name, t.cards.filter((c) => passed.has(c.id))).map((c) => c.id));
  const skippedStaleReview = changed.added.filter((id) => statusById.get(id) === 'stale-review');
  const skippedNotReviewed = changed.added.filter((id) => !added.includes(id) && !skippedStaleReview.includes(id));
  const ankiTextByCardId = Object.fromEntries(
    [...editedInAnki, ...idsToAsk].flatMap((id) => {
      const ankiNote = ankiNoteByCardId.get(id);
      if (!ankiNote) return [];
      const [front, back] = Object.values(ankiNote.fields).sort((a, b) => a.order - b.order).map((f) => htmlToMd(f.value));
      return [[id, { modelName: ankiNote.modelName, front, back }]];
    }),
  );
  const noteIdByCardId = Object.fromEntries([...editedInFiles, ...typeChanged, ...editedInAnki, ...idsToAsk].flatMap((id) => (ankiNoteByCardId.has(id) ? [[id, ankiNoteByCardId.get(id)!.noteId]] : [])));

  const reversedToClozeIds = typeChanged.filter((id) => cardsAtSync.get(id)!.card.type === 'Basic (reversed)' && cardsNow.get(id)!.card.type === 'Cloze');
  const stops = [
    lintErrors.length && `lint errors: fix them before syncing (${lintErrors.length})`,
    deletedInAnki.length && `deleted in Anki: ${deletedInAnki.join(', ')}`,
    ruleCardsDeletedInAnki.length && `rule cards deleted in Anki (ask whether the whole rule goes): ${ruleCardsDeletedInAnki.join(', ')}`,
    editedInAnki.length && `edited in Anki: ${editedInAnki.join(', ')}`,
    conflicts.length && `changed on both sides: ${conflicts.join(', ')}`,
    outOfStep.length && `differs from the last sync's text though not edited in Anki since: ${outOfStep.join(', ')}`,
    renumbered.length && `cloze number removed or moved: ${renumbered.join(', ')}`,
    reversedToClozeIds.length && `Basic (reversed) to Cloze (updateNoteModel needs explicit card mappings): ${reversedToClozeIds.join(', ')}`,
    topicsOverThreshold.length && `over 25% of a topic's synced cards touched: ${topicsOverThreshold.join(', ')}`,
  ].filter((s): s is string => !!s);
  const syncPlan = {
    subject,
    ankiVersion,
    lastSyncDate: new Date(Number(lastSyncSeconds) * 1000).toLocaleDateString('sv'),
    lintErrors,
    filesToAnki: { added, edited: editedInFiles, typeChanged, removedLocally },
    skipped: { notReviewed: skippedNotReviewed, staleReview: skippedStaleReview },
    ankiToFiles: { edited: editedInAnki, deleted: deletedInAnki },
    conflicts,
    outOfStep,
    clozeNumberChanges,
    noteIdByCardId,
    ankiTextByCardId,
    suspended: await fetchCardIdsWhere('is:suspended'),
    leeches: await fetchCardIdsWhere('tag:leech'),
    stops,
  };
  console.log(JSON.stringify(syncPlan));

  const countByTopic = (ids: string[]) => {
    const idsByTopic = Map.groupBy(ids, (id) => (cardsNow.get(id) ?? cardsAtSync.get(id))!.topic);
    return [...idsByTopic].map(([topic, topicIds]) => `${topic} ${topicIds.length}`).join(', ') || '0';
  };
  console.log(
    [
      '',
      `${subject}: Anki ${ankiVersion} answers; last sync ${syncPlan.lastSyncDate}.`,
      `Files → Anki: new ${countByTopic(added)}; edited ${countByTopic(editedInFiles)}; type changes ${countByTopic(typeChanged)}; removed locally (note stays in Anki) ${countByTopic(removedLocally)}.`,
      `Skipped: not reviewed ${countByTopic(skippedNotReviewed)}; stale review ${countByTopic(skippedStaleReview)}.`,
      `Anki → files: edited ${countByTopic(editedInAnki)}; deleted ${countByTopic(deletedInAnki)}. Conflicts: ${conflicts.length}. Out of step: ${outOfStep.length}.`,
      `Cloze number changes: ${Object.keys(clozeNumberChanges).join(', ') || 'none'}.`,
      `In Anki: suspended ${syncPlan.suspended.length}, leeches ${syncPlan.leeches.length}.`,
      stops.length ? `Stops:\n${stops.map((s) => `- ${s}`).join('\n')}` : 'Stops: none.',
    ].join('\n'),
  );
}

async function listStrugglingCards(subject: string, isForced: boolean) {
  const path = join(repo, 'subjects', subject, 'struggling_cards.md');
  const lastRunMs = existsSync(path) ? Date.parse(readFileSync(path, 'utf-8').split('\n')[0]) : NaN;
  if (!isForced && Date.now() - lastRunMs < 30 * DAY_MS) return;
  await fetchAnkiVersion();

  const { ALL_TOPICS } = await loadTopics(subject);
  const ankiNotes = await fetchAnki<AnkiNote[]>('notesInfo', { notes: await fetchAnki<number[]>('findNotes', { query: getIdTagQuery(ALL_TOPICS.map((t) => t.name)) }) });
  const cardIdByNoteId = new Map(ankiNotes.map((n) => [n.noteId, getCardId(n)]));
  const ankiCards = await fetchAnki<{ cardId: number; note: number; ord: number }[]>('cardsInfo', { cards: ankiNotes.flatMap((n) => n.cards) });
  const reviewsByAnkiCardId = await fetchAnki<Record<string, Review[]>>('getReviewsOfCards', { cards: ankiCards.map((c) => c.cardId) });

  const rows = ankiCards
    .map((c) => {
      const answers = (reviewsByAnkiCardId[c.cardId] ?? []).filter((r) => r.ease > 0);
      const seconds = answers.map((r) => r.time / 1000).sort((a, b) => a - b);
      const medianSeconds = seconds.length ? (seconds[(seconds.length - 1) >> 1] + seconds[seconds.length >> 1]) / 2 : 0;
      return { id: cardIdByNoteId.get(c.note)!, cardNumber: c.ord + 1, againAfterLearningCount: answers.filter((r) => r.type === 1 && r.ease === 1).length, medianSeconds };
    })
    .filter((r) => r.againAfterLearningCount >= 2 || r.medianSeconds > 40)
    .sort((a, b) => b.againAfterLearningCount - a.againAfterLearningCount || b.medianSeconds - a.medianSeconds);

  const report = [
    new Date().toLocaleDateString('sv'),
    '',
    `Cards of ${subject} with 2 or more Again answers after the learning phase, or a median answer time over 40 s: candidates for the next /audit. Written by \`bun engine/sync.ts struggling ${subject}\`.`,
    '',
    '| id | card | again after learning | median s |',
    '|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.cardNumber} | ${r.againAfterLearningCount} | ${r.medianSeconds.toFixed(1)} |`),
    '',
  ].join('\n');
  writeFileSync(path, report);
  console.log(rows.length ? report : `No struggling cards in ${subject}.`);
}

const [command, subject, flag] = process.argv.slice(2);
if (!subject || !existsSync(join(repo, 'subjects', subject, 'topics.ts')) || !['plan', 'struggling'].includes(command)) {
  console.error('Usage: bun engine/sync.ts plan <subject> | bun engine/sync.ts struggling <subject> [--force]');
  process.exit(1);
}
await (command === 'plan' ? printPlan(subject) : listStrugglingCards(subject, flag === '--force'));
