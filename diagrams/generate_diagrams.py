#!/usr/bin/env python3
"""Deterministic generator for minimalist UML architecture & domain diagrams (`diagrams/`).

Renders light and dark (`-inverse`) vector SVGs and raster PNGs for:
  - `rt-patterns-profile-subjects` (UML Class Diagram — Grammar C)
  - `rt-patterns-overview` (UML Package / Dependency Map — Grammar B)

Reuses the 60-degree *tullegrond* backdrop mesh, filleted polyline builder, lattice angle
verifier, and canonical surface/font tokens from `rt_plot`, while strictly preserving
standard UML node shapes, arrowheads, and non-`rel=` semantic palettes.
"""

from __future__ import annotations

import argparse
import html
import math
import shutil
import sys
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT_DIR / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from rt_plot.lattice import Point, build_filleted_path, fmt, hex_to_px, is_lattice_angle  # noqa: E402
from rt_plot.render_svg import build_backdrop_mesh, rasterize_png, render_multilines  # noqa: E402
from rt_plot.tokens import Tokens, load_tokens  # noqa: E402

SQRT3 = math.sqrt(3.0)
DIAGRAMS_DIR = Path(__file__).resolve().parent
SVG_DIR = DIAGRAMS_DIR / "svg"
PNG_DIR = DIAGRAMS_DIR / "png"


@dataclass(frozen=True)
class ThemePalette:
    """Self-contained literal colors per diagram theme (safe for librsvg & browsers)."""

    bg: str
    ink: str
    muted: str
    card_bg: str
    card_stroke: str
    mesh_stroke: str
    mesh_opacity: float
    mesh_pin_opacity: float
    pkg_fill: str
    pkg_stroke: str
    rt_accent: str
    rt_pkg_fill: str
    rt_card_fill: str
    dep_top: str
    dep_rt: str
    uml_struct: str
    uml_rel: str
    uml_blue: str
    uml_red: str


THEMES: dict[str, ThemePalette] = {
    "light": ThemePalette(
        bg="#ffffff",
        ink="#0b1c30",
        muted="#455264",
        card_bg="#ffffff",
        card_stroke="#64748b",
        mesh_stroke="#0b1c30",
        mesh_opacity=0.065,
        mesh_pin_opacity=0.11,
        pkg_fill="#0b1c30",
        pkg_stroke="#64748b",
        rt_accent="#0051d5",
        rt_pkg_fill="#0051d5",
        rt_card_fill="#f8f9ff",
        dep_top="#64748b",
        dep_rt="#2b5ca8",
        uml_struct="#526072",
        uml_rel="#0b1c30",
        uml_blue="#0051d5",
        uml_red="#c2364a",
    ),
    "dark": ThemePalette(
        bg="#0b1c30",
        ink="#eef4ff",
        muted="#9db0ca",
        card_bg="#10243d",
        card_stroke="#7d93b2",
        mesh_stroke="#dbe8ff",
        mesh_opacity=0.08,
        mesh_pin_opacity=0.13,
        pkg_fill="#dbe8ff",
        pkg_stroke="#7d93b2",
        rt_accent="#6ea8ff",
        rt_pkg_fill="#6ea8ff",
        rt_card_fill="#132b49",
        dep_top="#8aa0be",
        dep_rt="#7daef8",
        uml_struct="#9db0ca",
        uml_rel="#eef4ff",
        uml_blue="#6ea8ff",
        uml_red="#ff7b89",
    ),
}


def assert_lattice_polyline(pts: list[Point], name: str) -> None:
    """Verify every consecutive segment adheres to `{0, +-60, +-90, +-120, 180}` deg."""
    for idx, (a, b) in enumerate(zip(pts, pts[1:])):
        dx, dy = b[0] - a[0], b[1] - a[1]
        if math.hypot(dx, dy) < 1e-6:
            raise ValueError(f"Zero-length segment in {name!r} at index {idx}")
        if not is_lattice_angle(dx, dy, tol_deg=0.6):
            ang = math.degrees(math.atan2(dy, dx))
            raise ValueError(f"Off-lattice segment in {name!r} seg {idx}: {ang:.2f} deg")


def marker_defs(pal: ThemePalette) -> str:
    """Build explicit-color SVG `<marker>` definitions compatible with `rsvg-convert`."""
    specs = [
        ("open-struct", pal.uml_struct, "open"),
        ("open-rel", pal.uml_rel, "open"),
        ("open-blue", pal.uml_blue, "open"),
        ("open-red", pal.uml_red, "open"),
        ("open-dep-top", pal.dep_top, "open"),
        ("open-dep-rt", pal.dep_rt, "open"),
        ("hollow-tri-struct", pal.uml_struct, "tri"),
        ("diamond-rel", pal.uml_rel, "diamond"),
        ("diamond-blue", pal.uml_blue, "diamond"),
        ("diamond-red", pal.uml_red, "diamond"),
    ]
    out: list[str] = []
    for mid, color, kind in specs:
        if kind == "open":
            out.append(
                f'<marker id="{mid}" viewBox="0 0 12 12" refX="10" refY="6" '
                f'markerWidth="8.5" markerHeight="8.5" orient="auto-start-reverse">'
                f'<path d="M 2 2 L 10 6 L 2 10" fill="none" stroke="{color}" '
                f'stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>'
                f"</marker>"
            )
        elif kind == "tri":
            out.append(
                f'<marker id="{mid}" viewBox="0 0 14 14" refX="12.5" refY="7" '
                f'markerWidth="10.5" markerHeight="10.5" orient="auto-start-reverse">'
                f'<path d="M 2 2 L 12.5 7 L 2 12 Z" fill="{pal.bg}" stroke="{color}" '
                f'stroke-width="1.6" stroke-linejoin="round"/>'
                f"</marker>"
            )
        else:
            out.append(
                f'<marker id="{mid}" viewBox="0 0 16 10" refX="1.2" refY="5" '
                f'markerWidth="11" markerHeight="7.5" orient="auto">'
                f'<path d="M 1.2 5 L 7.5 1.3 L 13.8 5 L 7.5 8.7 Z" fill="{color}" '
                f'stroke="{color}" stroke-width="0.9" stroke-linejoin="round"/>'
                f"</marker>"
            )
    return "\n    ".join(out)


def svg_shell(
    width: int,
    height: int,
    pal: ThemePalette,
    css_extra: str,
    body_layers: str,
    grid_r: float = 26.0,
    origin_x: float | None = None,
    origin_y: float | None = None,
) -> str:
    """Wrap diagram layers with shared dual-polarity CSS, defs, and faded tullegrond."""
    dx = SQRT3 * grid_r
    ox = (0.5 * (width - round(width / dx) * dx)) if origin_x is None else origin_x
    oy = (0.5 * grid_r) if origin_y is None else origin_y
    mesh_d, mesh_pins = build_backdrop_mesh(width, height, ox, oy, grid_r)

    mono_font = "'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace"
    sans_font = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif"

    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}">
  <style>
  .canvas-bg {{ fill: {pal.bg}; }}
  .mesh-line {{ fill: none; stroke: {pal.mesh_stroke}; stroke-opacity: {pal.mesh_opacity}; stroke-linecap: round; stroke-linejoin: round; }}
  .mesh-pin {{ fill: {pal.mesh_stroke}; fill-opacity: {pal.mesh_pin_opacity}; }}
  .title-text {{ font-family: {sans_font}; font-size: 14.5px; font-weight: 700; letter-spacing: -0.01em; fill: {pal.ink}; }}
  .subtitle-text {{ font-family: {mono_font}; font-size: 10.5px; font-weight: 500; fill: {pal.muted}; }}
  .halo-line {{ fill: none; stroke: {pal.bg}; stroke-linecap: round; stroke-linejoin: round; }}
  .uml-label-halo {{ font-family: {mono_font}; font-size: 11px; font-weight: 600; fill: none; stroke: {pal.bg}; stroke-width: 4.5px; stroke-linejoin: round; stroke-linecap: round; }}
  .uml-label {{ font-family: {mono_font}; font-size: 11px; font-weight: 600; }}
  .uml-card-halo {{ font-family: {mono_font}; font-size: 10.5px; font-weight: 700; fill: none; stroke: {pal.bg}; stroke-width: 4px; stroke-linejoin: round; stroke-linecap: round; }}
  .uml-card {{ font-family: {mono_font}; font-size: 10.5px; font-weight: 700; fill: {pal.ink}; }}
  {css_extra}
  </style>
  <defs>
    <radialGradient id="mesh-vignette" cx="50%" cy="50%" r="68%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#262626"/>
    </radialGradient>
    <mask id="mesh-fade-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="{width}" height="{height}">
      <rect x="0" y="0" width="{width}" height="{height}" fill="url(#mesh-vignette)"/>
    </mask>
    {marker_defs(pal)}
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="{width}" height="{height}" rx="10"/>
  <g id="layer-tullegrond" mask="url(#mesh-fade-mask)">
    <path class="mesh-line" stroke-width="0.7" d="{mesh_d}"/>
    <g>{mesh_pins}</g>
  </g>
  {body_layers}
</svg>
'''


# =============================================================================
# Grammar C: rt-patterns-profile-subjects (UML Class Diagram)
# =============================================================================

def render_profile_subjects_svg(theme: str = "light") -> str:
    """Render the 4-class UML diagram snapped directly onto the 60-degree tullegrond grid."""
    pal = THEMES[theme]
    w, h = 700, 436
    grid_r = 24.0
    dx = SQRT3 * grid_r
    origin_x = 350.0 - 8.0 * dx
    origin_y = 62.0

    def gp(col: float, row: float) -> Point:
        px, py = hex_to_px(col, row, grid_r)
        return (origin_x + px, origin_y + py)

    def uml_box(cx: float, cy: float, bw: float, bh: float, title: str, dual_accent: bool = False) -> str:
        x0, y0 = cx - 0.5 * bw, cy - 0.5 * bh
        parts: list[str] = []
        if dual_accent:
            bar_h = 3.5
            parts.append(f'<rect class="uml-class-fill" x="{fmt(x0)}" y="{fmt(y0)}" width="{fmt(bw)}" height="{fmt(bh)}" rx="3"/>')
            parts.append(
                f'<path d="M {fmt(x0 + 3)} {fmt(y0)} H {fmt(cx)} V {fmt(y0 + bar_h)} '
                f'H {fmt(x0)} V {fmt(y0 + 3)} Q {fmt(x0)} {fmt(y0)} {fmt(x0 + 3)} {fmt(y0)} Z" fill="{pal.uml_blue}"/>'
            )
            parts.append(
                f'<path d="M {fmt(cx)} {fmt(y0)} H {fmt(x0 + bw - 3)} Q {fmt(x0 + bw)} {fmt(y0)} {fmt(x0 + bw)} {fmt(y0 + 3)} '
                f'V {fmt(y0 + bar_h)} H {fmt(cx)} Z" fill="{pal.uml_red}"/>'
            )
            parts.append(f'<rect class="uml-class-border" x="{fmt(x0)}" y="{fmt(y0)}" width="{fmt(bw)}" height="{fmt(bh)}" rx="3"/>')
        else:
            parts.append(f'<rect class="uml-class-box" x="{fmt(x0)}" y="{fmt(y0)}" width="{fmt(bw)}" height="{fmt(bh)}" rx="3"/>')
        text_y = cy + (1.5 if dual_accent else 0.0)
        parts.append(render_multilines(title, cx, text_y, "uml-class-title", "middle"))
        return "".join(parts)

    uri_c = gp(8, 0)
    res_c = gp(4, 4)
    prof_c = gp(12, 4)
    repr_c = gp(4, 8)
    half_h = 22.0

    # Nodes (class rectangles centered on even-row hex centers)
    boxes = [
        uml_box(uri_c[0], uri_c[1], 152.0, 44.0, "URI"),
        uml_box(res_c[0], res_c[1], 154.0, 44.0, "Resource"),
        uml_box(prof_c[0], prof_c[1], 154.0, 44.0, "Profile", dual_accent=True),
        uml_box(repr_c[0], repr_c[1], 176.0, 44.0, "Representation"),
    ]

    isa_repr_x = gp(3, 4)[0]
    isa_prof_right_x = gp(11, 4)[0]
    isa_prof_left_x = gp(5, 4)[0]
    red_top_x = gp(13, 4)[0]

    edges: list[tuple[str, list[Point], str, str, float, str]] = [
        # 1. URI -> Resource («identifies») along (5,0) -> (4,2) -> top of Resource
        (
            "uri->resource",
            [(uri_c[0] - 76.0, uri_c[1]), gp(5, 0), gp(4, 2), (res_c[0], res_c[1] - half_h)],
            pal.uml_struct,
            "",
            1.7,
            'marker-end="url(#open-struct)"',
        ),
        # 2. URI -> Profile («identifies») along (11,0) -> (12,2) -> top of Profile
        (
            "uri->profile",
            [(uri_c[0] + 76.0, uri_c[1]), gp(11, 0), gp(12, 2), (prof_c[0], prof_c[1] - half_h)],
            pal.uml_struct,
            "",
            1.7,
            'marker-end="url(#open-struct)"',
        ),
        # 3. Resource ◆──1..*→ Representation along hex boundaries (1,4)->(0,5)->(0,7)->(1,8)
        (
            "resource<>->representation",
            [
                (res_c[0] - 77.0, res_c[1]),
                gp(1, 4),
                gp(0, 5),
                gp(0, 7),
                gp(1, 8),
                (repr_c[0] - 88.0, repr_c[1]),
            ],
            pal.uml_rel,
            "",
            1.8,
            'marker-start="url(#diamond-rel)" marker-end="url(#open-rel)"',
        ),
        # 4. Representation —«is a»→ Resource straight N on exact lattice column 3
        (
            "representation-isa-resource",
            [(isa_repr_x, repr_c[1] - half_h), (isa_repr_x, res_c[1] + half_h)],
            pal.uml_struct,
            "5 4",
            1.7,
            'marker-end="url(#hollow-tri-struct)"',
        ),
        # 5. Profile —«is a»→ Resource along col 11 -> row 6 -> col 5
        (
            "profile-isa-resource",
            [
                (isa_prof_right_x, prof_c[1] + half_h),
                gp(11, 6),
                gp(5, 6),
                (isa_prof_left_x, res_c[1] + half_h),
            ],
            pal.uml_struct,
            "5 4",
            1.7,
            'marker-end="url(#hollow-tri-struct)"',
        ),
        # 6. Resource ◆──«conformsTo»──→ Profile (Blue) along row 4
        (
            "resource<>->profile(blue)",
            [(res_c[0] + 77.0, res_c[1]), (prof_c[0] - 77.0, prof_c[1])],
            pal.uml_blue,
            "",
            2.1,
            'marker-start="url(#diamond-blue)" marker-end="url(#open-blue)"',
        ),
        # 7. Representation ◆──«conformsTo»──→ Profile (Red) along row 8 -> (12,8) -> (13,6) -> col 13
        (
            "representation<>->profile(red)",
            [
                (repr_c[0] + 88.0, repr_c[1]),
                gp(12, 8),
                gp(13, 6),
                (red_top_x, prof_c[1] + half_h),
            ],
            pal.uml_red,
            "",
            2.1,
            'marker-start="url(#diamond-red)" marker-end="url(#open-red)"',
        ),
    ]

    edge_paths: list[str] = []
    for name, pts, color, dash, sw, markers in edges:
        assert_lattice_polyline(pts, f"profile-subjects:{name}")
        d, _ = build_filleted_path(pts, fillet_r=11.5)
        dash_attr = f' stroke-dasharray="{dash}"' if dash else ""
        edge_paths.append(
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{fmt(sw)}" '
            f'stroke-linecap="round" stroke-linejoin="round"{dash_attr} {markers}/>'
        )

    labels = [
        render_multilines("«identifies»", res_c[0] - 12.0, 158.0, "uml-label", "end", fill_style=pal.uml_struct, halo_class="uml-label-halo"),
        render_multilines("«identifies»", prof_c[0] + 12.0, 158.0, "uml-label", "start", fill_style=pal.uml_struct, halo_class="uml-label-halo"),
        render_multilines("«is a»", isa_repr_x + 12.0, 278.0, "uml-label", "start", fill_style=pal.uml_struct, halo_class="uml-label-halo"),
        render_multilines("«is a»", uri_c[0], gp(8, 6)[1] - 13.0, "uml-label", "middle", fill_style=pal.uml_struct, halo_class="uml-label-halo"),
        render_multilines("«conformsTo»", uri_c[0], res_c[1] - 13.0, "uml-label", "middle", fill_style=pal.uml_blue, halo_class="uml-label-halo"),
        render_multilines("1..*", prof_c[0] - 93.0, prof_c[1] + 13.0, "uml-card", "end", halo_class="uml-card-halo"),
        render_multilines("1..*", repr_c[0] - 103.0, repr_c[1] - 14.0, "uml-card", "end", halo_class="uml-card-halo"),
        render_multilines("«conformsTo»", 394.0, repr_c[1] - 13.0, "uml-label", "middle", fill_style=pal.uml_red, halo_class="uml-label-halo"),
    ]

    css_extra = f'''
  .uml-class-box {{ fill: {pal.card_bg}; stroke: {pal.ink}; stroke-width: 1.7; stroke-linejoin: round; }}
  .uml-class-fill {{ fill: {pal.card_bg}; stroke: none; }}
  .uml-class-border {{ fill: none; stroke: {pal.ink}; stroke-width: 1.7; stroke-linejoin: round; }}
  .uml-class-title {{ font-family: 'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace; font-size: 13.5px; font-weight: 700; fill: {pal.ink}; }}
    '''.strip()

    layers = f'''
  <g id="layer-uml-connectors">{"".join(edge_paths)}</g>
  <g id="layer-uml-classes">{"".join(boxes)}</g>
  <g id="layer-uml-labels">{"".join(labels)}</g>
    '''.strip()
    return svg_shell(w, h, pal, css_extra, layers, grid_r=grid_r, origin_x=origin_x, origin_y=origin_y)


# =============================================================================
# Grammar B: rt-patterns-overview (UML Package & Dependency Map)
# =============================================================================

@dataclass(frozen=True)
class StdCard:
    id: str
    cx: float
    cy: float
    title: str
    sub: str = ""
    w: float = 116.0
    h: float = 46.0


def render_overview_svg(theme: str = "light") -> str:
    """Render the minimalist Package/Dependency overview of standards & RT-P01–RT-P10."""
    pal = THEMES[theme]
    w, h = 1170, 718

    def uml_package(
        x: float,
        y: float,
        pw: float,
        ph: float,
        title: str,
        tab_w: float,
        accent: bool = False,
        bottom_title: bool = False,
    ) -> str:
        box_cls = "pkg-box-rt" if accent else "pkg-box"
        tab_cls = "pkg-tab-rt" if accent else "pkg-tab"
        txt_cls = "pkg-title-rt" if accent else "pkg-title"
        if bottom_title:
            return (
                f'<rect class="{box_cls}" x="{fmt(x)}" y="{fmt(y)}" width="{fmt(pw)}" height="{fmt(ph)}" rx="8"/>'
                f'<text class="{txt_cls}" x="{fmt(x + 18)}" y="{fmt(y + ph - 14)}" dominant-baseline="central">'
                f"{html.escape(title)}</text>"
            )
        tab_h = 22.0
        return (
            f'<path class="{tab_cls}" d="M {fmt(x)} {fmt(y + 6)} Q {fmt(x)} {fmt(y)} {fmt(x + 6)} {fmt(y)} '
            f'H {fmt(x + tab_w - 6)} L {fmt(x + tab_w + 4)} {fmt(y + tab_h)} H {fmt(x)} Z"/>'
            f'<path class="{box_cls}" d="M {fmt(x)} {fmt(y + tab_h)} H {fmt(x + pw - 8)} '
            f'Q {fmt(x + pw)} {fmt(y + tab_h)} {fmt(x + pw)} {fmt(y + tab_h + 8)} '
            f'V {fmt(y + ph - 8)} Q {fmt(x + pw)} {fmt(y + ph)} {fmt(x + pw - 8)} {fmt(y + ph)} '
            f'H {fmt(x + 8)} Q {fmt(x)} {fmt(y + ph)} {fmt(x)} {fmt(y + ph - 8)} Z"/>'
            f'<text class="{txt_cls}" x="{fmt(x + 11)}" y="{fmt(y + 11.5)}" dominant-baseline="central">'
            f"{html.escape(title)}</text>"
        )

    packages = [
        uml_package(28.0, 86.0, 160.0, 238.0, "IANA registers", 122.0),
        uml_package(216.0, 86.0, 480.0, 238.0, "IETF RFCs", 96.0),
        uml_package(722.0, 86.0, 194.0, 120.0, "sitemaps.org", 112.0),
        uml_package(942.0, 86.0, 200.0, 120.0, "OAI ResourceSync", 136.0),
        uml_package(722.0, 218.0, 420.0, 106.0, "signposting.org", 132.0),
        uml_package(
            28.0,
            434.0,
            1114.0,
            254.0,
            "RADICAL TRANSPARENCY PATTERN SUITE (RT-P01 – RT-P10)",
            tab_w=0.0,
            accent=True,
            bottom_title=True,
        ),
    ]

    stds = {
        c.id: c
        for c in (
            StdCard("link_rel", 108.0, 154.0, "link\nrelations", w=120.0),
            StdCard("prof_uri", 108.0, 272.0, "profile\nuri", w=120.0),
            StdCard("rfc8288", 294.0, 154.0, "RFC 8288", "web linking"),
            StdCard("rfc9264", 456.0, 154.0, "RFC 9264", "linksets"),
            StdCard("rfc9309", 628.0, 154.0, "RFC 9309", "robots exclusion"),
            StdCard("rfc7284", 294.0, 272.0, "RFC 7284", "profile URI reg."),
            StdCard("rfc9727", 456.0, 272.0, "RFC 9727", "api-catalog"),
            StdCard("sitemap_xml", 819.0, 154.0, "sitemap.xml", w=132.0),
            StdCard("xmlns_rs", 1042.0, 154.0, "xmlns:rs/ln", w=132.0),
            StdCard("fair_sp", 819.0, 276.0, "FAIR\nSignposting", w=132.0),
            StdCard("signmap", 1042.0, 276.0, "SignMap", w=132.0),
        )
    }

    patterns = {
        c.id: c
        for c in (
            StdCard("p01", 132.0, 496.0, "01. profile", "declaration", w=164.0, h=48.0),
            StdCard("p02", 132.0, 602.0, "02. profile", "composition", w=164.0, h=48.0),
            StdCard("p03", 342.0, 496.0, "03. conneg menu", "provisioning", w=164.0, h=48.0),
            StdCard("p09", 342.0, 602.0, "09. version /", "release linking", w=164.0, h=48.0),
            StdCard("p05", 554.0, 496.0, "05. subsetting", "api", w=164.0, h=48.0),
            StdCard("p08", 554.0, 602.0, "08. large linksets", "splits", w=164.0, h=48.0),
            StdCard("p04", 778.0, 496.0, "04. no-landing-", "page solution", w=164.0, h=48.0),
            StdCard("p10", 778.0, 602.0, "10. detached", "(offline) copies", w=164.0, h=48.0),
            StdCard("p06", 1012.0, 496.0, "06. hostwide", "discovery", w=164.0, h=48.0),
            StdCard("p07", 1012.0, 602.0, "07. catalog", "assistance", w=164.0, h=48.0),
        )
    }

    def render_card(card: StdCard, is_rt: bool) -> str:
        x0, y0 = card.cx - 0.5 * card.w, card.cy - 0.5 * card.h
        cls = "card-rt" if is_rt else "card-std"
        rx = "10" if is_rt else "8"
        parts = [f'<rect class="{cls}" x="{fmt(x0)}" y="{fmt(y0)}" width="{fmt(card.w)}" height="{fmt(card.h)}" rx="{rx}"/>']
        if card.sub:
            title_cls = "card-title-rt" if is_rt else "card-title"
            sub_cls = "card-sub-rt" if is_rt else "card-sub"
            parts.append(render_multilines(card.title, card.cx, card.cy - 7.5, title_cls, "middle"))
            parts.append(render_multilines(card.sub, card.cx, card.cy + 8.5, sub_cls, "middle"))
        else:
            parts.append(render_multilines(card.title, card.cx, card.cy, "card-title", "middle", line_height=14.0))
        return "".join(parts)

    cards_svg = [render_card(c, False) for c in stds.values()] + [render_card(c, True) for c in patterns.values()]

    def deg60_step(y0: float, y1: float) -> float:
        return abs(y1 - y0) / SQRT3

    # Exact 0 / +-60 / +-90 / +-120 / 180 dependency paths
    top_deps: list[tuple[str, list[Point]]] = [
        ("link_rel->rfc8288", [(168.0, 154.0), (236.0, 154.0)]),
        ("prof_uri->rfc7284", [(168.0, 272.0), (236.0, 272.0)]),
        ("rfc8288->rfc9264", [(352.0, 154.0), (398.0, 154.0)]),
        ("rfc9264->rfc9309", [(514.0, 154.0), (570.0, 154.0)]),
        ("rfc7284->rfc9727", [(352.0, 272.0), (398.0, 272.0)]),
        ("rfc9727->rfc9264", [(422.0, 249.0), (422.0, 177.0)]),
        ("rfc9309->sitemap_xml", [(686.0, 154.0), (753.0, 154.0)]),
        (
            "rfc8288->xmlns_rs",
            [
                (294.0, 131.0),
                (294.0, 68.0),
                (294.0 + deg60_step(68.0, 56.0), 56.0),
                (1092.0 - deg60_step(68.0, 56.0), 56.0),
                (1092.0, 68.0),
                (1092.0, 131.0),
            ],
        ),
        ("xmlns_rs->signmap", [(1042.0, 177.0), (1042.0, 253.0)]),
        ("fair_sp->signmap", [(885.0, 276.0), (976.0, 276.0)]),
        (
            "sitemap_xml->signmap",
            [
                (866.0, 177.0),
                (866.0, 214.0),
                (866.0 + deg60_step(214.0, 232.0), 232.0),
                (994.0 - deg60_step(232.0, 253.0), 232.0),
                (994.0, 253.0),
            ],
        ),
    ]

    rt_deps: list[tuple[str, list[Point]]] = [
        ("p02->p01", [(132.0, 578.0), (132.0, 520.0)]),
        ("p01->prof_uri", [(108.0, 472.0), (108.0, 295.0)]),
        (
            "p09->p01",
            [
                (282.0, 578.0),
                (282.0, 564.0),
                (282.0 - deg60_step(564.0, 549.0), 549.0),
                (186.0, 549.0),
                (186.0, 520.0),
            ],
        ),
        (
            "p03->prof_uri",
            [
                (312.0, 472.0),
                (312.0, 382.0),
                (312.0 - deg60_step(382.0, 366.0), 366.0),
                (152.0 + deg60_step(366.0, 350.0), 366.0),
                (152.0, 350.0),
                (152.0, 295.0),
            ],
        ),
        # p03 (left lane x=366 -> x=304) and p09 (right lane x=382 -> x=326): zero crossings
        (
            "p03->rfc8288",
            [
                (366.0, 472.0),
                (366.0, 224.0),
                (366.0 - deg60_step(224.0, 212.0), 212.0),
                (304.0, 212.0),
                (304.0, 177.0),
            ],
        ),
        (
            "p09->rfc8288",
            [
                (424.0, 602.0),
                (446.0, 602.0),
                (446.0, 396.0),
                (446.0 - deg60_step(396.0, 380.0), 380.0),
                (382.0 + deg60_step(380.0, 364.0), 380.0),
                (382.0, 364.0),
                (382.0, 208.0),
                (382.0 - deg60_step(208.0, 196.0), 196.0),
                (326.0, 196.0),
                (326.0, 177.0),
            ],
        ),
        # p05->rfc9727 strictly left of x=526, never crossing the RFC 9264 bundle
        (
            "p05->rfc9727",
            [
                (510.0, 472.0),
                (510.0, 366.0),
                (510.0 - deg60_step(366.0, 350.0), 350.0),
                (482.0 + deg60_step(350.0, 334.0), 350.0),
                (482.0, 334.0),
                (482.0, 295.0),
            ],
        ),
        # Nested parallel non-crossing bundle into RFC 9264 (>= 22px vertical arrival shafts)
        (
            "p05->rfc9264",
            [
                (558.0, 472.0),
                (558.0, 412.0),
                (558.0 - deg60_step(412.0, 396.0), 396.0),
                (526.0 + deg60_step(396.0, 380.0), 396.0),
                (526.0, 380.0),
                (526.0, 236.0),
                (526.0 - deg60_step(236.0, 224.0), 224.0),
                (452.0, 224.0),
                (452.0, 177.0),
            ],
        ),
        (
            "p08->rfc9264",
            [
                (636.0, 602.0),
                (654.0, 602.0),
                (654.0, 396.0),
                (654.0 - deg60_step(396.0, 380.0), 380.0),
                (540.0 + deg60_step(380.0, 364.0), 380.0),
                (540.0, 364.0),
                (540.0, 224.0),
                (540.0 - deg60_step(224.0, 212.0), 212.0),
                (474.0, 212.0),
                (474.0, 177.0),
            ],
        ),
        (
            "p10->rfc9264",
            [
                (696.0, 602.0),
                (676.0, 602.0),
                (676.0, 380.0),
                (676.0 - deg60_step(380.0, 364.0), 364.0),
                (554.0 + deg60_step(364.0, 348.0), 364.0),
                (554.0, 348.0),
                (554.0, 211.0),
                (554.0 - deg60_step(211.0, 199.0), 199.0),
                (496.0, 199.0),
                (496.0, 177.0),
            ],
        ),
        (
            "p04->fair_sp",
            [
                (778.0, 472.0),
                (778.0, 382.0),
                (778.0 + deg60_step(382.0, 362.0), 362.0),
                (819.0, 362.0),
                (819.0, 299.0),
            ],
        ),
        (
            "p06->signmap",
            [
                (1012.0, 472.0),
                (1012.0, 382.0),
                (1012.0 + deg60_step(382.0, 362.0), 362.0),
                (1042.0, 362.0),
                (1042.0, 299.0),
            ],
        ),
        ("p07->p06", [(1012.0, 578.0), (1012.0, 520.0)]),
    ]

    dep_paths: list[str] = []
    for group_name, dep_list, color, marker_id, opacity in (
        ("top", top_deps, pal.dep_top, "open-dep-top", 0.9),
        ("rt", rt_deps, pal.dep_rt, "open-dep-rt", 0.95),
    ):
        for name, pts in dep_list:
            assert_lattice_polyline(pts, f"overview-{group_name}:{name}")
            d, _ = build_filleted_path(pts, fillet_r=9.0)
            dep_paths.append(
                f'<path class="halo-line" d="{d}" stroke-width="4.2"/>'
                f'<path d="{d}" fill="none" stroke="{color}" stroke-opacity="{opacity}" '
                f'stroke-width="1.5" stroke-dasharray="5 3.5" stroke-linecap="round" '
                f'stroke-linejoin="round" marker-end="url(#{marker_id})"/>'
            )

    header = (
        f'<text class="title-text" x="28" y="28" dominant-baseline="central">'
        f"Master Map: Radical Transparency Linkset Usage Patterns (RT-P01 to RT-P10)</text>"
    )

    css_extra = f'''
  .pkg-box {{ fill: {pal.pkg_fill}; fill-opacity: 0.032; stroke: {pal.pkg_stroke}; stroke-opacity: 0.52; stroke-width: 1.15; stroke-linejoin: round; }}
  .pkg-tab {{ fill: {pal.pkg_fill}; fill-opacity: 0.07; stroke: {pal.pkg_stroke}; stroke-opacity: 0.52; stroke-width: 1.15; stroke-linejoin: round; }}
  .pkg-title {{ font-family: 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 0.03em; fill: {pal.muted}; }}
  .pkg-box-rt {{ fill: {pal.rt_pkg_fill}; fill-opacity: 0.04; stroke: {pal.rt_accent}; stroke-opacity: 0.55; stroke-width: 1.35; stroke-dasharray: 6 4; stroke-linejoin: round; }}
  .pkg-title-rt {{ font-family: 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif; font-size: 11.5px; font-weight: 700; letter-spacing: 0.05em; fill: {pal.rt_accent}; }}
  .card-std {{ fill: {pal.card_bg}; stroke: {pal.card_stroke}; stroke-width: 1.35; stroke-linejoin: round; }}
  .card-rt {{ fill: {pal.rt_card_fill}; stroke: {pal.rt_accent}; stroke-opacity: 0.78; stroke-width: 1.45; stroke-linejoin: round; }}
  .card-title {{ font-family: 'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace; font-size: 11.5px; font-weight: 700; fill: {pal.ink}; }}
  .card-sub {{ font-family: 'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace; font-size: 9.8px; font-weight: 500; fill: {pal.muted}; }}
  .card-title-rt {{ font-family: 'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace; font-size: 11.5px; font-weight: 700; fill: {pal.ink}; }}
  .card-sub-rt {{ font-family: 'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace; font-size: 10px; font-weight: 500; fill: {pal.rt_accent}; }}
    '''.strip()

    layers = f'''
  <g id="layer-header">{header}</g>
  <g id="layer-packages">{"".join(packages)}</g>
  <g id="layer-dependencies">{"".join(dep_paths)}</g>
  <g id="layer-cards">{"".join(cards_svg)}</g>
    '''.strip()
    return svg_shell(w, h, pal, css_extra, layers, grid_r=26.0)


def generate_all(svg_only: bool = False) -> None:
    """Render both architecture/domain diagrams in light and inverse variants."""
    load_tokens()  # ensures tokens.json remains readable/valid alongside diagrams
    SVG_DIR.mkdir(parents=True, exist_ok=True)
    if not svg_only:
        if not shutil.which("rsvg-convert"):
            raise RuntimeError("rsvg-convert is required for PNG rasterization (or pass --svg-only).")
        PNG_DIR.mkdir(parents=True, exist_ok=True)

    renderers = (
        ("rt-patterns-profile-subjects", render_profile_subjects_svg, 1280),
        ("rt-patterns-overview", render_overview_svg, 1600),
    )

    for stem, fn, png_w in renderers:
        for theme, suffix in (("light", ""), ("dark", "-inverse")):
            svg_str = fn(theme=theme)
            ET.fromstring(svg_str)
            svg_path = SVG_DIR / f"{stem}{suffix}.svg"
            svg_path.write_text(svg_str, encoding="utf-8")
            print(f"Wrote {svg_path.name} ({len(svg_str)} bytes)")
            if not svg_only:
                png_path = PNG_DIR / f"{stem}{suffix}.png"
                rasterize_png(svg_path, png_path, width=png_w)
                print(f"Rendered {png_path.name}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate minimalist UML overview & metamodel diagrams.")
    parser.add_argument("--svg-only", action="store_true", help="Skip PNG rasterization.")
    args = parser.parse_args()
    generate_all(svg_only=args.svg_only)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
