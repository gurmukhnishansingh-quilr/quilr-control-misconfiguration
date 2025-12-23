from pathlib import Path
import sys

deps_path = Path(__file__).resolve().parents[2] / ".deps"
if deps_path.exists() and str(deps_path) not in sys.path:
    sys.path.insert(0, str(deps_path))

from .cli import main


if __name__ == "__main__":
    raise SystemExit(main())
