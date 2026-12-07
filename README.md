# Anki flashcard workflow for Claude Code

A Claude Code project that drafts, audits, reviews and syncs Anki flashcards. Cards live as
TypeScript files under `subjects/<subject>/` (the source of truth); skills under `.claude/skills/`
turn sources (PDFs, recordings, notes; multi-script, LTR and RTL) into cards, run an adversarial audit, open a browser review
page where you keep, fix or drop each card, and sync the result to Anki through AnkiConnect and the
`anki` MCP server.

`CLAUDE.md`, `card-rules.md`, `lessons.md` and `question-types.md` hold the card-design rules the
skills follow. `subjects/example/` is a minimal sample subject with three invented cards.

## Setup

1. [Bun](https://bun.sh) and `bun install`.
2. [Anki](https://apps.ankiweb.net) with the [AnkiConnect](https://ankiweb.net/shared/info/2055492159)
   add-on (listens on `http://localhost:8765`).
3. The `anki` MCP server, configured in `.mcp.json` (`@ankimcp/anki-mcp-server`); approve it in
   Claude Code with `/mcp`. Set `ANKI_CONNECT_URL` there if AnkiConnect runs elsewhere.
4. For PDFs: poppler (`pdftotext`, `pdfinfo`, `pdftoppm`, `pdfseparate`, `pdfunite`).
5. For recordings: `ffmpeg`, `jq`, and an ElevenLabs API key in `.env` (git-ignored):
   ```
   ELEVENLABS_API_KEY=...
   ```

Your own subjects under `subjects/` are git-ignored; only `subjects/example/` is tracked.

## Skills

| Skill | What it does |
|---|---|
| `/new-deck <subject> <topic-or-pdf>` | Draft a new topic from its source, then audit and open the review page |
| `/append <subject> <slug> <aspect>` | Add a layer of cards to an existing topic |
| `/audit <subject> <slug>` | Fresh-context adversarial audit plus a blind-solve pass |
| `/review-page <subject> <slug>` | Apply audit fixes, then a browser page for per-card Keep / Fix / Drop / Comment |
| `/sync <subject>` | Plan and apply changes between the card files and Anki, in both directions |
| `/pdf-source` | Turn a PDF into a source transcript (text layer, or page images for scans) |
| `/pdf-pages <pdf> <X>-<Y>` | Cut a page range into a new PDF |
| `/transcribe <subject> <recording>` | ElevenLabs Scribe transcript, then `/clean` |
| `/clean <subject> <slug>` | Fix misheard words and flag doubtful claims in a transcript |
| `/extract <subject> <files>` | Batch-extract many lessons into checked sources, no cards |
| `/teach-back [<subject> [<slug>]]` | Explain a topic from memory; graded against its cards |

## Engine scripts

```
bun engine/lint.ts <subject> [<slug>]        mechanical card-rule checks
bun engine/check-leaks.ts <subject> [<ids>]  answer-leak checks
bun engine/to-anki.ts <subject> <ids>        render cards as Anki notes (JSON)
bun engine/summary.ts <subject> | --all      cards as JSONL, for dedup greps
bun engine/review.ts <subject> <slug> ...    serve the review page
bun engine/sync.ts plan <subject>            the sync plan (read-only on Anki)
bunx tsc --noEmit                            typecheck
```
