#!/usr/bin/env python3
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
for extra in (ROOT / "src", ROOT / ".deps"):
    if extra.exists() and str(extra) not in sys.path:
        sys.path.insert(0, str(extra))

from quilr_monitor.cli import main

if __name__ == "__main__":
    raise SystemExit(main())
