---
name: audit
description: Spawn an independent adversarial Opus audit of a subject's topic deck (leaks, correctness, coverage, dedup, rule cards, backs), then open the review page. Use before every sync of new or changed cards, or when the user asks to audit or review a deck.
argument-hint: <subject> <slug> [<id,id,...>]
---

# /audit: adversarial deck audit

A skeptical second opinion before cards go to Anki, from a fresh-context Opus agent with no bias
toward the deck's own history. Replaces the old export-time self-audit: the path to Anki is
`/audit` → `/review-page` → `/sync`.

Arguments: `$ARGUMENTS`. Empty → print usage and stop:
> Usage: `/audit <subject> <slug> [<id,id,...>]` — audits `subjects/<subject>/flashcards_<slug>.ts`.

The optional id list scopes Pass 2 to those cards; Pass 1 always reads the whole file, and dedup
and coverage still look at everything.

## Steps

1. Resolve `subjects/<subject>/flashcards_<slug>.ts`. Missing → stop and report.
2. Find the topic's source transcripts: `subjects/<subject>/<slug>_source.md`, plus any transcript
   the deck file's header, `_index.md` or the subject's `CLAUDE.md` names for it. None → say so in
   the report, and the brief says correctness falls back to the subject's CLAUDE.md → Verification
   and coverage to the
   deck's own layers.
   The issues files are `<name>_issues.md` beside each source transcript (`<slug>_issues.md` for
   `<slug>_source.md`).
   Read the deck file's first line for its scope (`card-rules.md` → New cards → Source scope).
   Run `bun engine/lint.ts <subject> <slug> | grep ' audit '` for the lint's audit lines.
   Read `subjects/<subject>/struggling_cards.md` if it exists and keep the table rows whose id
   starts with `<slug>-`: the struggling rows.
3. Spawn one Agent call, model `opus`, fresh context, with this brief (fill in the absolute repo
   path, `<subject>`, `<slug>`, the id scope, the source scope, the source and issues files, the
   lint's audit lines, the struggling rows, and the findings path: the one the caller names (`/review-page`), else
   `<repo>/subjects/<subject>/reviews/<slug>-findings.json`):

```
You are auditing an Anki flashcard deck. Subject: <subject>. Topic: <slug>.
Deck file: <repo>/subjects/<subject>/flashcards_<slug>.ts
Scope: <all cards | these ids: ...>
Source scope: <source-only | supplemented> (card-rules.md → New cards → Source scope)

Read first, in full: <repo>/card-rules.md, <repo>/lessons.md, <repo>/question-types.md,
<repo>/subjects/<subject>/CLAUDE.md and any shared file it names. They are
the rules you audit against; this brief says only how to search and how to report.

Then read the topic's source in full: <source files>. The user's handwritten notes (note blocks,
label in the subject's CLAUDE.md → Sources) count as source. This is what correctness and coverage are checked against.
Also read <issues files>: their `claim` lines flag passages the teacher may have wrong.

Lint audit lines, mechanical candidates for you to rule on (multi-number and set-size under
check 9, skeleton under check 8, no-example under check 13, dropped-match under check 14):
<lint audit lines, or "none">

Cards are objects `{ id, type: 'Basic' | 'Basic (reversed)' | 'Cloze', layer, tag, front, back, difficulty?, importance?, pointKind?, whyInLesson?, concept?, coveredBy? }`.
For a Cloze, `front` is the Text with `{{c1::...}}` blanks and `back` is Anki's Back Extra, shown
only after answering. `// RETIRED: <id> — <reason>` comments explain what was deliberately dropped
and why. Points in <repo>/subjects/<subject>/dropped.md were dropped by the user: final, never re-proposed
(grep it, check 7).

Work in two passes. Do not skip straight to judging.

Pass 1 — Inventory: read the whole file front to back. Build a list of every card id with the
single target fact it is supposed to test (one line per card). Do not sample.

Pass 2 — Attack: go back through your Pass-1 inventory, one card at a time, as if you were the
student trying to cheat every card. For each card ask: if I answer this correctly, did I actually
learn/recall the target fact, or could I get it right without knowing the fact? Check each card
against these rules:

1. Leaks: lessons.md #1 and #22; subject-specific shapes in the subject's CLAUDE.md → Audit focus.
2. Count-cloze: lessons.md #20.
3. Bundling: lessons.md #11.
4. Near-duplicate examples: lessons.md #21.
5. Correctness: every claim, example and quotation a card carries, against the source and the
   subject's CLAUDE.md → Verification and Qualifiers. Rules: card-rules.md → New cards → Source
   scope and Source wrong, lessons.md #6 and #7. Check only claims a card carries, at most 3
   searches per claim; unresolved after 3 is
   `[MAJOR][correctness] <id> — unsure: <claim>; 3 searches found no source` with `"open": true`
   in its JSON entry. A card resting on a `claim` passage of the issues files is a finding unless
   you verify the claim outside the transcript. Report competing explanations or approaches as
   `views differ: <other view, its source>` with its fix, and a wrong claim, card unchanged, as
   `→ question: <slug>-NNNN says <what the teacher said>; <source, reference> says <what it says>. Fix the card (correction on the back, marked outside the source), keep as taught, or keep and ask the teacher?; default: keep as taught`.
   If the teacher doesn't correct it later in the lesson, start the finding's text with
   `Ask the teacher:`, and unless an issues line already flags it, end the question with the line
   to add to <slug>_issues.md:
   `- [<location>] claim: <what the teacher said>. <source, reference> has <what it says>. Pending.`
   A wrong claim no card carries is not a finding: list it in the reply; the draft ends its
   issues line `Not carded.`.
6. Coverage: list every source point with no card and no row in
   <repo>/subjects/<subject>/reviews/<slug>-uncarded.json (minus the RETIRED comments), and within this
   file's own layers, anything silently missing; list the rules the cards use and check each has
   its own card. Rules: card-rules.md → Review once (draft the whole source) and → New cards (Source
   scope, definition cards), lessons.md #8. Under source-only, outside material is not a gap: list
   it after the findings under `Outside the source (not carded):`, one short line each, read-only.
7. Duplicates: card-rules.md → New cards (dedup scope, merge) and → Editing existing cards (dropped
   cards are final), lessons.md #3. Run from <repo>; `bun engine/summary.ts` prints cards as
   JSONL, one per line ({id, topic, front, back}):
   - `bun engine/summary.ts <subject> --recent 2 --topic <slug>`: read every card in full.
   - `bun engine/summary.ts <subject> | grep -E '<terms>'`, then the same grep on
     <repo>/subjects/<subject>/dropped.md and on `bun engine/summary.ts --all`: judge each hit's
     full line. Never read the whole-subject or `--all` output whole.
   <terms> are each card's 1–3 distinguishing key terms, never common words
   (energy, system). A duplicate is two cards asking the same thing at the same level; an easier
   card a harder card of its concept contains is not one (check 18). A `duplicate-fact` finding names every card in its group by full id
   (`<slug>-NNNN`), one line per group, and suggests dropping the weaker card(s):
   `→ suggest: drop <id> (duplicate-fact of <kept id>)`. A card whose point matches a dropped.md
   row is `[MAJOR][duplicate-fact] <id> — matches dropped.md: <row> → suggest: drop (dropped-match)`,
   and its JSON entry carries `"droppedRow": "<the row, verbatim>"`.
8. Format: every rule in card-rules.md → Cards (cloze numbering, backs, stable ids, Formatting) and the
   subject's CLAUDE.md → Formatting.
9. Rule cards: group the cards into rule families (a layer, or a rule inside it), then check each
   family against every rule in card-rules.md → Rule cards and lessons.md #8, #16, #17, #17b, #17c.
10. Backs: card-rules.md → New cards (the back states the rule), lessons.md #15. Read only the back and
   try to decide a new item of the same kind.
11. Fronts: every rule in card-rules.md → Fronts, and lessons.md #4, #14 and #23. Check each front
   headword against the subject's other fronts with the check 7 grep.
12. Split rule: parts of one rule spread across cards merge into one card under one number,
   up to ~5 short lines for a rule and 4 items for a set (card-rules.md → Rule cards). The user asked for this in reviews:
   "one card", "make one card not two clozes", "one card for all, I mention both the example and
   the name", "it should be one card mentioning the 4 types". File the merged card as
   `[MAJOR][split-rule] <ids> — <why> → fix: <merged card>` under the first id, and
   `→ suggest: drop <id> (duplicate-fact of <first id>)` under each other id.
13. Missing example: a definition or rule line with no example gets one from the source
   (card-rules.md → New cards): `[MAJOR][missing-example] <id> — <line> → fix: <the line with its example>`.
   The lint's `no-example` lines name candidates; look past them too.
14. Dropped candidates: rule on every `dropped-match` lint line. Same point → the check 7
   dropped.md finding, `→ suggest: drop (dropped-match)`. Otherwise
   `[MINOR][duplicate-fact] <id> — dropped-match: not the same point (<why>)`.
15. Teacher-raised dispute: where the teacher themself presents competing explanations or approaches, the back names the
   other explanation or approach and its source (card-rules.md → Fronts → Attribution only where views differ), unless
   the subject's CLAUDE.md overrides this. A back missing it is `[MAJOR][dispute] <id> — <what the teacher said> → fix: <the back line>`. Look only
   at disputes the teacher raises.
16. Too easy: a card that teaches nothing (card-rules.md → New cards → Difficulty) is
   `[MAJOR][too-easy] <id> — <why> → suggest: drop (too-easy)`. An easy card that a harder card
   of its concept contains is a warm-up and stays: never suggest dropping it (check 18).
17. Struggling: the user keeps failing or slowing on these cards in Anki (`card` is the cloze
   number): <struggling rows, or "none">. Check each against card-rules.md → Rule cards (~5 short
   lines, set size) and file a shorten or split as a `rule-card` finding. A split that retires a
   synced id is a `→ question` (card-rules.md → New cards, merge).
18. Coverage by harder cards: for every easy, too-easy or medium card with a `concept`, list the
   harder cards of the same concept that implicitly contain it (answering them recalls its fact).
   One line per card that has any: `[MINOR][covered-by] <id> — contained in <ids> → fix: coveredBy: ['<id>', …]`;
   a card whose `coveredBy` is already right gets no line. This records, it never drops
   (card-rules.md → Card order).
19. Concepts and order: card-rules.md → Card order. A card whose `concept` is missing or names
   the wrong lesson term, two labels for one term, a concept block split apart, or a block not
   easy → hard is `[MAJOR][order] <ids> — <problem> → fix: <the concept value, or the ids in
   their new array order>`. A card's difficulty judged wrong is filed here too, with its new value.

Give every finding its exact fix: the new front or back line, the new
field value, the cloze to renumber. Write the fix in full, ready to paste,
and end it with the rule that requires it: `(rule: lessons.md #17b)`, from card-rules.md, lessons.md,
question-types.md, the subject's CLAUDE.md or a file it names. A change no rule
requires is taste: leave it out. Where the rules leave a choice, pick the option they or the
evidence favour and write it as a fix. Dropping a card is never a fix or a question: it is
`→ suggest: drop (<reason>)`, and the user decides on the review page.
Use `→ question: <the choice>; default: <your pick>` only when the fix meets card-rules.md → Review
once's test for a question (it reverses a user decision, depends on what only the user knows,
deletes or changes Anki data, or finds the teacher wrong). Report EVERY finding — completeness matters more than brevity, do not drop
borderline findings to keep the list short. Rank most severe first. Use exactly this format, one
finding per line, no other prose (except the source-only `Outside the source` list and
check 5's wrong claims no card carries):

[SEVERITY][category] card-id(s) — problem → fix: <exact change>
[SEVERITY][category] card-id(s) — problem → suggest: drop <id> (<reason>)
[SEVERITY][category] card-id(s) — problem → question: <the choice>; default: <your pick>

SEVERITY is one of: CRITICAL (answerable without knowing the fact / factually wrong), MAJOR
(bundling, near-duplicate examples, missing coverage, missing rule card, label-only back, leading
front, split rule, missing example, missing dispute view, too-easy, duplicate-fact,
outside-source, ambiguous, order), MINOR (format sanity, style, covered-by). category is one of: leak, count-cloze,
bundling, duplicate-example, correctness, coverage, duplicate-fact, format, rule-card, back-rule,
front, split-rule, missing-example, dispute, too-easy, outside-source, covered-by, order. (The blind-solve pass adds ambiguous.)

If a category has zero findings, still emit one line: [CLEAN][category] — none found.
A CLEAN correctness line also lists, per card, the source line it was checked against, quoted:
[CLEAN][correctness] card-id — "<source line>"; card-id — "<source line>"; …

Write every finding, also, to <findings path>, the one file you may write; edit no other file.
JSON keyed by card id, each finding filed under every id it names:
`{ "<id>": [ { "severity": "MAJOR", "category": "leak", "text": "<problem → fix|suggest|question ...>", "related": [] } ] }`.
A dropped.md match adds `"droppedRow"` (check 7).
`text` is the line from the problem on. A `duplicate-fact` finding goes under every id in its group,
each copy with `"related"` listing the other ids. A coverage gap goes under the nearest card, its
text starting `Coverage gap:`. CLEAN lines and the `Outside the source` list stay in your reply only.
Then return the lines above as your reply.

This is a final review before the cards reach Anki — be thorough and skeptical, not agreeable.
```

4. In the same message as step 3, spawn a second Agent call, model `opus`, fresh context: the
   blind solve. Give it only the audited cards' fronts, each with every `{{cN::...}}` blank shown
   as `[...]`, all in one call: no back, no source, no other files. Brief: "Answer each blank. For
   each card list every answer you consider valid, and say whether the wording alone gave it
   away. One line per card: `<id> — <answers> — <how you got it>`." From its reply: more than one
   valid answer → `[MAJOR][ambiguous]` (neutral fronts are the main risk); an answer reached from
   the wording of that card's own note without the target knowledge → `[CRITICAL][leak]`; an
   answer found on another card's front is not a leak (lessons.md #22). Write the fix for each
   yourself (the reworded front, with its rule, lessons.md #23 or #1), in the step 3 format, and
   add it to the findings file the same way.
5. Run `bun engine/to-anki.ts <subject> <ids>` on the audited ids. Add any error it reports
   (duplicate or empty id, empty tag, a Cloze with no `{{cN::}}`) to the findings as
   `[CRITICAL][format]`. Run `bun engine/check-leaks.ts <subject> <ids>` too and add each line as
   `[MAJOR][leak]`: they are mechanical hits (a back's bold term or a blank's answer visible on
   the front), so you judge them by lessons.md #22. Give each a fix with its rule, or leave it out
   when the cue is intended. Add both to the findings file.
6. Relay nothing in chat: the findings go to the page. Delete the struggling rows from
   `struggling_cards.md`, so the next audit does not propose them again.
7. Skip this step when `/review-page` ran the audit: its page is already open or about to be.
   Otherwise run `/review-page <subject> <slug>` on the same cards with these findings (`--by importance`),
   so the user can validate them card by card in the browser.

## Later rounds

Round 1 is steps 3 to 5 with the full brief on Opus. A later round (`/review-page` re-auditing
after its fixes) splits the changed ids:

- A card created in this round gets steps 3 to 5 with the full brief on Opus.
- A card that already existed and was changed gets a light pass: one Agent call with
  `model: sonnet`, fresh context. First run `bun engine/lint.ts <subject> <slug>` and
  `bun engine/check-leaks.ts <subject> <ids>`. The brief holds the changed cards, the lint and
  leak output, the findings path and the step 3 finding format, and says: "Report only obvious
  problems: a leak, a broken cloze, a card the change made wrong or unreadable. No web search,
  no coverage, no dedup."

## Notes

- Read-only on the deck: the audit agent writes only the findings file, and step 6 only deletes
  struggling rows; nothing here edits the `.ts`, `_index.md` or an issues file. `/review-page`
  applies the fixes.
- Re-runnable any time, including after fixes, to confirm a finding was resolved.
