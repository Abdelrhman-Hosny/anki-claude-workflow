---
name: teach-back
description: Open-ended teach-back session on a synced topic. You explain it from memory, prompt by prompt, and get a gap report graded against the topic's own cards.
disable-model-invocation: true
argument-hint: [<subject> [<slug>]]
---

# /teach-back: teach the topic from memory, find the gaps

Anki tests the cards one fact at a time. A teach-back tests whether the user can rebuild the
lesson: say what a rule is, when it holds, why, and how it differs from its neighbour, in
their own words with no card in view. The cards are the answer key, so every gap maps to a card
id and nothing is graded against material the user never approved.

Arguments: `$ARGUMENTS`. A subject with no card files is out of scope.

## 1. Pick the topic

- `<subject> <slug>` given: use it.
- Otherwise read `subjects/<subject>/_index.md` (every subject with card files when none is given)
  and `subjects/<subject>/teach_back.md` when it exists. Eligible topics have a `last sync` at
  least 7 days old. Take, in order: a topic never taught back, oldest `last sync` first; then a
  topic whose last teach-back is 30+ days old. `last sync` moves when any card is edited, so it
  only approximates when the lesson was learned; the user can name a topic instead.
- Say which topic you picked and why in one line, then go on. When nothing is eligible, say so
  and offer the topic with the oldest `last sync`.

## 2. Build the prompts (before showing any)

Read the topic's `flashcards_<slug>.ts` in full and the subject's `CLAUDE.md` (language, task
verbs, goal). Skip retired ids.

Cluster the cards by concept: a rule card with the definition it depends on, the cases that
apply it, and its "why" card form one cluster. Card type tags (`::Definitions`, `::RuleCards`)
sort by format, not concept, so cluster by content: by the cards' `concept` field where they
have one (`card-rules.md` → Card order), else by reading them. Pick 4 clusters, `core` cards first, and write
one prompt per cluster:

| Kind | Shape | Use for |
|---|---|---|
| explain | Explain X to a beginner: what it is, when it applies, what it rests on. | a definition or rule with its conditions |
| why | Why does this condition or rule exist? What would go wrong without it? | a cluster with a reason on its backs |
| contrast | What separates A from B? Give the deciding factor and one example of each. | two concepts that blur; B may come from an earlier topic of the same subject |
| case | A fresh scenario: what is the outcome, and which rule decides it? | rule cards with cases; never reuse a scenario or example from a card |

Mix the kinds across the session. Each prompt is **bounded**: one concept, the frame it should
cover in view, and a size limit (about 5 sentences, or 1–2 minutes spoken). Write it in the
cards' language with the subject's task verbs. The prompt carries no answer words: no term,
condition or example from the checklist that the user should produce (`lessons.md` #1).

Behind each prompt, write its **checklist**: the 2–5 points a full answer gives, each one a
card's answer (its cloze content plus the rule on its back), each tagged with its card id. Keep
the checklists hidden until the user answers.

Done when 4 prompts each have a checklist whose every point names a card id.

## 3. Run the session

One prompt at a time. Show the prompt, then wait for the answer. The user types it, or gives a
recording path: transcribe it with `engine/transcribe.sh <scratchpad>/teach_back_<n> <audio>`
and grade the `_transcript.md` it writes (Scribe bills each run; send each recording once).

When the user says they don't remember, give one cue from the frame (a heading, never a
checklist answer) and grade what follows; the cued point still counts as missed.

Grade each answer against its checklist only:

- `hit`: the point is there, in any wording or order.
- `partial`: the point is there without its condition, reason or exception.
- `missed`: absent.
- `wrong`: contradicts the card. Quote what the user said and the card's answer.

Something the user says that no checklist point covers is not wrong by default. Check it in
`subjects/<subject>/<slug>_source.md`: the source supports it → note it as fine; the source
contradicts it → `wrong`, quoting the source with its location; the source is silent → note it
as unchecked, never graded.

After each answer, show its grades, then the full card text (front answer and back) for every
point not graded `hit`, then the next prompt. The user can stop at any point; grade what was
answered.

## 4. Gap report and log

End with the report:

- Score per prompt (`hits/points`).
- Missed and partial points, by card id, with one line each on what was missing.
- Wrong points, each with the card or source that corrects it.
- Repeat gaps: a card id missed or wrong in this session and in an earlier row of
  `teach_back.md`. Anki may pass the card while the teach-back keeps missing it, which points to
  the card's design; suggest `/audit <subject> <slug> <ids>` for them, without running it.

Append one row to `subjects/<subject>/teach_back.md`, creating it with this header when absent:

| date | slug | prompts | score | missed | wrong |
|------|------|---------|-------|--------|-------|

`prompts` lists the kinds (`explain, why, contrast(kinematics), case`); `score` is total
`hits/points`; `missed` and `wrong` list card ids, `partial` counting as missed.

The session changes no card file and nothing in Anki.
