#!/usr/bin/env python3
"""Decode the packed BLOCK DATA CHECK_CIF from platon.f back into check.def text.

Faithfully replicates PLATON's PLA277 decoder:
  each positive integer encodes 4 ASCII chars (big-endian);
  -1 -> '#' + 77 '=' separator line
  -2 -> 80 spaces (blank line)
  -3 -> flush the accumulated partial line
  a line is flushed once 80 chars accumulate.
"""
import re
import sys

SRC = sys.argv[1] if len(sys.argv) > 1 else "platon.f"
OUT = sys.argv[2] if len(sys.argv) > 2 else "check.def"

with open(SRC, "r", errors="replace") as f:
    lines = f.readlines()

start = None
for i, ln in enumerate(lines):
    # match the real statement line, not a reference inside a FORMAT string
    if re.match(r"^\s*BLOCK DATA CHECK_CIF\s*$", ln):
        start = i
        break
assert start is not None, "BLOCK DATA CHECK_CIF not found"

end = None
for i in range(start + 1, len(lines)):
    if lines[i].strip() == "END":
        end = i
        break
assert end is not None, "END of BLOCK DATA not found"

block = lines[start:end + 1]

nums = []
for ln in block:
    s = ln.strip()
    if s.startswith("DATA") or s.startswith("*"):
        s = re.sub(r"^DATA\s*\(ICK\(I\),\s*I\s*=\s*\d+\s*,\s*\d+\)\s*/?", "", s)
        s = s.strip()
        # strip the Fortran continuation marker '*' glued to the first value
        if s.startswith("*"):
            s = s[1:].strip()
        if not s:
            continue
        for tok in s.split(","):
            tok = tok.strip()
            if re.fullmatch(r"-?\d+", tok):
                nums.append(int(tok))

print(f"Extracted {len(nums)} integers from BLOCK DATA", file=sys.stderr)


def decode_int(n):
    c1 = (n >> 24) & 0xFF
    c2 = (n >> 16) & 0xFF
    c3 = (n >> 8) & 0xFF
    c4 = n & 0xFF
    return "".join(chr(b) for b in (c1, c2, c3, c4))


# Replicate PLA277 reconstruction
final = []
buf = ""          # accumulated chars for the current line
for n in nums:
    if n == 0:
        break      # end of data
    elif n == -1:
        final.append("#" + "=" * 77)
        buf = ""
    elif n == -2:
        final.append(" " * 80)
        buf = ""
    elif n == -3:
        final.append(buf)
        buf = ""
    else:
        buf += decode_int(n)
        if len(buf) >= 80:
            final.append(buf[:80])
            buf = ""
if buf:
    final.append(buf)

with open(OUT, "w") as f:
    f.write("\n".join(final) + "\n")

print(f"Wrote {len(final)} lines to {OUT}", file=sys.stderr)
