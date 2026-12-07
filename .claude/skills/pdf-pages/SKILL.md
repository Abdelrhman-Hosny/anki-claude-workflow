---
name: pdf-pages
description: Cut pages X to Y out of a PDF into a new PDF. Use when the user asks to split a PDF, extract or take some pages, or wants cards from only part of a PDF.
argument-hint: <pdf> <X>-<Y> [<X2>-<Y2> ...]
---

# Take pages from a PDF

Arguments: `$ARGUMENTS`: a PDF and one or more page ranges (`12-18`, or a single page `7`).
Ask for whichever is missing.

1. Pages are PDF page numbers, starting at 1. If the user means the printed page numbers (e.g.
   "page 24" printed in the corner), find the matching PDF pages first: read the running header or footer on a few pages
   (`pdftotext -f <n> -l <n> -layout`, or look at the page with the Read tool for a scan) and say
   which mapping you used.
2. Check the range against `pdfinfo "<pdf>" | grep Pages`. Out of range → report it and stop.
3. Cut with poppler, through a fresh temp dir:
   ```bash
   tmp=$(mktemp -d)
   pdfseparate -f <X> -l <Y> "<pdf>" "$tmp/p-%04d.pdf"
   pdfunite "$tmp"/p-*.pdf "<out>"
   /bin/rm -rf "$tmp"   # /bin/rm bypasses interactive shell aliases
   ```
   Several ranges in one call go into one output, in the order given. `<out>` sits next to the
   source: `<name> p<X>-<Y>.pdf` (ranges joined with `,`). Never overwrite the source.
4. Done when `pdfinfo "<out>"` reports the expected page count.

Report the output path and its page count. If the user wants cards from it, the next step is
`/pdf-source` (10 pages or fewer) and then `/new-deck` or `/append`.
