---
name: review-page
description: Apply the /audit fixes, then open an HTML review page of a subject's cards, each with its findings and a suggested Keep or Drop, so the user decides card by card (Keep, Fix, Drop, Comment), then apply the verdicts. Use after /audit, or when the user wants to review cards in the browser.
argument-hint: <subject> <slug> [new | <id,id,...>]
---

# /review-page: validate the audit in the browser

The user checks the audit here; the audit itself is `/audit`. This skill applies every fix
before the page is served, so each card reaches the user in its final state with its findings and
a suggested verdict, served by `engine/review.ts`. The user's job is mainly Keep or Drop; they can
also mark Fix with a comment, or Comment to ask or remark without deciding.

Arguments: `$ARGUMENTS`. The deck is `subjects/<subject>/flashcards_<slug>.ts`. Scope defaults to
`new`: the ids added since `sync/<subject>` (including cards already committed as skipped):
`bun engine/changed-cards.ts <subject> | awk -v p="<slug>-" '$2=="added" && index($1,p)==1 {print $1}' | paste -sd, -`
An explicit id list replaces the default.

Read `card-rules.md`, `lessons.md` and `subjects/<subject>/CLAUDE.md` (unless it is already in your context)
before step 1.

## Steps

The page's inputs live in `subjects/<subject>/reviews/`, named after the first slug on the page:
`<slug>-findings.json`, `<slug>-questions.json`, `<slug>-suggest.json`, `<slug>-why.json`,
`<slug>-uncarded.json` (written by the draft), `<slug>-replies.json`, and the pre-fix copy
`<slug>-prefix.ts.txt`. `engine/review.ts` reads the JSON files from there by default, so a later
session restarts the same page from `reviews/` alone. A file left from an earlier review would
load again, so every step that owns one writes it every time, empty (`[]` or `{}`) when it has
nothing. The server rebuilds the page from these files and the deck on each poll: an edit or reply
reaches the open page within seconds.

0. **Resume.** Run `bun engine/pending-reviews.ts`: it lists each review file the user sent that
   no session has applied (`submittedAt` newer than `appliedAt`). One for this slug: skip to step 4
   with that file. The page is still running if `curl -s localhost:<port>/state` answers;
   otherwise restart it with `bun engine/review.ts --resume <review file>` (inside step 3's launchd wrapper) when a step needs the page again.

1. **Findings.** The findings file is `subjects/<subject>/reviews/<slug>-findings.json`. Use the `/audit`
   findings from this session for these ids. With none, run `/audit` steps 1 to 6 now, not its page (step 7), scoped to the ids, and
   pass it this path: its agent writes its findings JSON there and edits no other file. Done when every finding the audit reported is in the file under a card id, coverage gaps
   included (filed under the nearest card, text starting `Coverage gap:`).

   The file is keyed by card id:
   ```json
   { "<slug>-0150": [ { "severity": "CRITICAL", "category": "leak", "text": "<problem and suggested fix>", "related": [] } ] }
   ```
   `severity` is CRITICAL, MAJOR or MINOR; `category` is the `/audit` category; `related` is
   optional. Write card ids in `text` in full (`<slug>-NNNN`): the page links each one to its card,
   or shows it inline when it is not on the page. File a `duplicate-fact` finding under every id in its group, each copy with
   `"related": ["<the other ids>"]`, so each card links to the rest and the page's Duplicate groups
   list shows the group once.
   Set `"open": true` only on a finding that needs the user: a real unresolved problem, or
   something only the user knows. The page opens only findings with `open: true` and severity
   CRITICAL or MAJOR; every other finding collapses under "N other findings". Each open finding gets `"short"`: one plain line, at most ~15
   words, saying what changed or what is open, with no "Re-audit:" or "Re-audit round N:" prefix
   and no rule citation. The page shows it with the full `text` as a tooltip.

   Filter out any `→ fix:` finding that names no rule (taste: skip it) or corrects the teacher
   (a wrong claim is a question, step 2). Never drop or retire a card this way: a drop is a
   suggested verdict (step 3). An `Ask the teacher:` finding appends the issues line it ends with,
   ending `Pending.`, to `subjects/<subject>/<slug>_issues.md` now, unless the file already flags
   it; step 5 rewrites the ending from the user's answer. Hold the chosen fixes for step 2, so all
   edits go in one pass and re-audit once.

2. **Questions, apply, and re-audit.** Settle every `→ question:` finding, and any point the audit
   could not settle alone, by this test. A question reaches the user only when it (a) would reverse
   something the user decided (a `dropped.md` row, a stated preference, an earlier review verdict),
   (b) depends on what only the user knows (what their teacher meant, which book or pages), or (c)
   deletes or changes Anki data (deleting notes, scheduling, renumbering or removing a cloze number
   of a synced card), or (d) finds the teacher wrong (`card-rules.md` → New cards → Source wrong).
   Check each one: a question that meets none is decided by the rules or the evidence and becomes a
   rule-backed fix, its text naming the rule; count it as settled. Dropping a card is never a
   question: it is a suggested verdict (step 3). The audit's `Outside the source (not carded)` list
   is not a question either: it goes in the hand-off message as a read-only list.

   Each remaining question goes in `reviews/<slug>-questions.json`, and its default is added to the
   edits below so the page shows the card as it will be:
   ```json
   [{ "id": "q1", "question": "Kept the teacher's rule in <slug>-0012 as stated, because the transcript is unclear at 12:30. Override?",
      "options": ["...", "..."], "default": "...",
      "cards": ["<slug>-0012"], "source": "\"<quoted passage>\" (12:30)" }]
   ```
   Every question has `options` and a `default`: the option the rules or the evidence favour,
   already applied. The question reads `Did X because Y. Override?`. The page opens with the
   default already selected and marked `(default)`, and counts it as answered, so a Send with no
   clicks keeps the defaults.
   The page shows each question with its cards and source, so the user decides without leaving
   it. Write card ids in full in `question`. `cards` lists every card the question is about, the main one
   first. Questions about one card are grouped under it, and show inside that card when it is
   under review. `source` quotes the passage, with its page or
   timestamp, whenever the question mentions a page, paragraph, timestamp or what the teacher
   said. Quote enough around the point to judge it cold (the whole exchange, not a fragment). A
   question asks about one point. A reference to
   a dropped card quotes its `dropped.md` row in `source`. A (d) question reads `Kept
   <slug>-NNNN as taught: the teacher says X; <source, reference> says Y. Override?`, `source` quotes the
   teacher's passage, its options are `Keep as taught`, `Fix the card (correction on the back,
   marked outside the source)` and `Keep, ask the teacher`, and its default is `Keep as taught`,
   which changes nothing. A "views differ" finding is not a question: it is applied as a fix.
   With no questions the file is `[]`.

   **Apply in one pass.** Copy the deck to `reviews/<slug>-prefix.ts.txt` (the pre-fix copy), and
   apply all chosen edits together under `card-rules.md` → Editing existing cards: step 1's
   rule-backed fixes, the questions settled by rules, and the defaults of any remaining questions.
   Run the skeleton diff from `card-rules.md`; it must print nothing. Set each applied finding's
   text to `<short problem>. Fixed: <what changed> (rule: <rule>)`. A finding you could not apply as
   written stays a finding with the reason. Hand the chosen edits to one agent with `model: sonnet`:
   the findings file, the questions file, the deck path, the pre-fix copy path and the rules above.
   It applies the edits, runs the skeleton diff, updates each finding's text, and reports anything
   it could not apply.

   **Perfect state.** Re-audit the changed cards once per `/audit` → Later rounds, not its page,
   passing it the same findings path. Start the re-audit agents in the foreground
   (`run_in_background: false`) and don't poll: an idle wait expires the cache and rewrites the whole
   context. Triage any new `→ question:` by the test above, apply rule-backed fixes and defaults the
   same way, run the skeleton diff, and add the findings to the file. Repeat until a round reports
   no CRITICAL or MAJOR finding, at most 3 rounds. Anything still open after 3 rounds stays on the
   page as a finding with the reason.

3. **Serve.** Write `reviews/<slug>-suggest.json` for every card you send to the user,
   `{ "<id>": { "verdict": "keep" | "drop", "code": "<code>", "reason": "<one line>" } }`, the code
   from `card-rules.md` → Review once (the page refuses any other). Keep is `passes-rules`; a drop
   takes the code of the audit's `→ suggest:` finding (`too-easy`, `duplicate` with the kept id in
   the reason, `dropped-match`) or of the point's kind (`word-meaning`, `anecdote`, `trivia`,
   `common-term`). Write `reviews/<slug>-replies.json` as `{}`. Start the page as a launchd job,
   so neither a background-task time limit nor the end or restart of this session kills it
   mid-review (2026-12-02: a server under plain `nohup … & disown` died mid-review and the user's clicks failed with "server stopped";
   2026-12-04: a `setsid` launch died mid-review the same way). This serve command removes an old job of the same label first:
   ```
   launchctl remove anki-review-<slug> 2>/dev/null; launchctl submit -l anki-review-<slug> \
     -o <scratchpad>/review.log -e <scratchpad>/review.log -- /bin/sh -c "cd <repo> && exec $(which bun) \
     engine/review.ts <subject> <slug> --title '<Topic> review' --name <slug>-<YYYY-MM-DD> --ids <ids> --no-open"
   ```
   Then `open http://localhost:<port>/` once (the job runs with `--no-open`, so a restart opens no new tab).
   Several topics can share one page: pass comma-separated slugs (`a,b`); the inputs are read
   under the first slug's name. The server runs on its own and saves every verdict to disk at
   once, so a session that ends mid-review loses nothing.
   Each suggestion shows on its button, `(suggested)`, with its code and reason; it is never
   applied for the user, and each verdict saves the suggestion beside it (`suggested`). Keys: s shows/hides the answer, Space accepts the suggestion, 1 Keep, 2 Fix (focuses
   the comment), 3 Drop · not worth, 4 Drop · know it (both save `drop`, with `dropReason`
   `not-worth` or `known`; Space on a suggested drop saves `not-worth`), c Comment, u undoes the last verdict, j/k next/previous card, g/G
   first/last card, Enter sends when every card is decided, else jumps to the first undecided; a
   verdict moves to the next undecided card. The cards of one `duplicate-fact` group share a
   panel, side by side with one verdict for the group: 1 keep left, 2 keep right, 3 keep both,
   4 merge, 5 drop both (two cards on the page), or 1 keep, 2 drop, 3 fix when the other side is off the page or a
   `dropped.md` row; Space takes the suggestion. The panel writes per-card verdicts: keeping one
   side drops the other with the comment `duplicate of <kept id>`; Merge gives the left card a
   Fix with `merge <right id> into this card` and drops the right one with `merged into <left id>`;
   Drop both drops every card in the group. Panel drops save no `dropReason`. An optional note box on the panel attaches a comment.
   The send button reads "Send what's done (N)" while cards remain undecided: a checkpoint, applied
   while the user goes on. With every card decided it reads "Send to Claude", Enter presses it,
   and the page then locks under a "Sent" banner until a card comes back.
   The "Not carded: add?" list shows the uncarded points, one line each with an Add toggle that
   needs no verdict.
   The page opens with "Back from your requests" (a card whose Fix or Comment was edited or
   answered since the verdict, or a card drafted from a toggled point, step 5), then "Likely drop or disputed" (a suggested drop, a question's main card, an open
   CRITICAL or MAJOR finding, a duplicate group), then the rest by `--by`.
   Write `reviews/<slug>-why.json` (`{ "<id>": "<reason>" }`): a reason for each card you send to the
   user, and send only a new card, a card whose recalled answer changed, a card with a suggested
   drop, or a card answering the user's own comment. Every other card goes in a "Minor or no
   changes" section at the end, still needing a verdict; with no why file the section is empty.
   The page also shows each topic's Source scope (source-only or supplemented, starting on the
   file's `// scope:` line) for the user to change, and a read-only "Ask the
   teacher" list: the `claim` lines in each `<slug>_issues.md` ending `Ask the teacher.`.
   If the page stops saving, re-run the same command: unsaved clicks retry until it is back, so nothing is lost.
   With no `--by` the rest go one group per `concept` in deck order, cards easiest first inside each,
   when any card on the page sets `concept`, else in deck order (`--by deck`: registry order, then array order;
   the leading groups keep that order too). A card with `coveredBy` shows "Covered by" links to those cards.
   `--by importance` groups Core, Good to know, Unrated, each from too-easy at top to hard at bottom. Each card
   shows its `pointKind · whyInLesson` line (none on cards drafted before 2026-12). It opens
   `http://localhost:4321` (`--port` changes it). Done when the log prints the card count and that
   count equals the number of ids. The log names the "Minor or no changes" ids.

   Then start a watcher: a Bash call with `run_in_background: true` and `timeout: 7200000`. It
   exits when the page's send button adds a `SUBMITTED` line to the log, ending `final` or
   `checkpoint, N undecided`, and restarts the server with the serve command above (the launchctl
   form, never a plain background `bun`) whenever the port stops answering, so the page's retrying clicks land
   and the page reloads its saved verdicts by itself:
   ```
   n=$(grep -c '^SUBMITTED' <log>); until [ "$(grep -c '^SUBMITTED' <log>)" -gt "$n" ]; do curl -sf -o /dev/null localhost:<port>/state || { <serve command>; sleep 5; }; sleep 2; done; grep '^SUBMITTED' <log> | tail -1
   ```
   After step 5 drops cards, restart the server with the serve command above, `--ids` limited to the cards still in the deck.
   If it hits its time limit with no submit, start it again without messaging the user. Give the
   user the URL, the card count per group (the log's second line), the findings count by severity,
   the suggested drops count, the question count, the `Outside the source` list if any, the
   "Ask the teacher" lines and the `Pending.` lines of the topic's issues files, each or "none". Tell
   them to press the send button in the page's top bar, at any point for what is done so far
   (saying "done" in chat works too). Then wait.

4. **Read the verdicts.** When the watcher exits or the user says they are done, read
   the review file (step 0's, or `subjects/<subject>/reviews/<slug>-<date>.json`) and note its
   `submittedAt` for step 5: `verdicts` per card (`keep`, `fix`, `drop`,
   `comment`, each with a comment; a `drop` from the card's own buttons has `dropReason` `known` or
   `not-worth`, none from a panel or before 2026-12), `answers` per question, `scope` per topic, and `general` notes
   for the whole deck, and `uncarded` toggles. Only entries whose `updatedAt` is newer than
   `appliedAt` are new. At a checkpoint (`undecidedCountAtSubmit` above 0) undecided cards are
   expected; after the final send a card with no verdict is not kept: list it and ask. Verdicts that match the card's
   suggestion and carry no comment: list those ids by verdict, not one by one. Report each other verdict
   and each Comment with its comment, every non-default answer, every changed scope, and every
   general note. Done when
   every saved entry is accounted for and the cards with no verdict are listed.

5. **Apply.** Copy the deck to the scratchpad first. Fix and Drop verdicts
   are the user's decisions: apply them under `card-rules.md` → Editing existing cards (a Drop retires the id and adds its row to `dropped.md`, either reason, its comment column led
   by `[known]` or `[not worth]`; a duplicate-panel drop is `[duplicate]`).
   A Drop whose comment starts `merged into <id>` retires the id with no `dropped.md` row: its
   point lives on in that card. A Fix whose comment is `merge <id> into this card` merges the
   other card's point into this one (`card-rules.md` → New cards, merge).
   A (d) answer `Fix the card` writes the correction on the back, marked from outside the
   source; `Keep, ask the teacher` keeps the card. Each explicit (d) answer (and, on the final send
   only, untouched defaults — never on an earlier checkpoint where the user may not have reached the
   question yet) rewrites its issues line's `Pending.` ending: `Keep, ask the teacher` → `Ask the teacher.`,
   `Keep as taught` → `Kept as taught.`, `Fix the card` → `Fixed on the card.`. An uncarded point with
   `shouldAdd: true` gets its card drafted under `card-rules.md`, then `bun engine/lint.ts <subject> <slug>`
   and `bun engine/check-leaks.ts <subject> <new ids>` (fix every `error` line, judge every leak
   line by `lessons.md` #22), then `/audit <subject> <slug> <new id>` steps 1 to 6, not its page,
   and its id is written into the point as `"cardId"` in
   `<slug>-uncarded.json`, with a `keep` (`passes-rules`) entry added to `<slug>-suggest.json`; the page then shows it under "Back from your requests". After the final
   send, each point still untoggled becomes a `dropped.md` row: its `point` in the point column, an
   empty question line, and the comment `[not worth] not added (<code>)`; a `Pending.` claim in
   `<slug>_issues.md` that only that point carried is rewritten to `Not carded.`.
   Keep
   accepts the card as the page shows it, fixes and applied defaults included. Fix with a comment
   changes it further, including reverting a fix to the pre-fix copy. A Fix you apply without a
   text change (the card already says it, or the request shows no defect) gets a reply instead. A `scope` that differs from
   the topic file's `// scope:` line rewrites that first line as `// scope: <value>`. A default answer needs
   nothing; any other answer undoes the applied default and applies that option instead. A Comment is a question or remark, not a
   decision: answer it in `<slug>-replies.json`
   (`{ "<id>": { "text": "<answer>", "at": "<ISO time now>" } }`, keeping earlier entries), change
   the card only if the answer shows a defect, and say what changed. A card that was changed or
   answered comes back to the page undecided. A comment on a Keep or Drop is handled the same way; the verdict still stands
   (a Drop's comment also goes in its `dropped.md` row). A general note is a standing preference: apply it to the cards in scope and
   propose saving it to `card-rules.md` or `lessons.md` if it holds for any subject, or to
   `subjects/<subject>/CLAUDE.md` if it is subject-specific. Update `_index.md` counts. Then set
   `appliedAt` to the `submittedAt` read in step 4 through the running server so it never races with verdicts clicked during a checkpoint, falling back to `jq` only if the server is stopped:
   `curl -sf -X POST localhost:<port>/applied -H 'Content-Type: application/json' -d '{"appliedAt":"<submittedAt>"}' || (jq '.appliedAt = "<submittedAt>"' <review file> > <scratchpad>/review.json && mv <scratchpad>/review.json <review file>)`.
   After a checkpoint, start the step 3 watcher again and go back to step 4 when it exits. Report `N questions sent to you, M settled by rules` (M from step 2). Run
   `bun engine/suggestion-agreement.ts` (read-only; one line per suggestion code: verdicts that
   matched the suggestion / total, %; a `known` drop of a card suggested keep is left out, so it never
   counts against `passes-rules`; then each code's drops by reason) and add its lines to the report, proposing a change to the
   suggestion rule for any code the user overrides more often than not. End the
   report with the patterns in what was dropped (category, card kind, type of point), from the
   `[not worth]` drops and untagged older rows only, never `[known]` or `[duplicate]`, as proposals
   only: never skip content in later drafts unless the user adopts one.

6. **Finish.** Cards you changed or answered in step 5 reappear on the open page by themselves
   (re-serve with `bun engine/review.ts --resume <review file>` only if the server stopped), under
   "Back from your requests" with the user's request, your reply and a before/after diff, and
   need a new verdict; every other card keeps its verdict. Start a new watcher as in step 3 and
   go back to step 4 when it exits. Finish only after a final send whose step 5 changed and
   answered no card: then stop the server (`launchctl remove anki-review-<slug>`) and offer `/sync <subject>`.
