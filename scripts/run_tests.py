"""Run the complete offline trainer regression suite.

    python scripts/run_tests.py
    python scripts/run_tests.py --headed
    python scripts/run_tests.py --quick

The production browser launcher is ``slither_bot.py``; this script only runs
the offline local-fixture suites.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = Path(__file__).resolve().parent
SUITES = ROOT / "tests" / "trainer" / "suites"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--headed", action="store_true")
    parser.add_argument(
        "--quick",
        action="store_true",
        help="shorten the closed-loop scenarios to 4 seconds",
    )
    args = parser.parse_args()

    build = subprocess.run(
        [sys.executable, str(SCRIPTS / "build.py")],
        cwd=ROOT,
    )
    if build.returncode:
        return build.returncode

    browser_args = ["--headed"] if args.headed else []
    commands = [
        [sys.executable, str(SUITES / "test_modes.py"), *browser_args]
        + (["--seconds", "4"] if args.quick else []),
        [sys.executable, str(SUITES / "test_takeover.py"), *browser_args],
        [sys.executable, str(SUITES / "test_hunt_radar.py"), *browser_args],
        [sys.executable, str(SUITES / "test_launcher.py"), *browser_args],
        [sys.executable, str(SUITES / "test_panel.py"), *browser_args],
        [sys.executable, str(SUITES / "bench.py"), *browser_args],
    ]

    for command in commands:
        print("\n$", " ".join(command))
        completed = subprocess.run(command, cwd=ROOT)
        if completed.returncode:
            return completed.returncode
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
