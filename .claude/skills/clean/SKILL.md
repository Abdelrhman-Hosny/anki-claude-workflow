---
name: clean
description: Fix misheard words in a recording's raw transcript and flag doubtful claims and garbage audio, writing the cleaned source the card skills read. Runs after /transcribe. Takes a subject and slug.
argument-hint: <subject> <slug>
context: fork
model: opus
background: false
---

# Clean a recording transcript

Arguments: `$ARGUMENTS`. In `subjects/<subject>/`, reads `<slug>_transcript.md` and
`<slug>.raw.json`. Writes `<slug>_source.md` (the corrected transcript, which the card skills
read) and `<slug>_issues.md` (every flag). `<slug>_issues.md` is written last, so its presence
means the step finished. Run every command below from `subjects/<subject>/`.

Read the subject's `CLAUDE.md` → Transcripts where it has one, and any shared file it names:
their language rules decide what counts as misheard. Cleaning fixes what the transcriber misheard, never how the speaker chose
to speak.

## Steps

1. **Start fresh.** Delete any
   `<slug>_source.md` and `<slug>_issues.md` left by an earlier run, then copy
   `<slug>_transcript.md` to `<slug>_source.md`. Use `/bin/rm -f` and `/bin/cp -f` to bypass interactive
   shell aliases. Done when `<slug>_source.md` matches
   `<slug>_transcript.md` byte for byte.

2. **List low-confidence words.** These are where the transcriber guessed, so they mark the
   likeliest misheard words and garbage audio:

   ```bash
   jq -r '.words[] | select(.type == "word" and .logprob < -1) | (.start | floor) as $s | "[\($s / 3600 | floor):\("0\($s % 3600 / 60 | floor)" | .[-2:]):\("0\($s % 60)" | .[-2:])] \(.text)"' <slug>.raw.json
   ```

   Each line gives the word's own time. Find it in the paragraph whose timestamp comes just
   before. Done when you hold the list.

3. **Read and fix.** Read `<slug>_source.md` paragraph by paragraph, start to end. In each one:
   - Fix misheard words where the intended word is clear from context (`photo synthesis` → `photosynthesis`). Make
     each fix a targeted replacement that matches exactly once in `<slug>_source.md`, so the file
     keeps every paragraph and timestamp.
   - Make spellings of the same name or term consistent across the recording.
   - Follow those Transcripts rules for anything the subject handles in a later step.
   - Collect a flag for anything you can't settle, in one of three kinds:
     - `unsure`: a word that looks misheard but has no clear intended word (in a PDF, an
       unreadable word), or a doubt about the lesson's number or date.
     - `garbage`: unintelligible stretches, stray foreign words or symbols, words
       that make no sense in the sentence (in a PDF, a missing start, end or page, or a printing
       error). Delete garbage words from `<slug>_source.md` and quote them in the flag. Keep the
       speaker's false starts and repeats (`th-`, `the the`): they are real speech.
     - `claim`: a statement of fact that looks wrong or doubtful, such as a quotation attributed
       to the wrong source or person, a wrong reference, a wrong historical detail, a disputed
       point stated as settled, or a rule stated without its known conditions. Quote it and say
       what looks off. Leave the text as spoken, including a wrong name or book. Card skills
       verify a `claim` passage before carding it, so cards never memorize the speaker's error.
       End the line with `Check before carding.` while it is unverified. Once checked, its
       evidence and ending state follow `card-rules.md` → New cards → Source wrong; a dispute's
       line reads `views differ: <other view, its source>`.

   Done when every paragraph has been read and every word from step 2 is fixed, flagged, or
   judged correct as transcribed.

4. **Write `<slug>_issues.md`.** This step and step 3's kinds are the one definition of the
   issues file; `/pdf-source` writes it in the same format. One line
   per flag, in time or page order: `- [<where>] <kind>: <what and why>`, `<where>` being the time
   (`h:mm:ss`), the printed page (`p. N`), or `lesson` for the whole lesson. Use the word's
   time from step 2 when you have it, otherwise the paragraph's:

   ```
   - [p. 9] claim: the speed of sound in air is given as 430 m/s; the standard value at 20 °C is 343 m/s (CRC Handbook, 14-50). Pending.
   - [p. 8] claim: views differ: the lesson dates the start of the period to 1450; other historians start it at 1500 (both in the course reader, ch. 2).
   ```

   Write `No issues found.` if there are none. Done when the file exists.

5. **Check nothing was lost.** `grep -c '^\[' <slug>_transcript.md <slug>_source.md` must print
   the same count for both. If it doesn't, find the paragraph that broke and fix it in
   `<slug>_source.md`.

## Report

Return the number of changed words
(`git diff --no-index --word-diff=porcelain <slug>_transcript.md <slug>_source.md | grep -c '^+[^+]'`),
the flag count per kind, and the three flags to look at first. Leave the files uncommitted.
