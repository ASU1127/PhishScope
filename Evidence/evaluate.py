"""Evaluate a frozen PhishScope release on the original UCI 967 ZIP, offline.

Usage: python evaluate.py path/to/PhishScope path/to/uci-967.zip
Prerequisites: Python 3.10+, Node 20+ and npm ci in the PhishScope directory.
See the credit and the test population notes in README.txt. Only aggregate
counts leave this process. Do not navigate to addresses in the corpus.
"""
import csv
import hashlib
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
if len(sys.argv) != 3:
    sys.exit(__doc__)
project = Path(sys.argv[1]).resolve(strict=True)
archive = Path(sys.argv[2]).resolve(strict=True)
expected = "0a639fd03aea6308c5b1c10c92aa23c2ce1505447a9137271865cd0badc9a59a"
if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
    sys.exit("Expected the pinned original UCI 967 archive.")
if not (project / "node_modules" / "esbuild").is_dir():
    sys.exit("First run npm ci in the PhishScope source directory.")

with zipfile.ZipFile(archive) as z:
    items = [x for x in z.infolist() if x.filename.lower().endswith(".csv")]
    if len(items) != 1 or items[0].file_size > 100_000_000:
        sys.exit("Unexpected ZIP contents.")
    with z.open(items[0]) as raw, subprocess.Popen(
        ["node", str(HERE / "evaluate.mjs")], cwd=project, stdin=subprocess.PIPE
    ) as task:
        reader = csv.DictReader(io.TextIOWrapper(raw, "utf-8-sig", newline=""))
        for row in reader:
            task.stdin.write((json.dumps([row["label"], row["URL"]]) + "\n").encode("ascii"))
        task.stdin.close()
        if task.wait():
            sys.exit("Evaluation did not complete.")
