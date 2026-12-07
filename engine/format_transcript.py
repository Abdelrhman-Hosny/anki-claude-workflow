"""Turn a Scribe raw.json into paragraphs with start times.

A paragraph ends on a speaker change, a long pause, or the first sentence end after about a minute.
Bare hesitation sounds (uh, um, erm) are dropped.
"""
import json
import re
import sys

PAUSE_SECS = 2.0
PARAGRAPH_SECS = 60
SENTENCE_ENDS = (".", "?", "!")
FILLER = re.compile(r"(?:u+h+|u+m+|e+r+m*|h+m+)[,.]*", re.I)


def timestamp(seconds):
    h, rest = divmod(int(seconds), 3600)
    return f"{h}:{rest // 60:02d}:{rest % 60:02d}"


words = json.load(open(sys.argv[1]))["words"]
turns = []
for w in words:
    if w["type"] == "spacing":
        if turns:
            turns[-1]["text"] += w["text"]
        continue
    if (
        not turns
        or w.get("speaker_id") != turns[-1]["speaker"]
        or w["start"] - turns[-1]["end"] > PAUSE_SECS
        or (turns[-1]["end"] - turns[-1]["start"] > PARAGRAPH_SECS and turns[-1]["text"].rstrip().endswith(SENTENCE_ENDS))
    ):
        turns.append({"speaker": w.get("speaker_id"), "start": w["start"], "text": ""})
    if not FILLER.fullmatch(w["text"]):
        turns[-1]["text"] += w["text"]
    turns[-1]["end"] = w["end"]

for t in turns:
    print(f"[{timestamp(t['start'])}] {t['speaker']}: {re.sub(' {2,}', ' ', t['text'].strip())}\n")
