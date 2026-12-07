# Card rules

Read by drafting, audit and review agents. A subject's `CLAUDE.md` overrides these where they conflict.

## Review once, after the audit

- The user reviews once, on the review page after `/audit`. Nothing before it stops for the user
  except a missing source or a scan PDF's page range. By then every card passes every rule.
- Every fix names the rule that requires it (`card-rules.md`, `lessons.md`, `question-types.md`,
  `subjects/<subject>/CLAUDE.md` or a file it names):
  `<problem>. Fixed: <change> (rule: lessons.md #17b)`. No taste-only rewrites.
- A question reaches the user only when it would reverse a user decision (a `dropped.md` row, a
  stated preference, an earlier verdict), depends on what only the user knows (what the teacher
  meant, which book or pages), deletes or changes Anki data (deleting notes, scheduling,
  renumbering or removing a synced cloze number), or finds the teacher wrong (New cards → Source
  wrong; default: keep as taught). Everything else is decided and applied. A
  question's default is applied before the page is served and reads "Did X because Y. Override?".
- Every card arrives with a suggested `keep` or `drop`, a code from `SUGGESTION_CODES`
  (`engine/types.ts`) and a one-line reason. Keep: fixed and passes every rule (`passes-rules`).
  Drop: `too-easy`, a card that teaches nothing; `duplicate`, the weaker of two cards asking the
  same thing at the same level (the reason names the kept id);
  `dropped-match`, a `dropped.md` pattern; or a `word-meaning`, `anecdote`, `trivia` or `common-term`
  point. An easier card that a harder card of its concept implicitly contains is neither: it stays
  as a warm-up, and the audit lists the harder ids in its `coveredBy` (Card order). Each card needs
  the user's own verdict; a suggestion is accepted with one key (Space).
- Drop has two reasons, saved as `dropReason`: `not-worth` (Drop · not worth: low value for the
  user, the drafting signal; Space on a suggested drop records it) and `known` (Drop · know it: a
  good card that passes the rules, but the user already knows the fact; no rule or drafting signal).
- The user's real job on the page is deciding whether they need each card.

Draft the whole source. Never skip a point because the user might already know it or find it
unimportant: only the user knows that, and they judge it on the review page. What the teacher
says off the lesson's topic is still carded. Every point in the source reaches the review page, as a card or as an
uncarded point. These go as one-line uncarded points, not cards: a too-easy point; a word-meaning
or grammar aside outside a language subject; a teacher's anecdote or class talk; author or book
history; the definition of a common term. Every other point is carded. Each uncarded point is a row in
`subjects/<subject>/reviews/<slug>-uncarded.json`:
`{ "id": "<slug>-u01", "point": "<one line>", "code": "<suggestion code>", "location": "<page or time>" }`.
The user toggles "add" on the page. A point left untoggled is dropped (a `dropped.md` row); a
toggled one gets its card drafted and comes back to the page. Skip only what has no point to
learn (greetings, class admin, audio trouble). After each review,
look at what was dropped (`[not worth]` rows and untagged older ones, never `[known]` or
`[duplicate]`) and propose patterns (in the report, never applied unasked), since one of
them may turn out to be a real rule.

## Cards

A card is a `Card` from `engine/types.ts`:
`{ id, type: 'Basic' | 'Basic (reversed)' | 'Cloze', layer, tag, front, back, difficulty?, importance?, pointKind?, whyInLesson?, concept?, coveredBy? }`.
A topic file exports one `Card[]` and is registered in `subjects/<subject>/topics.ts`
(`ALL_TOPICS`); an unregistered topic is invisible to sync. A topic row may set its own `deck`;
otherwise it goes to `DEFAULT_DECK`. Tags are `<Root>::<Topic>` in PascalCase, with child tags per
layer or sub-layer (`Physics::Thermodynamics::<Layer>`, `History::Treaties::Westphalia::Clauses`); the root is
in the subject's `CLAUDE.md` → Decks and tags. Topic slugs are lowercase ASCII (`thermodynamics`).

For a Cloze card, `front` is the Text and `back` is Anki's Back Extra (`''` when unused, still a
real field).

### Card order

- Every new card sets `concept`: the lesson term it is about, a short label in the subject's
  language (`'entropy'`). A concept is one term plus every card about it: definition, rules, why,
  apply and judge cards. Never sent to Anki, no tag.
- Array order is the view order (the review page follows it): grouped by concept, concepts in the
  lesson's order, each concept's cards contiguous and easy → hard (`too-easy` and `easy`, then
  `medium`, then `hard`), so the user sees whether a hard card implicitly contains the easy ones.
  `bun engine/lint.ts` checks both. Cards with no `concept` (older decks) are exempt.
- Anki insertion order is not the array order: `/sync` adds a topic's new notes by tier across
  all its concepts (easy and too-easy, then medium, then hard, then no difficulty), and within a
  tier round-robin across concepts in a seeded shuffle, so two cards of one concept are not
  adjacent where avoidable (`engine/insert-order.ts`). Topics go in registry order.
- Easy cards are warm-ups and stay even when a harder card of their concept contains them. The
  audit records that in `coveredBy` (the harder ids, review page only); the user retires covered
  easy cards themselves once the hard ones are mature.

### Stable ids

- Every card carries a permanent `id`: `<slug>-NNNN`, zero-padded to 4, monotonic per topic.
  `next id` in `_index.md` is the next free integer; write it back as you assign.
- Ids are never reused or renumbered. Editing `front`/`back` keeps the id.
- Deleting a card retires its id: leave `// RETIRED: <slug>-NNNN — <reason>` near the array.
- Ids are unique across the whole subject, not just the topic. Sync validation enforces this.

### Registry: `subjects/<subject>/_index.md`

One markdown table, one row per topic, updated on every draft, append and sync:

| slug | title | layers | basic | cloze | reversed | tag root | next id | last sync |
|------|-------|--------|-------|-------|----------|----------|---------|-----------|

Counts come from the current `.ts`. `last sync` is the date of the last `/sync` that
touched the topic.

### New cards

- Every new card is a `Cloze`, even one that would be `Basic`. An ordinary card is a question
  card, with `c1` on every blank:
  ```ts
  front: [
    '<question, with task verb and the words>',
    '',
    '{{c1::<answer>}}',
  ].join('\n'),
  back: '<explanation: the rule that produces the answer, if needed>',
  ```
- One number, one fact: Anki makes a separate card per cloze number, so `c2`'s card shows `c1`'s
  answer already revealed. An ordinary card tests one fact, so all its blanks share `c1`; blanks
  that are not one fact go on separate cards or a rule card. Rule cards are the one place that
  numbers blanks on purpose.
- The back states the rule, condition, or reason behind the answer, so a failed card reteaches
  the rule. A back that only restates the answer is a defect. Leave it empty only when the cloze
  text already states the rule. When the answer has an explanation, add it in a few words as a
  reminder, not a lesson.
- A question names the kind of answer it wants, so the learner knows what to recall before
  seeing the back (example: the subject's `CLAUDE.md` → Task verbs).
- Cards from spoken commentary (a recording or a class transcript) quote the teacher's point, not
  the informal or colloquial wording.
- Every concept a deck or batch introduces gets a one-line definition card, in draft and append
  alike, first in its concept's block (it is that block's easy card, and stays). Search for one first (dedup scope, next bullet) and
  reuse an existing definition card instead of adding a second. If the source gives no
  definition, use a standard one and say on the back that it comes from outside the source; under
  `source-only` scope it is listed as a fix in the report, not a question. A definition gives the
  concept's meaning beside its formal definition, with one short example inside the cloze, recalled
  with the definition: an example makes the definition understood rather than memorized, and gives
  the learner something to explain it with later.
- A point already carded in any `subjects/*/flashcards_*.ts`, in any subject (a teacher repeating
  an earlier lesson, or a math rule a physics lesson explains), is not carded again. Check the
  repo only, never the rest of the Anki collection. `bun engine/summary.ts` prints cards as JSONL,
  one per line (`{id, topic, front, back}`); the whole-subject and `--all` forms are only ever
  piped into grep, never read whole, so the check stays fast as subjects grow:

  | Scope | How |
  |---|---|
  | Same subject, last 2 topics | Read every card in full: `bun engine/summary.ts <subject> --recent 2` (add `--topic <slug>` when appending to an older topic) |
  | Same subject, older topics | `bun engine/summary.ts <subject> \| grep -E '<terms>'`; judge each hit's full line |
  | Same subject, `dropped.md` | Grep with the same terms (drops are final in any lesson) |
  | Other subjects | `bun engine/summary.ts --all \| grep -E '<terms>'` |

  The terms are the 1–3 distinguishing key terms that set the new card apart, never common words
  (energy, system). An older repeat worded differently is left for the user on the review page.
- When the new source adds to an existing card (a new case, condition, example or reason), merge
  rather than duplicate. Pick the smallest change that keeps one fact per card: edit the existing
  card under its id; or keep it and add a card for the extra; or, when the merged card would hold
  more than one fact or outgrow its set size, split it into two or more cards. A split that retires
  a synced id loses its review history, so it goes to the user as a question, never applied
  unasked. Editing a card in another subject's file is allowed: name it in the report, since that
  subject then needs `/sync`.
- Every line of a rule card, and every case a card states, carries one short example on the
  front: the user memorizes examples more easily than the bare rule. Keep the base item visible
  as a cue and put the derived form in the same cloze as the answer. Keep it to a few words; when
  the line's case is itself concrete, the example may go on the back. Take examples from the
  source and the user's handwritten notes first. These examples are exempt from "one headword,
  one front", but no application card may use an item a rule card shows as an example.
- Prefer reasoning over lookup for application cards (definition cards stay): a card forces a
  decision, transformation, error correction, comparison, or a "why", not recall of a label or a
  single mechanical step. Recall-only is fine for a genuinely atomic fact. Quiz both the rule
  itself and its application. Keep every card concise.
- **Source scope.** Checking stays on always: web-search any uncertain claim a card will carry
  before writing it, at most 3 searches per claim (the subject's `CLAUDE.md` → Verification names
  what counts as uncertain); unresolved after 3, the card carries an `unsure` finding (an open
  MAJOR finding) for the review page. Fetch quotations, confirm each
  example's category. Checking never adds content to a card; what it finds against the teacher
  follows Source wrong, below. Supplementing (a definition,
  qualifier, attribution, counter-example, missing member or count, alternative view or example
  the source doesn't contain) depends on the topic file's first line, which `/new-deck` sets to
  `source-only` without asking (the user can change it on the review page):
  - `// scope: source-only`: a card states nothing the source doesn't (except a missing
    definition, above, and other views on a disputed point, under Fronts). What checking turns
    up that would be supplementary goes in a read-only
    "Outside the source (not carded)" list in the review-page hand-off message, not a
    question. An addition the user asks for anyway is marked on the card as from outside the
    source. The source's own qualifiers stay (lessons.md #6). The teacher scopes content to
    the students' level (lessons.md #19).
  - `// scope: supplemented`: outside content allowed where useful, marked on the back as from
    outside the source.
- **Source wrong** (user, 2026-11-24). When checking finds the teacher wrong:
  - Evidence first. Calling a claim wrong names the contradicting source with an exact reference
    (book with volume and page, a primary document with its archive reference, a standard's
    clause number, or a URL), quoted briefly. With no such source it is not wrong: at most an
    `unsure` flag.
  - A dispute is not an error. First check whether the point has competing explanations or
    approaches. If it does, the finding reads "views differ" with the sources, the teacher's view
    stays the deck's answer, and the card follows Fronts → Attribution only where views differ.
    Only a claim against a clear fact is wrong: a misquoted text, a quotation's wrong
    wording or location, a wrong attribution, date or name, a position nobody in the field holds.
  - Never fixed unasked. The card keeps the teacher's point unchanged, and the finding reaches
    the user on that card as a question (Review once): what the teacher says, what the other
    source says, and the choice: fix the card (correction on the back, marked from outside the
    source), keep it as taught, or keep it and ask the teacher. Default: keep as taught, no
    change.
  - A wrong claim the teacher doesn't correct later in the same lesson ends its `claim` line in
    `<slug>_issues.md` with its contradicting source and `Pending.` when it is found. The user's
    choice on the card then rewrites the ending: `Ask the teacher.` (written only on that pick),
    `Kept as taught.` or `Fixed on the card.`. A wrong claim on a point no card carries is not
    asked: the draft (`/new-deck`, `/append`) ends its line `Not carded.` (user, 2026-11-25). A dispute never ends with any of these.
    `grep -h 'Ask the teacher' subjects/<subject>/*_issues.md` lists what the user will raise with
    the teacher; `grep -h 'Pending.' subjects/<subject>/*_issues.md` lists what waits for the user's
    choice. Report both lists, "Ask the teacher" and "Pending", in the review page hand-off, and
    the "Ask the teacher" list on the review page.
- The back's last line is the source location: short source name plus page, slide or timestamp,
  plain, no bold (format in the subject's `CLAUDE.md` → Formatting). Applies to new cards and cards edited anyway, not as a
  retrofit.
- **Difficulty.** Every new or rewritten card sets `difficulty`, an estimate that orders cards
  within their concept and the Anki insertion order (Card order) and never reaches Anki. It is relative: judge it against what a learner at this
  point already knows (the deck's earlier layers and the source so far), not in absolute terms.
  A sorting aid, not a verdict: no rating is better or worse. A rule card is rated as a
  whole, by its hardest line. Not a retrofit.
  - `too-easy`: the answer is stated plainly in the source or is common knowledge for this
    learner, with no decision or transformation (`lessons.md` #2). A candidate to drop only when
    it teaches nothing; a warm-up for a harder card of its concept stays.
  - `easy`: direct recall of one fact, definition or rule line.
  - `medium`: apply one rule to a new item, or recall a rule with its condition.
  - `hard`: choose between rules, an exception, multi-step, error correction with its reason, or
    synthesis across a family.
- **Importance.** Every new or rewritten card sets `importance`: `core` (the lesson's central
  point: what the source states as its rule or conclusion, what the teacher stresses or repeats,
  what later material builds on) or `good-to-know` (what the source mentions only in passing: a side
  detail, digression, aside or opinion). It answers only "is this central to the lesson?", judged from
  the source and the goal in `subjects/<subject>/CLAUDE.md`. Sorting aid only, never reaches Anki; not a verdict, not a retrofit.
- **Why in the lesson.** Every new or rewritten card sets `whyInLesson` and `pointKind`, shown on
  the review page as one line and never sent to Anki. `whyInLesson` says in a few words why the
  point is in the lesson: "the textbook's own rule", "the teacher repeated it twice", "a side remark at
  41:20". It is the reason behind `importance`. `pointKind` is one of `rule`, `condition`,
  `definition`, `justification`, `dispute`, `fact`, `word-meaning`, `anecdote`, `trivia`. Two cards with the same
  point are duplicates (`lessons.md` #3). Not a retrofit. Examples: the subject's `CLAUDE.md` → Card examples
  (`subjects/example/CLAUDE.md`).

### Rule cards

A family's major rule lives on one long Cloze card that states the whole rule (every item, every
combination; a rule with its own set of conditions gets its own card, see below), so related facts are learned together. Keep the contrast on the card: it
is what makes the rule stick.

- Each distinct fact gets its own cloze number (`c1`, `c2`, …): parts that stand apart, such as
  the sides of a contrast or unrelated cases. A card hides only the part to memorize and the rest
  stays visible as context.
- One enumerated set recalled as a whole (the conditions of a rule, the members of a group) is
  one fact: the whole set goes under one number, even when written across several lines. Split
  across numbers, each card shows the other members and the hidden one is found by elimination.
  A set's card holds the set and its visible heading; the rule the set belongs to (or a
  definition) goes on its own card (`lessons.md` #17b).
- One rule whose parts depend on each other (the rule, when it holds, its exception, what to
  do about it) is one fact: all its lines go under one number and are recalled whole, so the
  learner practices producing the rule, not filling one gap with the rest in view. The question
  names what to give (example: the subject's `CLAUDE.md` → Card examples). Up to ~5 short lines; longer,
  split into named sub-blocks, one number each, each recalled whole. A separate card on one of
  its lines is a duplicate unless it adds a case or consequence the rule card doesn't show; a
  bare "why" goes on the rule card's back (`lessons.md` #17c).
- Set size: a set recalled whole holds at most 4 items; above 4, split it into named sub-groups,
  one number each, each recalled whole. Larger sets are hard to recall whole
  (Wozniak's rule on sets, https://www.supermemo.com/en/blog/twenty-rules-of-formulating-knowledge).
- Adding to a synced rule card: append the new line with a new number. Never renumber or remove a
  number: each number is its own Anki card, so renumbering moves review history to a different
  line, and dropping the highest number leaves an empty card.
- Headings, counts and frame words stay visible as cues. Hide a frame word only if no other line
  tests it.
- Never hide two things on one card that give each other away. Keep the cue, hide the target.
- Each line carries one example on the front (see New cards).
- Supporting facts that aren't the target (conditions, sources) go on the back.
- Application cards are optional. Add them only where the rule alone isn't enough.
- Applies to new rule cards and rule cards the user flags, not as a retrofit.
- Grouping mistakes: `lessons.md` #17. Examples: the subject's `CLAUDE.md` → Card examples.

### Fronts

- **Self-contained (mandatory).** Every front states the task explicitly; the user must know what
  to do. Never make a bare word or form the whole prompt; frame it with a task verb. So
  `Basic (reversed)` is unsuitable for bare-form cues: its reverse side has no room for an
  instruction. On existing cards, `Basic (reversed)` is right only when both directions are a
  genuine test.
- **Neutral (mandatory).** The front carries the words and a neutral task verb; the rule lives on
  the back. The learner chooses the rule, and failing a card then relearning it from the back is
  the intended path. So the front states no analysis, names no process, glosses no meaning
  category, and never says two items differ or one is an exception. Examples: the subject's `CLAUDE.md` → Card examples.
- **Concise questions, complete answers.** A front with several parts gives the case once, then one
  short question or label per line, each followed by its own blank: never a first line that lists
  every question with the answers stacked below it (`Why do some accept 1648? {{c1::…}}`, not `What
  are the views, the reason for each, and which is right?` then three blanks). Cut the scaffolding (restated questions,
  attribution that only pins down the answer, long case descriptions), never the answer's substance: each answer stays a full
  short sentence with its reason or condition. Parenthetical glosses and examples the line still
  makes sense without go on the back (user, 2026-11-21).
  Example (`treaties-0013`). Before: a front listing every question, then the answers:
  ```
  What are the views when one chronicle dates the treaty to 1648 and another to 1649? Which is right?
  e.g. the archive copy is dated 1648, the printed edition 1649.
  Those who accept 1648: {{c1::take the signing date as binding}}
  ```
  After: the case once, then one short question per line, each answer a full sentence:
  ```
  One chronicle dates the treaty to 1648, another to 1649.
  Why do some accept 1648? {{c1::It is the signing date, and signing bound the parties}}
  Why do some accept 1649? {{c2::It is the ratification date, and only ratification put it in force}}
  ```
- **Mixed cards.** Optional. A rule family with application cards may end with a mixed card: up
  to 4 fresh items, each needing a different rule, under one task verb, on disjoint items. Atomic cards teach a rule; mixed cards
  train choosing it. Every item stays on `c1` on purpose, graded as a unit: the card trains
  choosing between rules on one screen. Not bundling (`lessons.md` #11); never split its numbers.
- **One headword, one front.** A headword appears in the visible front of at most one card across
  the subject (inside a cloze blank does not count), so answers come from the rule, never from
  recognizing the card.
- **Attribution only where views differ.** A front names the teacher ("according to the
  teacher", "in the teacher's approach") only on a point where the views differ; elsewhere the teacher's statement is the deck's
  statement. On such a point the back may give up to two other explanations or approaches, each with its source,
  marked as from outside the source. Never attribute to pin down the expected answer
  ("as the teacher explained", "that the teacher listed"): name the count or kind of answer instead
  ("Give the two causes", "Give the four methods"), or describe the act itself ("What is done when
  a reaction stalls").
  An audit finding that adds such attribution is a defect.

### Formatting

- `**bold**` for headwords, emphasis and must-recall terms; sync converts it to `<b>`. Never
  write `<b>` in a `.ts`.
- On any answer longer than one line, bold the terms the learner must recall; the card passes
  when those were recalled, the plain words being context.
- A `front`/`back` with more than one clause is an array joined with `.join('\n')` (line breaks
  become `<br>`), not one run-on string or a markdown list.
- No literal tabs in a field.
- Subject formatting (punctuation, quotes, script) is in the subject's `CLAUDE.md` and the files it
  names.

## Editing existing cards

- Changing a card's `type` is an edit under the same id: sync converts the note with AnkiConnect
  `updateNoteModel` (`/sync` step 4), keeping its review history. Confirm the dry-run plan lists
  every type change you made (`lessons.md` #13).
- Removing or merging a card drops it from the files only; the note stays in Anki until the user
  deletes it there or names it for deletion during `/sync` (`deleteNotes`). Name every removed id
  in your report.
- **Dropped cards are final.** A card the user drops (on a review page, or by
  deleting it in Anki) gets a row in `subjects/<subject>/dropped.md` in the same turn: date,
  topic, the point it tested, its question line, the user's comment led by `[known]` or `[not worth]`
  (the drop's reason; an untoggled uncarded point is `[not worth]`, a duplicate-panel drop
  `[duplicate]`; a merge adds no row). Drafting skips the point either way. A card with an id also
  retires the id. `/new-deck`, `/append` and `/audit` grep it (New cards → dedup scope) and propose no
  card on a listed point, whichever lesson repeats it: teachers repeat earlier material. Only the user lifts
  a drop. Every subject has the file, empty or not. An example in the subject's `CLAUDE.md` or `lessons.md`
  that quotes a dropped card is replaced with a kept card in the same turn.
- `id` and `tag` reach Anki (`id::<id>` tag and the note tag), so keep them. `layer` groups cards
  in the files.
- After a bulk edit, prove the card skeleton held. This must print nothing except lines for cards
  you removed on purpose (or changed type on purpose):
  `diff <(git show HEAD:<file> | grep -oE "(id|type|tag): '[^']*'") <(grep -oE "(id|type|tag): '[^']*'" <file>)`
