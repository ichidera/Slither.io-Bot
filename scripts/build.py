#!/usr/bin/env python3
"""Build the single-file trainer bundle from the source modules.

The browser trainer is distributed as one script so the userscript,
bookmarklet and Playwright tests all load exactly the same runtime. The
source is grouped by concern under ``src/trainer/``; this script
concatenates the modules in dependency order into ``dist/trainer.js``.

Usage:
    python scripts/build.py
    python scripts/build.py --check
"""

from __future__ import annotations

import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src" / "trainer"
BUNDLE = ROOT / "dist" / "trainer.js"

MODULES = [
    "core/00-foundation.js",
    "world/10-world.js",
    "world/15-map.js",
    "strategy/20-hunt.js",
    "strategy/25-feed.js",
    "strategy/30-planner.js",
    "interface/40-control.js",
    "interface/50-panel.js",
    "interface/55-start.js",
    "interface/60-input.js",
    "runtime/70-main.js",
]


def build() -> str:
    missing = [name for name in MODULES if not (SRC / name).is_file()]
    if missing:
        raise SystemExit("missing source modules: " + ", ".join(missing))
    return "".join((SRC / name).read_text(encoding="utf-8") for name in MODULES)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="fail if the generated bundle differs from the source modules",
    )
    args = parser.parse_args()
    text = build()
    if args.check:
        current = (
            BUNDLE.read_text(encoding="utf-8") if BUNDLE.is_file() else None
        )
        if current != text:
            print("dist/trainer.js is stale; run: python scripts/build.py")
            return 1
        print("dist/trainer.js is current")
        return 0
    BUNDLE.parent.mkdir(parents=True, exist_ok=True)
    BUNDLE.write_text(text, encoding="utf-8")
    print(f"wrote {BUNDLE} ({len(text)} chars)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
