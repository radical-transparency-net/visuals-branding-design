#!/usr/bin/env python3
"""Pure geometric SVG station icons for Radical Transparency hex-lace maps.

Each icon is centered at (0, 0) within a [-8.5, +8.5] local coordinate box
and uses CSS classes `icon-stroke` and `icon-fill` so colors adapt cleanly to
both light and dark themes.
"""

from __future__ import annotations

import json
from pathlib import Path

ICONS: dict[str, str] = {
    # Diamond frame + central lace pin dot
    "resource": (
        '<polygon class="icon-stroke" points="0,-7.5 7.5,0 0,7.5 -7.5,0" stroke-width="1.6"/>'
        '<circle class="icon-fill" cx="0" cy="0" r="2.1"/>'
    ),
    # Concentric ring + 4 cardinal ticks (abstract concept / interchange)
    "concept": (
        '<circle class="icon-stroke" cx="0" cy="0" r="4.6" stroke-width="1.65"/>'
        '<circle class="icon-fill" cx="0" cy="0" r="1.6"/>'
        '<line class="icon-stroke" x1="0" y1="-8.0" x2="0" y2="-5.8" stroke-width="1.5"/>'
        '<line class="icon-stroke" x1="0" y1="5.8" x2="0" y2="8.0" stroke-width="1.5"/>'
        '<line class="icon-stroke" x1="-8.0" y1="0" x2="-5.8" y2="0" stroke-width="1.5"/>'
        '<line class="icon-stroke" x1="5.8" y1="0" x2="8.0" y2="0" stroke-width="1.5"/>'
    ),
    # Folded-corner document outline (representation variant)
    "representation": (
        '<path class="icon-stroke" d="M -5.5 -7.5 H 1.8 L 5.5 -3.8 V 7.5 H -5.5 Z" stroke-width="1.6"/>'
        '<path class="icon-stroke" d="M 1.8 -7.5 V -3.8 H 5.5" stroke-width="1.4"/>'
        '<line class="icon-stroke" x1="-3.0" y1="0.8" x2="3.0" y2="0.8" stroke-width="1.4"/>'
        '<line class="icon-stroke" x1="-3.0" y1="3.8" x2="2.0" y2="3.8" stroke-width="1.4"/>'
    ),
    # Persistent anchor emblem (PID / DOI)
    "pid": (
        '<circle class="icon-stroke" cx="0" cy="-5.2" r="2.1" stroke-width="1.55"/>'
        '<line class="icon-stroke" x1="0" y1="-3.1" x2="0" y2="7.0" stroke-width="1.65"/>'
        '<line class="icon-stroke" x1="-3.8" y1="-0.8" x2="3.8" y2="-0.8" stroke-width="1.55"/>'
        '<path class="icon-stroke" d="M -6.2 2.4 A 6.4 6.4 0 0 0 6.2 2.4" stroke-width="1.65"/>'
    ),
    # Specification / profile seal with checkmark
    "profile": (
        '<polygon class="icon-stroke" points="0,-7.8 6.8,-3.9 6.8,3.9 0,7.8 -6.8,3.9 -6.8,-3.9" stroke-width="1.5"/>'
        '<path class="icon-stroke" d="M -3.4 0.2 L -1.0 2.7 L 3.8 -2.5" stroke-width="1.75"/>'
    ),
    # Structured metadata record (3 dotted key-value lines)
    "metadata": (
        '<circle class="icon-fill" cx="-5.5" cy="-4.2" r="1.25"/>'
        '<line class="icon-stroke" x1="-2.2" y1="-4.2" x2="6.0" y2="-4.2" stroke-width="1.6"/>'
        '<circle class="icon-fill" cx="-5.5" cy="0.0" r="1.25"/>'
        '<line class="icon-stroke" x1="-2.2" y1="0.0" x2="6.0" y2="0.0" stroke-width="1.6"/>'
        '<circle class="icon-fill" cx="-5.5" cy="4.2" r="1.25"/>'
        '<line class="icon-stroke" x1="-2.2" y1="4.2" x2="4.2" y2="4.2" stroke-width="1.6"/>'
    ),
    # Three-node lace linkset triad
    "linkset": (
        '<line class="icon-stroke" x1="0" y1="-5.6" x2="-5.4" y2="4.4" stroke-width="1.5"/>'
        '<line class="icon-stroke" x1="0" y1="-5.6" x2="5.4" y2="4.4" stroke-width="1.5"/>'
        '<line class="icon-stroke" x1="-5.4" y1="4.4" x2="5.4" y2="4.4" stroke-width="1.5"/>'
        '<circle class="icon-fill" cx="0" cy="-5.6" r="2.1"/>'
        '<circle class="icon-fill" cx="-5.4" cy="4.4" r="2.1"/>'
        '<circle class="icon-fill" cx="5.4" cy="4.4" r="2.1"/>'
    ),
    # API curly-brace endpoint
    "api": (
        '<path class="icon-stroke" d="M -2.5 -6.5 C -5.0 -6.5 -4.8 -2.0 -7.0 0.0 C -4.8 2.0 -5.0 6.5 -2.5 6.5" stroke-width="1.7"/>'
        '<path class="icon-stroke" d="M 2.5 -6.5 C 5.0 -6.5 4.8 -2.0 7.0 0.0 C 4.8 2.0 5.0 6.5 2.5 6.5" stroke-width="1.7"/>'
        '<circle class="icon-fill" cx="0" cy="0" r="1.7"/>'
    ),
    # Geometric slice / funnel for subset queries
    "subset": (
        '<polygon class="icon-stroke" points="-6.8,-6.0 6.8,-6.0 2.0,0.4 2.0,6.6 -2.0,4.8 -2.0,0.4" stroke-width="1.6"/>'
    ),
    # 2x2 catalog / registry grid
    "catalog": (
        '<rect class="icon-stroke" x="-6.4" y="-6.4" width="5.0" height="5.0" rx="1.0" stroke-width="1.5"/>'
        '<rect class="icon-stroke" x="1.4" y="-6.4" width="5.0" height="5.0" rx="1.0" stroke-width="1.5"/>'
        '<rect class="icon-stroke" x="-6.4" y="1.4" width="5.0" height="5.0" rx="1.0" stroke-width="1.5"/>'
        '<rect class="icon-stroke" x="1.4" y="1.4" width="5.0" height="5.0" rx="1.0" stroke-width="1.5"/>'
    ),
    # 1-to-3 branching sitemap tree
    "sitemap": (
        '<rect class="icon-fill" x="-2.0" y="-7.2" width="4.0" height="3.2" rx="0.8"/>'
        '<path class="icon-stroke" d="M 0 -4.0 V -0.4 M -5.6 -0.4 H 5.6 M -5.6 -0.4 V 3.4 M 0 -0.4 V 3.4 M 5.6 -0.4 V 3.4" stroke-width="1.5"/>'
        '<circle class="icon-fill" cx="-5.6" cy="5.0" r="1.7"/>'
        '<circle class="icon-fill" cx="0" cy="5.0" r="1.7"/>'
        '<circle class="icon-fill" cx="5.6" cy="5.0" r="1.7"/>'
    ),
    # Origin gate / host pillar (/robots.txt)
    "robots": (
        '<path class="icon-stroke" d="M -6.8 6.5 H 6.8 M -5.0 6.5 V -3.5 L 0 -6.8 L 5.0 -3.5 V 6.5" stroke-width="1.6"/>'
        '<rect class="icon-fill" x="-1.6" y="0.5" width="3.2" height="6.0" rx="0.6"/>'
    ),
    # Timeline arc + nodes (version / history)
    "version": (
        '<path class="icon-stroke" d="M -5.8 -2.8 A 6.6 6.6 0 1 1 -5.8 3.2" stroke-width="1.65"/>'
        '<path class="icon-stroke" d="M -7.6 -1.4 L -5.8 -3.4 L -3.4 -2.2" stroke-width="1.5"/>'
        '<circle class="icon-fill" cx="0" cy="0" r="1.9"/>'
    ),
    # Bold crimson cross (deprecated / anti-pattern)
    "deprecated": (
        '<line class="icon-deprecated" x1="-5.6" y1="-5.6" x2="5.6" y2="5.6" stroke-width="2.4"/>'
        '<line class="icon-deprecated" x1="5.6" y1="-5.6" x2="-5.6" y2="5.6" stroke-width="2.4"/>'
    ),
}


def export_icons_json(out_path: Path) -> None:
    """Export normalized icon SVG snippets for downstream JS/TS tooling."""
    out_path.write_text(json.dumps(ICONS, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    export_icons_json(Path(__file__).resolve().parent / "icons.json")
