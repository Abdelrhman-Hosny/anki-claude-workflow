---
name: extract
description: Batch-extract many new lessons at once (PDFs and/or recordings, loose or in zips) into checked sources, two agents at a time, so drafting can start later from finished files. Use when the user hands over several lectures, PDFs, recordings or zips to process, or wants "all the data out" before drafting.
argument-hint: <subject> <files, folders or zips> [<subject> <files> ...]
---

# Batch extraction

Arguments: `$ARGUMENTS`. One or more subjects, each with its inputs (PDFs, recordings, zips or a
folder; "in Downloads" means search `~/Downloads` for today's files). Ask once for whatever can't be
found. Read each `subjects/<subject>/CLAUDE.md` unless it is already in your context.

Extraction only: no cards, no sync, no commits. Drafting runs later, one lesson at a time per
subject (a lesson can only skip points the earlier lesson's cards already hold), and two subjects
can draft side by side.

## 1. Inventory

1. **Disk first.** `df -h /`. Unzip or copy nothing until free space exceeds the uncompressed size
   (`unzip -l`) plus 1 GB. Never make a second copy of an input: unzip each file straight to its
   final place (PDFs into `subjects/<subject>/`; recordings into one folder outside the repo, e.g.
   `~/Downloads/<subject-or-book>/`) with `unzip -o -j <zip> <member> -d <dir>`. If space runs out,
   delete only partial files you made and tell the user.
2. **Skip what's done.** An input byte-identical (`cmp`) to one already in the subject folder, or
   whose `<slug>_source.md` exists, is skipped and named in the report.
3. **Number each lesson.** Read `subjects/<subject>/_index.md` and the existing `<slug>_source.md`
   headers to find the series' slug pattern and last lesson. Digits in a file name are unreliable;
   order inputs by date, and leave the final check to the agent (step 2's brief). A recording's
   lesson is the next number after the last one unless the user says a class was skipped; say the
   guess in the plan, since renaming is free until cards exist.
4. **Plan.** Route each PDF yourself by `/pdf-source` step 1.3 (text only, no page images). Show
   one table: input file → slug, date, kind (text PDF / scan PDF with its page ranges / recording),
   batch. Then start without waiting, unless a numbering guess or a scan over 10 pages needs the
   user.

## 2. Dispatch

- **At most 2 agents at once.** Start the next batch only when one finishes.
- **Model.** `Agent` with `model: sonnet`: the script steps (text-layer PDF, the Scribe call)
  are mechanical. `/clean` forks onto Opus by its own frontmatter. A scan's range workers read handwriting themselves, so
  they run on `claude-opus-5-5` / `model: opus`.
- **Batches.** Up to 2 text PDFs per agent, processed one after another; one recording per agent.
  A scan PDF is not batched: you dispatch its range workers (`/pdf-source` step 3 → Split, with
  that brief), then its join agent with the brief below and `--join` on its `/pdf-source` line.
  Mix subjects so the two running agents rarely share a folder.
- **Brief.** Fill this in for each batch, verbatim apart from the brackets:

```
Repo: <repo root>. Read subjects/<subject>/CLAUDE.md and any shared file it
names.

Task: extraction only — NO cards, no drafting, no sync, no git commits.
<PDFs:> For each PDF below, run /pdf-source <subject> <slug> <pdf>
(.claude/skills/pdf-source/SKILL.md). It writes <slug>_source.md and <slug>_issues.md. One
after another.
<Recording:> Run /transcribe <subject> <recording> with slug <slug> (it runs /clean).

<file> → expected <slug> (<date>)
...

Lesson numbers: file-name digits are unreliable. Confirm each from the source's own heading or
date and from continuity with the previous lesson (<last done slug> = <its date>, <what it
stopped at, if known>). If they contradict the expected number and continuity can't settle it,
stop and report.

Format: follow <a finished <slug>_source.md in this subject> exactly.

Those skills write <slug>_issues.md as /clean step 4 defines it (.claude/skills/clean/SKILL.md);
don't run them again. Add to the issues file, in that format, any lesson number or date doubt the
check above finds. Flag, never silently fix the teacher.

Write only your own files. Helper scripts go in your
scratchpad under a name unique to you, never in the repo; never delete a file you didn't create (other agents work
in the repo). Disk is limited: don't copy inputs, and delete rendered page images and temporary
audio when done.

Final report, concise, per lesson: confirmed number and date, pages or duration, where the
teacher seems wrong (its `Pending.` lines in <slug>_issues.md), and anything awaiting the user.
```

## 3. As each agent finishes

- A range worker: once every range of its PDF is done, queue the join agent; nothing to report.
  An agent that reports `scan: <N> pages` for a PDF routed as text: split that PDF as Batches says.
- Check its files exist (`<slug>_source.md`, `_issues.md`). A missing
  issues file: write it from the agent's report before moving on.
- Start the next batch, then report the finished one to the user in a few lines: a per-lesson
  table (date, pages/duration, flags), where the teacher seems wrong (its `Pending.` lines), and
  what awaits the user.

## 4. Final report

When the queue is empty: what was extracted (slugs per subject), anything skipped, every open
question for the user (dates, numbering, claims to check), and the next step: `/new-deck` on the
earliest new lesson of each subject. Leave the files uncommitted unless the user asks.
