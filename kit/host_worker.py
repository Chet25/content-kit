"""One local Laravel subprocess. No inherited application configuration required."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from import_docx import worker, PackageError

if __name__ == "__main__":
    try:
        result = worker(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
    except PackageError as error:
        result = dict(state="failed", reason=error.code)
    except (MemoryError, RecursionError):
        result = dict(state="failed", reason="LIMIT_EXCEEDED")
    print(json.dumps(result))
