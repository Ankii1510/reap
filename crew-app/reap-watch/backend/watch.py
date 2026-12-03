"""Weekly job: run the watch and save the digest for the triage agent. No model involved.

    python3 backend/watch.py            run, write data/agent/digest.json, print one line
    python3 backend/watch.py --offline  same, without the vulnerability check

Exit code 0 when the run finished (even if it found something); 1 when the tool itself
could not run or every repository failed. The agent reads the file; nothing here talks to a model.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import core  # noqa: E402


def main(argv: list[str]) -> int:
    if any(a not in ("--offline",) for a in argv):
        print("usage: watch.py [--offline]", file=sys.stderr)
        return 2
    result = core.execute_run(offline="--offline" in argv)
    print(f"reap-watch run: exit {result['exitCode']} ({result['meaning']}) {result['summary']}")
    return 0 if result["exitCode"] in (0, 1) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
