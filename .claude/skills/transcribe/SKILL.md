---
name: transcribe
description: Transcribe an audio or video recording (mp3, m4a, wav, mp4, ...) with ElevenLabs Scribe into a timestamped source transcript for a subject. Use when the user gives a recording, lecture audio or class session to transcribe or to make cards from.
argument-hint: <subject> <recording> [<part 2> ...]
---

# Transcribe a recording

Arguments: `$ARGUMENTS`. Needs a subject and at least one recording; ask for whichever is missing.
Several files are parts of one recording, joined in the order given. Ask once if the order is
unclear from the names.

1. **Name it.** A slug the caller passes (`/extract`) wins. Else `<slug>` follows
   the topic's slug if the recording feeds a topic in `subjects/<subject>/topics.ts`, else an ASCII
   snake_case name from the file (as `/new-deck` step 2). The output prefix is
   `subjects/<subject>/<slug>`.
2. **Transcribe.** `engine/transcribe.sh subjects/<subject>/<slug> <recording> [<part 2> ...]`.
   Scribe detects the language; to pin it, prefix `LANGUAGE=<ISO 639-3>` (e.g. `eng`). A subject
   whose `CLAUDE.md` → Transcripts names a title word passes it as `HEADER=<title word>`.
   Scribe bills every run, so the script refuses when `<slug>.raw.json` exists. Never delete a
   `raw.json` to re-run unless the user asks. Runs can take minutes per hour of audio: run it in
   the background and wait for it.
3. **Check.** Done when `<slug>.raw.json` and `<slug>_transcript.md` both exist and the script
   printed its duration. Read the first and last few paragraphs: a transcript of silence, music or
   the wrong language means a bad input, so report it and stop. `<slug>_transcript.md` stays as
   the script wrote it.
4. **Clean.** Invoke the `clean` skill with `<subject> <slug>`. Done when `<slug>_issues.md`
   exists; `<slug>_source.md` is what the card skills read.

## Report

The transcript path, the duration the script printed, the number of paragraphs and speakers, and
any stretch that came out as garbage. Then the clean report (changed words, flags per kind, the
three to look at first). Leave the files uncommitted.
