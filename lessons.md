# Card-design lessons (anti-patterns to check on every new deck)

Accumulated on the first decks; the principles hold for any subject, and the cases stay as the
evidence. Check every new card batch against these before the audit.

## 1. Answer leaks
Any text the learner sees before answering can hand over the answer. Three shapes, one bug.

- **Outside the blank.** An example placed outside `{{c1::...}}` can show the transformation
  being tested. Fold the example, and any parenthetical justification, into the blank.
  Example: `Regular verbs form the past with {{c1::-ed}}, e.g. walked.` leaks, because *walked*
  shows the ending. Fixed: `Regular verbs form the past of (walk) with {{c1::-ed, giving
  walked}}.` Same for `{{c1::irregular}} (not "goed")` → `{{c1::irregular (not "goed")}}`.
- **The gloss.** A gloss can contain the answer. Example: a card asked for the noun of *decide*
  and glossed it "make a decision", the answer sitting in the prompt. Changed to "choose".
- **The framing verb.** A task verb that announces the rule is overridden gives away the
  decision the card exists to test. Use a neutral "state the rule". Example: "and explain why it
  breaks the pattern" → "and state the rule". Same for naming the category the answer turns on
  ("why is **sound** not measured in one unit").
- Two mechanical checks per finished layer. Is there ANY text outside `{{c1::}}` that names or
  demonstrates the hidden answer? And after normalizing spelling variants (case, accents and
  other diacritics), does any bolded term in the back appear in the front?
  `bun engine/check-leaks.ts <subject> <ids>` runs both.

## 2. Too easy / naive recall
Don't create a card just because a fact exists. Test something that requires reasoning, not
restating an obvious definition.

- Bad: a single obvious fact with no transformation ("What does a thermometer measure?").
- Good: test the EXCEPTION rather than the obvious case (water's density peaks at 4 °C, not at
  freezing), forcing the learner to reason about context instead of reciting a definition.
- When a subtopic's "obvious" cards get dropped for being too easy, don't backfill with more
  obvious cards of the same shape. Either find the genuine subtlety in the source, or leave the
  subtopic thin.
- Draft review is not the only place this gets caught. The 7 cards in the 2026-07-23 deletions
  log had all been drafted, exported, and studied before the user deleted them in Anki. If a card
  starts feeling like pure lookup, drop it even after it's live.

## 3. Redundant question-type duplication
Don't create 2+ cards of the SAME question type testing the SAME distinction within one
subtopic. Pick the best one, or at most 2 genuinely different variants, and cut the rest.

- Example: a topic had two error-correction cards both re-proving "a heavier object does not fall
  faster". Kept one. A flagship diagnose-pair card already covered the ground better.
- The same entity across layers is expected, not a duplicate: a duplicate tests the same fact.

## 4. Vague / non-self-contained front
Every front must state the task explicitly. A bare word with no instruction forces the learner to
guess what's being asked.

- Bad: front is just `mitochondria`. Good: `State the function of the **mitochondria** and the
  molecule it produces.`

## 5. Coverage means one real example per category
When a subtopic has an enumerable set of categories, draft at minimum one classify card PER
category with a distinct item from the source, rather than 2-3 examples covering a fraction of the
set. Then layer distinguishing, error, and definition cards on top of that base. (Example: a
classification topic with 9 classes gets at least 9 classify cards.)

## 6. Don't flatten a qualified claim
A card that drops the qualifier reads as a derivation from first principles and will contradict
the learner when they meet the real picture in a lecture. Three qualifiers get dropped most often:

- **Whose view.** A claim the source attributes to a particular source or approach keeps the attribution
  and its conditions. The teacher's own view is named only where views differ (`card-rules.md` →
  Fronts).
- **Regular, irregular or rare; typical case or edge case.** An enumeration whose members
  are not all of the same standing marks each one.
- **Always or usually.** A general rule with exceptions needs its counter-example searched for
  before shipping and put in the card.
- Triggers: any back containing "because / originally / always / never" on a point the source
  states without attribution, and any enumeration where a member might be irregular, an edge case
  or rare. Mark it in the same line. Carry conditions too, since "X is true" and "X is true when
  Y" are different cards.
- A subject's recurring qualifiers and their trigger words go in `subjects/<subject>/CLAUDE.md`
  → Qualifiers.
- Under `source-only` scope (lesson #19). Rule: `card-rules.md` → New cards → Source scope.

## 7. Verify every example and every quotation
An example of the wrong category teaches the rule wrong and is invisible on read-back, because
the sentence still parses.

- State each example's category independently and confirm it matches the category the card
  places it in. Popular secondary sources repeat wrong examples.
- Never quote a primary text from memory and never cite a reference without fetching it. Put the
  reference in the body so the learner can check it, with the quotation verbatim. Verify the
  number too: secondary sources disagree on references, and only fetching settles it. A wrong
  reference in a card studied 50 times is a memorized error.
- If no verifiable example exists, use a plain non-quoted one rather than a famous-sounding
  wrong one.
- The subject's own cases go in `subjects/<subject>/CLAUDE.md` → Verification, with the
  citation format for its primary texts.
- When checking finds the source wrong: `card-rules.md` → New cards → Source wrong.

## 8. Application cards whose underlying rule is never carded
A deck can drill a transformation heavily and never state the rule that makes it work. The
learner passes the drills and fails any question phrased as "why" or "what is the rule".

- Example: a mechanics topic had five cards applying conservation of momentum and zero stating
  when momentum is conserved (no net external force), zero on the sign convention, zero on what
  counts as a closed system. All presupposed, none stated. Filled later as new ids.
- Audit prompt for every finished layer: list the rules the cards *use*, then check each has its
  own card. A rule that appears only inside a back as justification isn't carded.

## 9. Terminology the learner already knows in another sense
If a source term has a second common meaning, don't silently adopt the source's sense. Add a card
that names both and says which one this topic means.

- Real signal (2026-08-07): the user hit "work" in the physics sense (force × distance) while
  knowing it in the everyday sense. Fixed by renaming the term on the card and adding a card on
  the ambiguity.
- The disambiguation card is usually better than either sense alone, because it has a built-in
  reasoning step ("which one is meant here, and why").
- Under `source-only` (lesson #19) the card is supplementing when the source never mentions the
  other sense. Rule: `card-rules.md` → New cards → Source scope.

## 10. Verify against outside sources while drafting, not after
Lessons #6 through #9 were all found by a post-hoc web audit of a finished 37-card deck. Every
one was cheaper to catch before ids were assigned.

- Fold a source-verification pass into drafting, before ids are assigned (`/new-deck` step 4).
  Web-check the two or three load-bearing claims per category and any enumerated set.
- Especially check counts (are there really 27 of them?), exhaustiveness (are edge cases
  missing?), and whether the source's phrasing is the majority view.
- Under `source-only` scope (lesson #19). Rule: `card-rules.md` → New cards → Source scope.

## 11. One blank swallowing a list: a Cloze written as a lazy Basic
Writing `{{c1::...}}` around a whole answer is the fastest way to make a card, so it happens
whenever the alternative is phrasing a question. It is fine when the blank holds one fact. It
breaks when the blank holds a list. Anki has no partial credit, so N-facts-in-one-blank can never
be graded right, the learner presses Again forever, and the only way to pass is to memorize the
sentence.

- Example: one card hid six reaction types behind a single `c1`. Split into six atomic cards.
  Reusing the old id for the rewritten parent was a second mistake, see lesson #13.
- The tell is inside the blank. A `·` or a comma between items means it is N cards wearing one
  coat. Several blanks under one cloze number that are not one fact are the same problem: Anki
  grades them as a unit. Exception: an enumerated set recalled as a whole (lesson #17b) or one
  rule whose parts depend on each other (#17c) stays under one number; never split it.
- Low-effort fix that keeps the habit: duplicate the sentence and move the blank, one item per
  copy. No question prose needed.
- A cloze-as-Basic also loses the instruction a Basic front carries. If the stem does not say
  what to produce, add the task words.
- Audit check: flag any Cloze where the hidden text is a majority of the card, where one blank
  exceeds ~120 characters, or where a blank holds a separator. Rule cards that give one number per
  fact, set or rule are exempt (rule: `card-rules.md` → Rule cards; see lessons #17, #17b, #17c), and so are mixed
  cards (rule: `card-rules.md` → Fronts → Mixed cards).

## 12. Tier synthesis behind the atomic cards, on disjoint examples
A card that drills a whole topic at once is a good card *after* the pieces are mastered and a
wall before it. Shipped in one undifferentiated layer, synthesis cards come up before the learner
can answer them, and rote sets in.

- Real signal (2026-09-17): the user reported a layer was making them "memorize the specific
  examples and not the entire thing". Five big cards were doing all the work and no card stated a
  single rule on its own.
- Fix: keep the big cards. Add the atomic tier under them, move the big ones to their own `layer`
  and a child tag (`…::Kinematics::Synthesis`) so they can be suspended until their children mature.
  Retiring them instead throws away their review history and the only cards that test
  integration.
- The parent must not reuse its children's examples, or answering it is just reciting them in
  order, testing sequence memory instead of integration. The atomic card, its parallels, and the
  parent need three disjoint example sets: an atomic card drills a falling stone with a dropped
  ball as its parallel, so the parent uses a thrown ball.
- Corollary for the atomic card: drill an item the subject has not used and keep the source's
  canonical example in the back as a parallel, so it confirms an answer the learner already
  committed to instead of being the thing recalled.
- Since 2026-12-04 the tiers are built in: each card's `concept` and `difficulty` group it with
  its atomic siblings, easy → hard, and `/sync` adds new notes easy tier first across concepts
  (`card-rules.md` → Card order), so synthesis cards reach Anki after their pieces. The easy
  cards stay as warm-ups; the audit lists the hard card that contains each in `coveredBy`, and
  the user retires covered easy cards once the hard ones mature.

## 13. Changing a card's `type`: let sync convert the note, and check the plan lists it
History: the retired TSV import silently skipped a row whose note type changed, so one card's
Cloze → Basic rewrite never reached Anki and was reissued under a new id.

- Rule: `card-rules.md` → Editing existing cards. That failure was silent, so a type change missing
  from the dry-run plan, or one you didn't make, stops the sync until explained.

## 14. Memorized cards, unlearned rules
A 2026-09 rework of two topics came from one complaint: "I memorized without learning." Three
causes, all fixed the same way.

- **The front asked for an item the learner already knew.** A question answered by general
  knowledge leaves the rule on the back unread ("What is the past tense of *go*?"). Ask for the
  reason, or use an item whose form the learner cannot know without the rule.
- **The front picked the rule.** A front that names which rule applies, or that there is an
  override, is blocked practice: no card ever asks which rule applies, the only question a real
  problem asks ("By the regular rule, what is the past of *catch*, and why is it irregular?").
  Fronts now carry only the item and a neutral task verb, and a family may end with a mixed card
  on fresh items. See Fronts → Neutral and Mixed cards in `card-rules.md`.
- **One example per rule, and the same words across cards.** A single fixed example becomes a
  memorized pair after a few reviews (one example sat on five fronts). Mixed cards vary the
  instance; each headword now sits on one front.

The learner's own loop: fail the card, press **Again**, read the rule on the back, repeat until the
rule sticks. Never Hard on a fail: Anki's manual makes Hard a passing grade, and under FSRS it
grows the interval, so the failed rule returns too late (https://docs.ankiweb.net/deck-options.html).
A front that saves them the failure also saves them the learning.

## 15. A back that only restates the answer
A failed card is where the rule gets relearned. If the back holds only the answer, the learner
reads it, memorizes it, and the rule never shows up.

- Example: a batch of grammar cards drafted 2026-10-02 were `Basic` with answer-only backs.
  Reviewing them trained answer recall, not the rule. Bad back: `went`. Good back: `went: "go" is
  irregular; its past tense comes from a different verb, so the -ed rule does not apply.`
- Rule: `card-rules.md` → New cards.

## 16. Every rule family keeps its rule card
Application cards train choosing a rule. They cannot teach a rule no card states. A family with
only application cards leaves the learner holding labels and no way to decide a new item.

- Rule: `card-rules.md` → Rule cards. Example: for the gas laws the rule card holds every law and
  which quantity each one holds constant.
- An audit that converts recall cards into application cards must keep or add the family's rule
  card. A 2026-10 audit rewrote six recall cards into application cards and retired one, which
  deleted four rule cards. Restored as new ids.
- Naming a label on a back is not the rule. The back gives the condition that triggers it, so the
  learner can decide a new item. Not "isothermal" but "temperature held fixed → pV constant →
  Boyle's law".
- A rule card is recall by design, not the naive recall of lesson #2: never rewrite it into an
  application card.
- One cloze number per fact (2026-10-13).
- Application and mixed cards are optional (rule: `card-rules.md` → Rule cards). The 2026-10-13 sync
  retired most application cards the user deleted in Anki; an audit must not re-add them.

## 17. Group a rule card's cloze numbers by fact
A 2026-10 rework split three rule cards from one swallowed `c1` into one number per fact. The
first drafts grouped badly (rule: `card-rules.md` → Rule cards):

- One number spread across words from several lines (frame words in `c1`, lists elsewhere) read
  as random.
- A line hid "acid **or** base" right after `c1` had tested "acid **and** base"; the contrast word
  is the cue and should have stayed visible.
- Hiding both a cause and its trigger words left nothing to recall from.
- The question line must name the topic.

## 17b. One set, one number
A 2026-11 preview put a law's statement on `c1` and split its five conditions across `c2`–`c5`
(three on one number, one each on the others). Each card showed the other conditions, so the
hidden one came by elimination, and the statement rode along as an unrelated fact. The user: the
conditions must be retrieved together. Fix: the statement on its own card; the conditions under one
number, or, with more than 4 as here, in named sub-groups of up to 4, one number each, each
recalled whole (rule: `card-rules.md` → Rule cards, set size).

## 17c. One rule, one number
A 2026-11 preview gave a lab-safety procedure four numbers: the rule, when it applies, its
exception, and the follow-up step. Each card showed the other three lines, so the learner filled
one gap in a procedure already in view and never produced it whole, which is what using it takes.
The user asked for a single number, with the question naming what to give and the practical advice
(neutralize before disposal) as a recalled line, not a back note. Fix: one number, up to ~5 lines,
with the reason for the exception on the back. The user then dropped, as already included, a "why"
card for that exception and two scenarios that only applied lines of the rule card. The scenarios
kept add what the rule card lacks (rule: `card-rules.md` → Rule cards).

## 18. Check a deletion list before trusting it
From the 2026-09-18 reverse sync (retired export-file sync): a sync
run against a stale Anki export read 18 not-yet-imported cards as mobile deletions and 6 reworked
cards as mobile edits. Confirming would have wiped the rework, and the 25% safety threshold did
not fire at 7%.

- Reading live Anki instead of an export file removes the stale-export cause, but the habit
  stays: before confirming a plan, check every listed mobile deletion and mobile edit is
  plausible. A card drafted since the last sync must show as new, never as deleted.
- Formatting noise hides real findings: sources once stored bold as literal `<b>` while the sync
  decoded Anki's `<b>` back to `**`, producing 94 phantom edits per run that hid the one real
  finding. Sources use `**` throughout.

## 19. Outside material is optional: the teacher scoped the source
Drafting used to pull in standard definitions, academic qualifiers, counter-examples and missing
set members from outside the source. The user decided (2026-11-16) this must be asked per topic:
the teacher often leaves that material out on purpose because it is above the students' level at
this stage, and adding it made cards harder and off-curriculum.

- Rule: `card-rules.md` → New cards → Source scope. `/new-deck` writes it (`source-only` by default); `/append` and `/audit` read it.

## 20. A blanked count the front lets you count
A blank that hides a number the learner can count from a list visible on the same card tests
counting, not recall. Keep the count visible as a cue and hide the list, one set under one number
(lesson #17b; `card-rules.md` → Rule cards), or drop the count from the card.

## 21. Near-duplicate examples
Two examples for the same fact that swap one word in an identical template train the template,
not the rule: after a few reviews the learner answers from the shared frame. Vary the structure
between examples, or keep one. Same cause as lessons #12 and #14.

## 22. A leak is only what is on screen
Lesson #1's leaks are judged on what the learner sees while answering one card, which is its own
note.

- On screen: the front, the text of the note's other cloze numbers (Anki hides only the number
  under test, so a line pointing at a sibling number's example hands it over), and for a
  reversed card the other side. A reversed card whose front already encodes the back is a leak.
- Not on screen: another note. Its front hinting at this card's answer is not a leak, since Anki
  never shows the two together.
- A rule card's intended visible cue (heading, count, frame word, base item; `card-rules.md` → Rule
  cards) is not a leak, even when `engine/check-leaks.ts` flags it.

## 23. One front, one answer
A neutral front (`card-rules.md` → Fronts) can admit more than one valid answer. Then a learner who
recalls a different correct answer grades the card a fail, or passes it without the target fact.
Name the kind of answer the front wants (`card-rules.md` → New cards) until only the target fits,
without naming the rule. `/audit`'s blind solve checks this: it answers each front with the blanks
hidden and no back.
