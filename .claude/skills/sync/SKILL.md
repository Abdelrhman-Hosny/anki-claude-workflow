---
name: sync
description: Sync a subject's card files with live Anki and AnkiWeb through the anki MCP server: find what changed on each side, show the plan, apply it (asking first only on deletions, mobile-side changes, conflicts or the safety threshold), then reconcile the files and registry. Use when the user says cards are ready, asks to sync, push, import or export, or reports edits or deletions made in Anki on mobile.
argument-hint: <subject>
---

# /sync: card files ↔ Anki

The user never opens Anki. You start it, read it through `bun engine/sync.ts`, write to it through
the `anki` MCP tools, and close it. `engine/sync.ts` calls AnkiConnect over HTTP; the one call by
hand left is `updateNoteModel` (step 4), which the MCP lacks. Notes link to cards by an
`id::<card-id>` tag (AnkiConnect cannot see guids). The last sync is the git tag `sync/<subject>`.

Arguments: `$ARGUMENTS`. Empty, or no `subjects/<subject>/topics.ts` → print usage and stop:
> Usage: `/sync <subject>`.

Run steps 0–5 in one agent with `model: sonnet`: they are deterministic. The agent never asks the
user itself; at any stop (a line under `stops`, a full-sync prompt) it returns the question and
what it has done so far, and the caller asks the user and resumes it with `SendMessage`.

## 0. Start Anki

`pgrep -xq Anki` fails → `open -g -a Anki` and remember you launched it. **Liveness probe:**
`bun engine/sync.ts plan <subject> > /dev/null`; exit code 2 means Anki does not answer. After a
launch, repeat the probe until it passes (up to a minute). Then call MCP `sync` so mobile changes
arrive. Its "success" is not proof: a full-sync prompt (Upload / Download) blocks Anki while the
tool still reports success. Probe again; exit 2 → tell the user to pick **Download** in Anki's
dialog (this pre-write sync only: Upload would overwrite their phone's changes), and wait for
them before reading anything.

If the MCP tools are missing, the user must approve the project server (`/mcp`) and restart.

## 1. First sync of a subject (no `sync/<subject>` tag; `plan` prints `isFirstSync`)

Link existing notes once. Dispatch one agent per deck (`general-purpose`, `model: opus`). Each one:

- reads that deck's notes (`findNotes "deck:<deck>" -tag:id::*`, then `notesInfo`)
- renders its cards with `bun engine/to-anki.ts <subject> <ids>`
- matches notes to card ids by first field
- returns exact matches, probable ones (differ only in diacritics or whitespace), unmatched notes and unmatched cards

Show the user the probable and unmatched lists and wait for a yes. Then `addTags` `id::<id>` on
the confirmed matches. Unmatched cards default to deleted in Anki (retire them, step 4): Anki is
the truth, and the user deletes cards there. Only cards the user names as new get pushed;
restate their ids and count before adding. Unmatched notes stay untouched and are reported. Where a matched note's text differs from its card, ask which side wins.

## 2. Plan

`bun engine/sync.ts plan <subject>` prints one JSON line, then a summary. It runs the lint, the
review gate and every Anki read; you read no note yourself. JSON keys:

- `lintErrors`: `bun engine/lint.ts` error lines. Any → report them and stop the sync.
- `filesToAnki`: `added` (passed the review gate), `edited`, `typeChanged`, `removedLocally`.
- `skipped`: `notReviewed` and `staleReview` (the card changed after its verdict). These stay in
  the file and are not pushed; the user can name ids to push anyway.
- `ankiToFiles`: `edited` and `deleted` in Anki since the last sync.
- `conflicts`: changed on both sides. `outOfStep`: the note differs from the tagged text but was
  not edited in Anki since the sync, so the last sync left them apart.
- `clozeNumberChanges`: per edited cloze card, cloze numbers `added`, `removed` or `moved`.
- `noteIdByCardId`: the Anki note id of every edited, type-changed, Anki-edited or asked-about card.
- `ankiTextByCardId`: the Anki side of Anki edits, conflicts and out-of-step notes, as markdown.
- `suspended`, `leeches`: card ids, for the user. `/audit` reads only `struggling_cards.md`.
- `stops`: why the plan needs the user's yes. A plan of only new, edited and type-changed cards
  from the file side has none, a brand-new topic included: new cards never count toward the
  25% threshold.

## 3. Show the plan

Show the summary lines, and for each id under `stops` a one-line summary. Check the plan against
`lessons.md` #13 and #18 first: a card drafted since the last sync is new, never deleted, every
`type` change you made shows up, and every mobile deletion and edit is plausible.

`stops` empty → go on to step 4. Otherwise ask, one question per stop, and wait for an explicit yes:

- deleted in Anki: confirm the retirements. A rule card deleted in Anki is never retired
  automatically: ask whether they meant to drop the whole rule (`lessons.md` #16).
- edited in Anki: confirm pulling the edits into the files.
- changed on both sides, or out of step: show both versions (`ankiTextByCardId` and the card) and
  ask which wins.
- cloze number removed or moved: renumbering moves review history to different text, and removing
  the highest number leaves an empty card. Prefer appending the new line under a new number
  (`card-rules.md` → Rule cards).
- over 25% of a topic's synced cards touched: confirm the topic's changes.

A `deleteNotes` the user named for removed cards is a stop too: restate the ids and wait.

## 4. Apply

Render with `bun engine/to-anki.ts <subject> <ids>`, which prints the deck, model, fields and tags.
Note ids come from `noteIdByCardId`.

- **New:** `filesToAnki.added`, plus ids the user named. `createDeck` if needed, then `addNotes`
  in the plan's order, which is not the file's: topic by topic in registry order, and within a
  topic `engine/insert-order.ts` (easy and too-easy first, then medium, then hard; within a tier,
  concepts round-robin in a seeded shuffle; cards with no `concept` last, in array order). Keep it,
  and keep ids the user named after it.
- **Edited:** `updateNoteFields`, plus `replaceTags` (old tag → new tag) when `tag` changed.
- **Type change:** the MCP has no `updateNoteModel`, so call AnkiConnect directly. The only
  AnkiConnect calls outside the MCP are `engine/sync.ts`, plus this one `updateNoteModel` call: `curl -s localhost:8765 -d '{"action":"updateNoteModel","version":6,"params":{"note":{"id":…,"modelName":…,"fields":{…},"tags":[…]}}}'`.
  It keeps the note and its history, but **replaces** the tag list (omitting `tags` clears them),
  so always pass the full tags. `Basic (and reversed card)` → `Cloze` needs explicit card
  mappings and fails without them: flag it to the user instead.
- **Anki-side edits**, and conflicts or out-of-step notes where Anki won: write
  `ankiTextByCardId` into the `.ts`. Where the file won, `updateNoteFields`.
- **Deleted in Anki:** final (it was the user's decision). Remove the card from its `.ts` with
  `// RETIRED: <id> — deleted in Anki <YYYY-MM-DD>` near the array and a row in `dropped.md`.
  Never re-add it.
- **Removed locally:** the note stays in Anki. Never `deleteNotes` unless the user names those
  notes for deletion in this session.
- **Cloze number removed:** the anki MCP has no Empty Cards tool, so tell the user to run
  Tools → Empty Cards in Anki.

Never change scheduling (`forgetCards`, `setDueDate`) unless the user asks.

Then `bun engine/sync.ts struggling <subject>`. At most once in 30 days it lists cards with 2 or
more Again answers after the learning phase or a median answer time over 40 s, into
`subjects/<subject>/struggling_cards.md`; it prints nothing between runs. Name the count in the
final line; `/audit` takes them.

Then MCP `sync` again so the phone gets it, and run the liveness probe. Exit 2 means a full-sync
prompt: tell the user to pick **Upload** this time (Download would discard the writes just
made), and wait. If you launched Anki, quit it: `osascript -e 'quit app "Anki"'`.

## 5. Record

- Update `subjects/<subject>/_index.md` for every topic touched: counts from the `.ts`, and
  `last sync` = today only for a topic with at least one note added, updated or pulled in this
  sync. A topic whose cards were all skipped keeps its old `last sync` (empty if never synced).
- Commit `subjects/<subject>/` with the message `Sync <subject>`, plus a line
  `Skipped (not reviewed): <ids>` listing every id in `skipped` that was not pushed (both lists:
  the next plan reads this line to tell an unpushed card from a deletion), and move the tag:
  `git tag -f sync/<subject>`. Committing here is part of the sync the user asked for.

`> Synced <subject>: +<new> new, <edited> edited, <type> type changes, <pulled> pulled from Anki, <retired> retired, <skipped> skipped (not reviewed), <conflicts> conflicts, <struggling> struggling cards listed.`
