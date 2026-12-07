---
name: append
description: Add a new layer of cards to an existing topic deck of a subject. Use when the user wants more cards on an existing topic, a new aspect of it, or a newly covered section of its source.
argument-hint: <subject> <slug> <aspect>
---

# /append: add a layer to an existing topic

Arguments: `$ARGUMENTS`. Empty, or `subjects/<subject>/flashcards_<slug>.ts` missing → print usage
and stop:
> Usage: `/append <subject> <slug> <aspect>` · `/new-deck <subject> <topic>` for a new topic.

1. Read `card-rules.md`, `lessons.md`, `question-types.md` and `subjects/<subject>/CLAUDE.md` (unless it is
   already in your context), and any shared file it names.
2. Read the topic's `.ts` and its source transcript. Append reuses the topic's established source
   and categories. If the aspect needs material the source does not cover, take the source as
   `/new-deck` step 3 does (invocation, else `<slug>_source.md`, else ask). The file's first line gives the
   scope (`card-rules.md` → New cards → Source scope); don't re-ask. If the user changes the
   scope, update the line.
3. Place each new card in its concept's block at its easy → hard place, or in a new concept block
   where the lesson's order puts that concept (`card-rules.md` → Card order), under a new `layer`
   value. Array order is the view order and ids stay stable, so inserting mid-file is fine. Never
   rewrite prior cards' `front`/`back`, except to merge what the new source adds to one under its
   id (step 4, `card-rules.md` → New cards); a split that retires a synced id goes to the user as a
   question. Reuse the same entities: new cards describe a new aspect of
   them. Each back ends with its source line (`card-rules.md` → New cards). Each card sets
   `concept` (an existing concept's label verbatim), `difficulty`, judged against the topic's earlier layers, `importance`, `pointKind` and
   `whyInLesson` (`card-rules.md` → New cards → Difficulty, Importance, Why in the lesson). A point
   in a low-value category goes in `reviews/<slug>-uncarded.json` instead of a card
   (`card-rules.md` → Review once); write that file every time, `[]` when no point qualifies.
   A passage `<slug>_issues.md` flags as `claim` is unverified: verify it before carding it, or
   leave it out. A claim checking finds wrong keeps the teacher's point unchanged, for the
   review page to ask about (`card-rules.md` → New cards → Source wrong). Under `source-only`, a card states nothing the source doesn't, except a
   missing definition: write a standard one, marked on the back as from outside the source.
4. Every concept the batch introduces gets a definition card first in its block; check the
   dedup scope first (`card-rules.md` → New cards: `bun engine/summary.ts <subject> --recent 2 --topic <slug>`
   in full, then grep the rest of the subject, `dropped.md` and `--all` with each card's
   distinguishing terms) and reuse an existing one; no card on a `dropped.md` point; an existing card the new source adds to is merged (`card-rules.md` → New cards). A new rule family gets
   its rule card, then application and mixed cards only where the rule alone isn't enough
   (`card-rules.md` → Rule cards).
5. Assign ids from `next id` in `_index.md`, incrementing as you go. Check every id against the
   `// RETIRED:` comments so none is reused.
6. Update the topic's row in `_index.md` (counts, layers, next id). Then run
   `bun engine/lint.ts <subject> <slug>` and `bun engine/check-leaks.ts <subject> <new ids>`: fix
   every `error` line and judge every leak line (`lessons.md` #22). Pass the `audit` lines to
   `/audit`. Rewrite to `Not carded.` the ending of each `Pending.` claim in `<slug>_issues.md`
   whose point no card and no row of `<slug>-uncarded.json` carries.
7. Print: `> Appended <N> cards to subjects/<subject>/flashcards_<slug>.ts (layer: <name>).`
   Then run `/audit <subject> <slug> <new ids>`, which opens the review page. Never sync from
   this skill.
