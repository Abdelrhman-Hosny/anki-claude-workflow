"""Extract a text-layer PDF into a source transcript with one `## <HEADING> <n>` section per page.

Usage: HEADING=p. python3 -I engine/pdf_text.py <pdf> [<first page> [<last page>]]   (HEADING defaults to "p.")
pdftotext's default mode keeps right-to-left word order; -layout and -raw scramble it.
"""
import os
import re
import subprocess
import sys
import unicodedata

BIDI_CONTROLS = re.compile("[‎‏‪-‮⁦-⁩]")
MIRRORED = str.maketrans("()[]{}", ")(][}{")
PUNCT_BEFORE_WORD = re.compile(r"(\S) ([,;:.!?])(?=\S)")


def is_rtl(line):
    return any(unicodedata.bidirectional(c) in ("R", "AL") for c in line)


def clean(line):
    # NFKC: shaped glyphs (presentation forms) → base letters; also splits ligatures.
    line = BIDI_CONTROLS.sub("", unicodedata.normalize("NFKC", line)).strip()
    if not line or all(unicodedata.category(c).startswith("M") or c.isspace() for c in line):
        return ""
    # pdftotext emits a right-to-left line's brackets mirrored and its punctuation before the word it follows.
    if is_rtl(line):
        line = PUNCT_BEFORE_WORD.sub(r"\1\2 ", line.translate(MIRRORED))
    return line


pdf = sys.argv[1]
pages = int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", pdf], capture_output=True, text=True, check=True).stdout)[1])
page_args = [int(a) for a in sys.argv[2:4]]
first, last = (page_args[0], page_args[-1]) if page_args else (1, pages)
for n in range(first, last + 1):
    text = subprocess.run(["pdftotext", "-f", str(n), "-l", str(n), pdf, "-"], capture_output=True, text=True, check=True).stdout
    lines = [l for l in (clean(l) for l in text.splitlines()) if l]
    print(f"## {os.environ.get('HEADING', 'p.')} {n}\n\n" + "\n".join(lines) + "\n")
