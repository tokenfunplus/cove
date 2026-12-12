"""Rebuild the offline Chinese/English term index from a CC-CEDICT .txt.gz export."""
import gzip
import re
import sys
from collections import defaultdict
from pathlib import Path

# Keep short translations suitable for matching a term in an App description.
# Exclude names, pronunciation notes, examples and definitions written as prose.
terms = defaultdict(set)
with gzip.open(sys.argv[1], "rt", encoding="utf-8-sig") as source:
    for line in source:
        match = re.match(r"^(\S+) (\S+) \[[^\]]+\] /(.+)/$", line.rstrip())
        if not match:
            continue
        traditional, simplified, definitions = match.groups()
        if not re.fullmatch(r"[\u3400-\u9fff]{2,8}", simplified):
            continue
        for gloss in re.split(r"[/;]", definitions):
            gloss = re.sub(r"^\([^()]+\)\s*", "", gloss.strip()).removeprefix("to ")
            if re.fullmatch(r"[a-z]+(?:[ -][a-z]+){0,2}", gloss):
                for spelling in (traditional, simplified):
                    terms[spelling].add(gloss)

output = Path(__file__).resolve().parents[1] / "services/local-service/internal/chat/terms/zh-en.tsv.gz"
rows = (word + "\t" + "|".join(sorted(glosses)) + "\n"
        for word, glosses in sorted(terms.items()) if len(glosses) <= 5)
with output.open("wb") as target, gzip.GzipFile(filename="", fileobj=target, mode="wb", mtime=0) as compressed:
    for row in rows:
        compressed.write(row.encode("utf-8"))
