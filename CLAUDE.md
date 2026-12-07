# Anki flashcard bank

One folder per subject under `subjects/`. Each `subjects/<subject>/flashcards_<slug>.ts` is the
source of truth for one topic's Anki cards; `/sync` keeps live Anki in step with them through
the `anki` MCP server. `subjects/example/` is a minimal sample subject.

Commit `.md` files here as normal code. `_index.md` is the id registry and `.claude/skills/`
holds the skills.

Run scripts with `bun`.

## Read before drafting or auditing

1. `card-rules.md`: card conventions, ids, review flow.
2. `lessons.md`: card-design anti-patterns. Check every new batch against them.
3. `question-types.md`: the question-type menu for a new deck's categories.
4. `subjects/<subject>/CLAUDE.md`: what the subject is, its books, teachers and goal, then its
   `## Card rules` (language, formatting, verification, deck root, tag root, extra question
   types), which override the general files where they conflict. Read it and any shared file it
   names.

## Layout

```
CLAUDE.md, card-rules.md, lessons.md, question-types.md   subject-agnostic rules
engine/types.ts      Card type
engine/to-anki.ts    renders card ids as Anki notes (deck, model, HTML fields, tags) for the MCP
engine/check-leaks.ts  mechanical leak checks (lessons.md #1), run by /audit
engine/lint.ts       mechanical card-rule checks on new and edited cards: error and audit lines
engine/changed-cards.ts  card ids added, edited, removed or type-changed since the sync tag
engine/review-gate.ts  /sync's review gate: whether each card's latest verdict lets it be pushed
engine/insert-order.ts  the order /sync adds a topic's new notes to Anki
engine/suggestion-agreement.ts  how often the user's verdicts matched the page's suggestions, per code
engine/review.ts     HTML review page
engine/pending-reviews.ts  lists sent reviews no session has applied
engine/sync.ts       /sync's plan and struggling-card list; the one script that calls AnkiConnect
engine/summary.ts    prints cards as one-line JSONL for dedup
engine/pdf_text.py   extracts a PDF's text layer for /pdf-source
engine/format_transcript.py  turns a Scribe raw.json into timestamped paragraphs
engine/transcribe.sh  ElevenLabs Scribe call behind /transcribe
subjects/<subject>/
  CLAUDE.md          the subject, books, teachers and goal, then its card rules (auto-loaded in the folder)
  topics.ts          ALL_TOPICS (registry of topic files) and DEFAULT_DECK
  flashcards_<slug>.ts
  _index.md          id registry
  dropped.md         cards the user dropped; drafting skips their points
  <slug>_source.md   source transcripts (a recording's is the cleaned one; card skills read it)
  <slug>_transcript.md  a recording's raw Scribe transcript, never edited
  <slug>.raw.json    Scribe response with word timings and confidence
  <slug>_issues.md   flags (unsure, garbage, claim): /clean's for a recording, /pdf-source's for a PDF (format: clean step 4)
  reviews/           saved review-page verdicts, and the audit's findings, questions and suggestions for that page
  teach_back.md      /teach-back session log: score, missed and wrong card ids
  struggling_cards.md  cards the user keeps failing or slowing on, from /sync; first line is the date it ran
.claude/skills/      new-deck, append, audit, review-page, sync, pdf-source, pdf-pages, transcribe, clean, extract, teach-back
```

## Workflow

- `/new-deck <subject> <topic-or-pdf>`: find the source (ask only when there is none), then
  draft the whole source, then `/audit` and the review page, with no stop. Creates the subject
  folder if it does not exist.
- `/append <subject> <slug> <aspect>`: add a new layer to an existing topic, then `/audit` and the
  review page, with no stop.
- `/audit <subject> <slug>`: adversarial fresh-agent audit, then the review page, where the user
  validates the findings card by card.
- At the start of every session, run `bun engine/pending-reviews.ts`: it lists each review the user
  sent while no session watched. Apply each with `/review-page <subject> <slug>` before other work.
- `/sync <subject>`: dry run, then apply. Stops for the user only on deletions, mobile-side edits
  or deletions, conflicts, a multi-cloze retire, or the safety threshold.
- `/pdf-source`: read or write a PDF's transcript: by script (`engine/pdf_text.py`) from a text layer, else from page images for a short scan.
- `/pdf-pages <pdf> <X>-<Y>`: cut a page range into a new PDF (then `/pdf-source` it).
- `/transcribe <subject> <recording>`: ElevenLabs Scribe → `subjects/<subject>/<slug>_transcript.md`,
  then `/clean`.
- `/clean <subject> <slug>`: fix misheard words → `<slug>_source.md`; flags in `<slug>_issues.md`.
  Card skills verify a `claim`-flagged passage before carding it.
- `/extract <subject> <files|zips>`: batch-extract many new lessons (PDFs, recordings) into
  checked sources and `<slug>_issues.md`, two agents at a time. No cards.
- `/teach-back [<subject> [<slug>]]`: explain a synced topic from memory, prompt by prompt;
  graded against its cards into a gap report. Changes no card and nothing in Anki.

Drafting never syncs. The path to Anki is draft → audit → review page → `/sync`.

## Anki access

- Anki must never require the user to open it. Launch it in the background (`open -g -a Anki`)
  when needed and quit it afterwards if you launched it.
- Every Anki read and write goes through the `anki` MCP server tools (`.mcp.json`), except
  `engine/sync.ts` (read-only), plus the one `updateNoteModel` call `/sync` names. Never write
  any other AnkiConnect HTTP call by hand.
- Never delete Anki notes, or change scheduling (`forgetCards`, `setDueDate`), unless the user
  asks.
