"""Count exact source text, without overhead for paths, prompts or separators."""
from pathlib import Path
import csv
import hashlib
import io
import sys
import tiktoken

here = Path(__file__).resolve().parent
root = here.parents[1]
enc = tiktoken.get_encoding("o200k_base")
groups = {
    "TypeScript": [*root.glob("mapper/**/*.ts"), root / "register.ts"],
    "Rattle": list(root.glob("mapper/**/*.rt")),
    "proofs_and_tests": [
        *root.glob("formal/bodies/*.ts"), *root.glob("formal/bodies/*.antt.in"),
        *root.glob("formal/bodies/*.syntax"), *root.glob("formal/native/*.rt"),
        *root.glob("formal/native/*.sh"),
        *root.glob("formal/*.mjs"), *root.glob("formal/*.antt.in"),
        *root.glob("scripts/test-*.mjs"), root / "test.mjs", root / "bun.test.mjs",
    ],
    "tooling": [
        root / "scripts" / name for name in
        ("node-entry.mjs", "setup-antt.sh", "prove.mjs", "native.mjs")
    ],
}
output = io.StringIO()
table = csv.writer(output, lineterminator="\n")
table.writerow(["group", "file", "bytes", "tokens", "sha256"])
total = 0
for group, paths in groups.items():
    subtotal = 0
    for path in sorted(paths):
        data = path.read_bytes()
        n = len(enc.encode_ordinary(data.decode("utf-8")))
        table.writerow([group, path.relative_to(root).as_posix(), len(data), n, hashlib.sha256(data).hexdigest()])
        subtotal += n
    total += subtotal
    print(group, subtotal)
print("Total", total)
target = here / "current-tokens.csv"
if "--check" in sys.argv:
    if target.read_bytes() != output.getvalue().encode():
        sys.exit("Source or count changed. Review before replacing the measurement.")
else:
    target.write_bytes(output.getvalue().encode())
