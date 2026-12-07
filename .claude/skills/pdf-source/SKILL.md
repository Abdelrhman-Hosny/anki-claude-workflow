---
name: pdf-source
description: Use before reading any PDF in this repo, including "read this pdf" and an @-mentioned PDF. Reads the saved transcript instead of reparsing, or writes one: by script from the PDF's text layer when it has one, else page by page from images keeping every handwritten note.
argument-hint: [<subject> <slug>] <pdf> [--pages <a>-<b> | --join]
---

# PDF source transcript

The user's PDFs are either typed documents with a real text layer (e.g. class transcripts printed
to PDF) or scans of printed pages carrying their handwritten notes from class, where the notes
weigh as much as the print. A transcript saves the next reader from reparsing.

## 1. Gate

A caller that drafts from the PDF (`/new-deck`, `/extract`) chooses the slug first and passes
`<subject> <slug>`; the transcript is then `subjects/<subject>/<slug>_source.md`. Called with a bare
PDF, the subject is the folder the PDF sits in or the one the user named (ask if unclear), and
`<slug>` is the topic slug from `topics.ts` when the PDF feeds a topic, else the PDF basename with
each run of spaces and punctuation turned into `_`.

1. Find the transcript: `subjects/<subject>/<slug>_source.md` when the caller passed a slug, else
   `grep -lF "<pdf filename>" subjects/*/*_source.md`. Every transcript header names its PDF, so
   this also finds older ones.
2. Transcript found and `[ "<pdf>" -nt "<transcript>" ]` is false: read the transcript and stop.
   Open the PDF only if the user asks.
3. Otherwise pick the route, overwriting a stale transcript. The user says the PDF is annotated
   (handwritten notes, highlights, drawings) → **scan**, always: a text layer never carries the
   annotations. Its extracted text may still serve as the cross-check for the print. Otherwise run
   `python3 -I engine/pdf_text.py "<pdf>" 1 2`. Readable sentences in the subject's language →
   **text layer** (step 2). Empty, or letters in the wrong order or replaced by symbols → **scan**
   (step 3), which only applies to 10 pages or fewer (`pdfinfo "<pdf>" | grep Pages`); for a longer
   scan, ask the user for a page range and cut it with `/pdf-pages`.

`--pages` and `--join` come only from step 3 → Split and go straight to their part of step 3.

## 2. Text layer

`HEADING=<page label from subjects/<subject>/CLAUDE.md → Sources, else p.> python3 -I engine/pdf_text.py "<pdf>" > subjects/<subject>/<slug>_source.md`,
then prepend the header from step 3 with "Extracted from the text layer" in place of
"Transcription". Its sections are numbered by PDF page: if the printed page
numbers differ, state the offset in the header; source lines cite the printed page. The script handles multi-script text (LTR and RTL): it normalizes shaped glyphs (presentation forms) and, on
right-to-left lines, un-mirrors brackets and moves punctuation back after its word. What it can't fix, you fix by reading the page
image (`pdftoppm -r 150 -png -f <n> -l <n>`) only where the text is broken:

- A word with letters missing where the font drew a ligature with no Unicode (`ef ciency` for
  `efficiency`).
- Lines with diacritics or formulas split one word per line or with stray marks: rejoin
  them into their sentence.
- A run of symbols where a quotation or formula should be (a font not embedded): read it off the
  page image, or flag it as `unsure` when unreadable.
- Anything else that reads as garbage.

Done when every page section reads as continuous text. Report each fix you made by page.

## 3. Scan

Every page image an agent reads stays in its context for the rest of its run, so a scan is read by
range workers, each holding at most 20 images, never by one agent. Only the top-level session can
dispatch agents, so it splits: the user's own session when the user ran `/pdf-source`, else the
main context of `/new-deck` or `/extract`. A dispatched agent that reaches this step without
`--pages` or `--join` stops here and reports `scan: <N> pages` to its caller.

### Split (top-level session)

1. Cut the PDF's pages into ranges of at most 5, in order (`1-5`, `6-<N>`).
2. Dispatch one range worker per range (two at most, since a scan has 10 pages or fewer), on the
   scan model in `/extract` → Dispatch → Model (handwriting needs Opus). Brief: `Repo: <repo root>. Read subjects/<subject>/CLAUDE.md
   and the skill below. Extraction only: no cards, no sync, no commits. Run /pdf-source <subject>
   <slug> <pdf> --pages <a>-<b>. Report the part path and every unreadable marker.`
3. When every range worker has finished, run `--join`: yourself when the user ran `/pdf-source`,
   else in one agent dispatched as the caller dispatches a text-layer PDF.

### Range worker (`--pages <a>-<b>`)

Read `subjects/<subject>/CLAUDE.md` → Sources for the subject's transcript rules; they override
the defaults below (a subject in another language may name its own title word, page label, note
label and unreadable marker).

Read only pages `<a>` to `<b>`: `pdftoppm -r 300 -png -f <a> -l <b>` into a `mktemp -d` folder,
crop each page into at most 4 horizontal strips so small handwriting is legible, and read the
strips. The text layer of scans is often garbled; use `pdftotext` only as a cross-check for the
print. Delete the folder when done.

Write `subjects/<subject>/<slug>_source.part-<a, zero-padded to 3>.md`: one `##` section per page,
in the template below. The worker whose range starts at page 1 opens its part with the header and
writes `<last>` literally for the last printed page; the join fills it in. Stop after the part: no
step 4.

The template, in this order:

```markdown
# Source: <title as printed>

Transcription of `<pdf filename>` (<N> pages → printed pp. <first>–<last> of <book, from running header>).
Transcribed <YYYY-MM-DD>. Printed text verbatim; handwritten notes in `Note` blocks.

---

## p. <printed page number>

<printed text verbatim, headings kept as ###, diacritics and special marks kept>

> **Note** (<where: top margin / above "word" / beside line N / arrow to "X">)
> <note in the user's words, arrows as ← → ↔, colors if they carry meaning>
```

Rules for the note blocks:

- Place each block right after the printed line it annotates, and say where it sits.
- Copy the user's wording as written. Keep arrows, brackets, numbering, diagrams (draw a
  diagram as an indented tree or a table).
- Write `[?]` for any word you cannot read, with your best guess beside it if you have one.
- Transcribe notes, never explain them. The transcript records the page.
- Record highlighter marks and circled words as `==text==` or a one-line note.
- An image-only element (a boxed quotation, a slide) gets `[image]` plus its text when readable.

Done when every page of the range has its section and every ink mark on each strip maps to a note
line or an unreadable marker.

### Join (`--join`)

Zero-padded part names sort in page order, so the parts join as they are, notes in place:

```bash
s=subjects/<subject>/<slug>_source
awk 'FNR==1 && NR>1{print ""} 1' "$s".part-*.md > "$s.md"
sed -i '' "s/<last>/$(awk '/^## /{l=$NF} END{print l}' "$s.md")/" "$s.md"
grep -c '^## ' "$s.md"   # must equal the PDF's page count
```

A count short of the page count: report the missing pages to the session that split, which reruns
that range worker and the join. When the count matches, `/bin/rm -f "$s".part-*.md` (`/bin/rm -f` bypasses interactive
shell aliases) and go on to step 4.

## 4. Issues

Both routes end here, once per transcript written (a scan's after its join, never in a range
worker). Read it start to end and write
`subjects/<subject>/<slug>_issues.md` as `/clean` step 4 defines it: a `claim` for each doubtful
statement of fact, an `unsure` for each unreadable marker, a `garbage` for a missing page or a
printing error, or `No issues found.`.

## 5. Report

Give the transcript and issues paths, the flag count per kind, and list every unreadable marker.
Leave the files uncommitted.
