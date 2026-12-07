---
name: new-deck
description: Draft a new topic deck for a subject from its source, with no stop before the review page except a missing source. Creates the subject folder if it does not exist. Use when the user gives a new topic, PDF or notes and wants cards for it.
argument-hint: <subject> <topic-or-pdf> [--slug <name>]
---

# /new-deck: draft a new topic

Arguments: `$ARGUMENTS`. Empty → print usage and stop:
> Usage: `/new-deck <subject> <topic-or-pdf> [--slug <name>]` · `/append <subject> <slug> <aspect>` for an existing topic.

## 0. Read the rules

Read these at the start of step 4, not before: the source step runs in its own agent and needs
none of them. Read `card-rules.md`, `lessons.md`, `question-types.md` and `subjects/<subject>/CLAUDE.md` (unless it
is already in your context), and any shared file it names, before writing
any card. The root `CLAUDE.md` is already loaded; never tell an agent to read it.

## 1. Subject

If `subjects/<subject>/` does not exist, ask the user for: the language cards are written in, the
deck root (`DEFAULT_DECK`), the tag root, the kind of sources (printed, scans with handwritten
notes, slides, transcripts), the Scribe language for recordings, and, for a subject
with competing explanations or approaches (e.g. economics, linguistics), which ones are in
scope (→ Qualifiers). Also ask for each book or course its title, author,
teacher and what the source files are, and for the goal (what counts as core vs side material).
Wait for the reply, then create:

- `CLAUDE.md` (model: `subjects/example/CLAUDE.md`): the book and goal answers under the headings
  Books and Goal, then `## Card rules` with the rest under `###` Decks and tags, Sources (with the
  Scribe language), Formatting, Task verbs, Card examples, Verification, Qualifiers, Audit focus,
  each left short.
- `topics.ts`: same shape as `subjects/example/topics.ts`, with `DEFAULT_DECK` and an empty
  `ALL_TOPICS`.
- `_index.md`: the registry header from `card-rules.md` → Registry.
- `dropped.md`: empty, with the same heading, intro and table header as
  `subjects/example/dropped.md` (`card-rules.md` → Editing existing cards → Dropped cards).

## 2. Slug

From the topic name or PDF basename: strip the extension, lowercase, replace runs of
non-alphanumerics with `_`, strip leading/trailing `_` (`Thermodynamics.pdf` → `thermodynamics`).
A name with no ASCII letters: transliterate it to a short ASCII slug yourself, matching the subject's existing slugs. `--slug <name>` overrides (lowercased).
If `subjects/<subject>/flashcards_<slug>.ts` exists, ask before overwriting and suggest `/append`.

## 3. Source

Never draft a new topic from your own knowledge. Take the source, in this order:

1. The one given with the invocation: a PDF (`/pdf-source <subject> <slug>` with the PDF, using
   the slug from step 2; a scan over 10 pages needs a page range via
   `/pdf-pages`, the one thing to ask), a recording (`/transcribe <subject> <recording>` with the
   slug, which runs `/clean`), pasted notes, or a named reference.

   Preparing a PDF or recording runs in its own agent, never in the drafting context, so the
   source's page images and transcript don't ride along on every drafting turn.
   Dispatch it as `/extract` does (its Dispatch → Model; foreground, one agent). The brief is
   only: `Repo: <repo root>. Read subjects/<subject>/CLAUDE.md and the skill below. Extraction
   only: no cards, no sync, no commits. Run <the skill and its arguments>. Report the paths
   written and the count of flags in <slug>_issues.md.` Draft from the files it wrote. A source
   already in `subjects/<subject>/` (item 2) needs no agent.

   For a PDF, route it here first by `/pdf-source` step 1.3 (text only, no page images). A scan
   is never one agent, nor is a PDF whose source agent reports `scan: <N> pages`: you split it
   (`/pdf-source` step 3 → Split), dispatching its range workers
   and then one agent with the brief above running `/pdf-source <subject> <slug> <pdf> --join`.
2. Else an existing `subjects/<subject>/<slug>_source.md` (from `/extract` or `/transcribe`).
3. Else STOP and ask, offering the named references from the subject's `CLAUDE.md` → Sources, and wait:
   > Source for `<slug>`? Send a PDF/text, paste notes, or name the reference text I should ground the cards in.

   "Use your own knowledge" counts only if the user says so explicitly.

Scope is `source-only` (`card-rules.md` → New cards → Source scope) without asking; the user can
change it on the review page.

## 4. Draft

1. Pick the categories from `question-types.md` plus the subject's own types in its `CLAUDE.md`. The
   catalog is a menu: choose the few types most useful for this source. Each category is a
   distinct kind of question, not a topic layer. Prefer categories that quiz both the rule and its
   application. Skip every point already carded or listed in `subjects/<subject>/dropped.md`
   (`card-rules.md` → New cards, dedup scope: `bun engine/summary.ts <subject> --recent 2` in full,
   then grep the rest of the subject, `dropped.md` and `bun engine/summary.ts --all` with each
   card's distinguishing terms).
2. Verification pass (`lessons.md` #10): web-check the two or three load-bearing claims per
   category and every enumerated set (counts, exhaustiveness, majority view), plus whatever
   the subject's `CLAUDE.md` → Verification requires: only claims a card will carry, at most 3
   searches each (`card-rules.md` → New cards → Source scope). Under `source-only`, anything it turns up that the
   source doesn't contain is not carded: it goes in a read-only "Outside the source (not carded)"
   list in the review-page hand-off message. A source claim it finds wrong keeps the teacher's point unchanged, for the review page
   to ask about; a recognized dispute is "views differ" (`card-rules.md` → New cards → Source wrong).
3. Create `subjects/<subject>/flashcards_<slug>.ts` exporting `<camelCaseSlug>: Card[]`, importing
   `Card` from `engine/types.ts` the way the subject's other topic files do. Its first line is
   `// scope: source-only`.
4. Register it in `subjects/<subject>/topics.ts`: import it and append
   `{ name: '<slug>', cards: <camelCaseSlug>, file: 'flashcards_<slug>.ts' }` to `ALL_TOPICS`
   (add `deck` when it isn't `DEFAULT_DECK`). An unregistered topic is invisible to sync.
5. Write the cards for the whole source under `card-rules.md` → Cards, with the definition cards
   `card-rules.md` → New cards requires (a definition the source lacks is a standard one marked as
   from outside the source), each back ending with its source line and each card setting
   `concept`, `difficulty`, `importance`, `pointKind` and `whyInLesson` (`card-rules.md` → New cards,
   Card order). A point
   in a low-value category goes in `subjects/<subject>/reviews/<slug>-uncarded.json` instead of a
   card (`card-rules.md` → Review once); write that file every time, `[]` when no point
   qualifies. Ids start at
   `<slug>-0001`. Order the array by concept, in the lesson's order of concepts, and within a
   concept easy → hard: its definition, then its rule card, then its application and mixed
   cards (`card-rules.md` → Card order). Keep the easy definition and building-block cards even
   where a hard card contains them: they are warm-ups, and `/sync` adds them first.
   A passage `<slug>_issues.md` flags as `claim` is unverified: verify it before carding it, or
   leave it out.
6. Add the topic's row to `_index.md` (counts, layers, tag root, next id, `last sync` empty).
7. Run `bun engine/lint.ts <subject> <slug>` and `bun engine/check-leaks.ts <subject> <new ids>`.
   Fix every `error` line and judge every leak line (`lessons.md` #22). Pass the `audit` lines
   to `/audit`.
8. Rewrite to `Not carded.` the ending of each `Pending.` claim in `<slug>_issues.md` whose point
   no card and no row of `<slug>-uncarded.json` carries. A claim only an uncarded row carries
   stays `Pending.` until `/review-page` step 5: if the user leaves that row untoggled, it
   becomes `Not carded.`.

## 5. Finish

Print: `> Drafted <N> cards to subjects/<subject>/flashcards_<slug>.ts (categories: <list>).`
Then run `/audit <subject> <slug>`, which opens the review page. Never sync from this skill.
