"""Where the pipeline reads and writes. Raw inputs and intermediate files are not committed."""
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"      # calendar.html and nips2026.json go here (see README.md)
WORK = HERE / "work"    # intermediate files
OUT = HERE.parent / "public" / "data" / "program.csv"
WORK.mkdir(exist_ok=True)
