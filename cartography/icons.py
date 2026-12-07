#!/usr/bin/env python3
"""Compatibility shim re-exporting station icons from `rt_plot.icons`."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT_DIR / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from rt_plot.icons import ICONS, export_icons_json  # noqa: E402, F401

if __name__ == "__main__":
    export_icons_json(Path(__file__).resolve().parent / "icons.json")
