#!/usr/bin/env python3
"""Compatibility shim delegating to `rt_plot.cli` (`render` subcommand)."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT_DIR / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from rt_plot.cli import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main(["render", *sys.argv[1:]]))
