"""Unit tests for minimalist UML architecture & domain diagrams (`diagrams/`)."""

from __future__ import annotations

import sys
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DIAGRAMS_DIR = ROOT_DIR / "diagrams"
if str(DIAGRAMS_DIR) not in sys.path:
    sys.path.insert(0, str(DIAGRAMS_DIR))

from generate_diagrams import render_overview_svg, render_profile_subjects_svg  # noqa: E402


class DiagramsRenderTests(unittest.TestCase):
    def test_profile_subjects_renders_valid_svg_both_themes(self) -> None:
        for theme in ("light", "dark"):
            svg_str = render_profile_subjects_svg(theme=theme)
            root = ET.fromstring(svg_str)
            self.assertTrue(root.tag.endswith("svg"))
            self.assertIn("URI", svg_str)
            self.assertIn("Representation", svg_str)
            self.assertIn("«conformsTo»", svg_str)

    def test_overview_renders_valid_svg_both_themes(self) -> None:
        for theme in ("light", "dark"):
            svg_str = render_overview_svg(theme=theme)
            root = ET.fromstring(svg_str)
            self.assertTrue(root.tag.endswith("svg"))
            self.assertIn("RADICAL TRANSPARENCY PATTERN SUITE", svg_str)
            self.assertIn("RFC 9264", svg_str)
            self.assertIn("SignMap", svg_str)


if __name__ == "__main__":
    unittest.main()
