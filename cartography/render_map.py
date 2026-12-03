#!/usr/bin/env python3
"""Deterministic 60-degree Hex-Lace Transit Cartography renderer.

Reads declarative YAML map specifications (`cartography/maps/*.map.yaml`) and
central tokens (`cartography/tokens.json`) to produce light and dark (-inverse)
SVG and PNG transit diagrams aligned to the Bruges tullegrond lattice.
"""

from __future__ import annotations

import argparse
import html
import json
import math
import shutil
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import yaml

CART_DIR = Path(__file__).resolve().parent
ROOT_DIR = CART_DIR.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from lace_core import bisect_boundary, closed_path, fmt, render_png, sd_poly  # noqa: E402
from cartography.icons import ICONS, export_icons_json  # noqa: E402

TOKENS_PATH = CART_DIR / "tokens.json"
MAPS_DIR = CART_DIR / "maps"
SVG_DIR = CART_DIR / "svg"
PNG_DIR = CART_DIR / "png"


def load_tokens() -> dict[str, Any]:
    return json.loads(TOKENS_PATH.read_text(encoding="utf-8"))


# =============================================================================
# 1. Hex-Grid Coordinate System & Geometry Helpers
# =============================================================================

def pointy_hex_vertices(cx: float, cy: float, r: float) -> list[tuple[float, float]]:
    return [
        (
            cx + r * math.cos(math.radians(30 + 60 * k)),
            cy + r * math.sin(math.radians(30 + 60 * k)),
        )
        for k in range(6)
    ]


def hex_to_px(col: float, row: float, grid_r: float) -> tuple[float, float]:
    dx = math.sqrt(3) * grid_r
    dy = 1.5 * grid_r
    r_int = int(round(row))
    if abs(row - r_int) < 1e-6:
        row_shift = 0.5 if (r_int % 2 != 0) else 0.0
    else:
        # Smooth odd-r parity interpolation if fractional row is used
        r0 = math.floor(row)
        t = row - r0
        s0 = 0.5 if (r0 % 2 != 0) else 0.0
        s1 = 0.5 if ((r0 + 1) % 2 != 0) else 0.0
        row_shift = s0 + t * (s1 - s0)
    return ((col + row_shift) * dx, row * dy)


def _line_intersect(
    p1: tuple[float, float],
    p2: tuple[float, float],
    p3: tuple[float, float],
    p4: tuple[float, float],
) -> tuple[float, float] | None:
    x1, y1 = p1
    x2, y2 = p2
    x3, y3 = p3
    x4, y4 = p4
    den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
    if abs(den) < 1e-6:
        return None
    px = ((x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4)) / den
    py = ((x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4)) / den
    return (px, py)


def offset_polyline(pts: list[tuple[float, float]], offset: float) -> list[tuple[float, float]]:
    """Offset a polyline perpendicularly using right-hand SVG normal (-ty, tx)."""
    if abs(offset) < 1e-6 or len(pts) < 2:
        return list(pts)

    shifted_segs: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for i in range(len(pts) - 1):
        ax, ay = pts[i]
        bx, by = pts[i + 1]
        dx, dy = bx - ax, by - ay
        seg_len = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / seg_len, dx / seg_len
        shifted_segs.append(
            ((ax + nx * offset, ay + ny * offset), (bx + nx * offset, by + ny * offset))
        )

    out: list[tuple[float, float]] = [shifted_segs[0][0]]
    for i in range(len(shifted_segs) - 1):
        s1 = shifted_segs[i]
        s2 = shifted_segs[i + 1]
        inter = _line_intersect(s1[0], s1[1], s2[0], s2[1])
        if inter is None or math.hypot(inter[0] - s1[1][0], inter[1] - s1[1][1]) > abs(offset) * 3.0:
            out.append((0.5 * (s1[1][0] + s2[0][0]), 0.5 * (s1[1][1] + s2[0][1])))
        else:
            out.append(inter)
    out.append(shifted_segs[-1][1])
    return out


def trim_polyline_to_hexes(
    pts: list[tuple[float, float]],
    src_center: tuple[float, float],
    src_r: float,
    tgt_center: tuple[float, float],
    tgt_r: float,
) -> list[tuple[float, float]]:
    """Trim start/end segments of a polyline flush to source/target hex boundaries."""
    if len(pts) < 2:
        return pts
    out = list(pts)

    src_poly = pointy_hex_vertices(src_center[0], src_center[1], src_r)
    if sd_poly(out[0][0], out[0][1], src_poly) < 0.0:
        # Walk along the first segment until we exit src_poly
        for idx in range(len(out) - 1):
            a, b = out[idx], out[idx + 1]
            if sd_poly(b[0], b[1], src_poly) >= 0.0:
                hit = bisect_boundary(a, b, lambda x, y: sd_poly(x, y, src_poly), target=0.0, iters=16)
                out = [hit] + out[idx + 1 :]
                break

    tgt_poly = pointy_hex_vertices(tgt_center[0], tgt_center[1], tgt_r)
    if sd_poly(out[-1][0], out[-1][1], tgt_poly) < 0.0:
        for idx in range(len(out) - 1, 0, -1):
            b_in, a_out = out[idx], out[idx - 1]
            if sd_poly(a_out[0], a_out[1], tgt_poly) >= 0.0:
                hit = bisect_boundary(b_in, a_out, lambda x, y: sd_poly(x, y, tgt_poly), target=0.0, iters=16)
                out = out[:idx] + [hit]
                break

    # Deduplicate near-zero segments
    cleaned = [out[0]]
    for p in out[1:]:
        if math.hypot(p[0] - cleaned[-1][0], p[1] - cleaned[-1][1]) > 0.8:
            cleaned.append(p)
    return cleaned if len(cleaned) >= 2 else out


def build_filleted_path(
    pts: list[tuple[float, float]],
    fillet_r: float,
) -> tuple[str, list[tuple[tuple[float, float], tuple[float, float]]]]:
    """Build rounded-corner SVG path and return exact straight spans for chevrons & labels."""
    if len(pts) < 2:
        return ("", [])
    if len(pts) == 2:
        d = f"M {fmt(pts[0][0])} {fmt(pts[0][1])} L {fmt(pts[1][0])} {fmt(pts[1][1])}"
        return (d, [(pts[0], pts[1])])

    cmds = [f"M {fmt(pts[0][0])} {fmt(pts[0][1])}"]
    spans: list[tuple[tuple[float, float], tuple[float, float]]] = []
    cur_start = pts[0]

    for i in range(1, len(pts) - 1):
        p_prev, p_cur, p_next = pts[i - 1], pts[i], pts[i + 1]
        v_in = (p_cur[0] - p_prev[0], p_cur[1] - p_prev[1])
        v_out = (p_next[0] - p_cur[0], p_next[1] - p_cur[1])
        l_in = math.hypot(*v_in)
        l_out = math.hypot(*v_out)
        if l_in < 1e-3 or l_out < 1e-3:
            continue
        u_in = (v_in[0] / l_in, v_in[1] / l_in)
        u_out = (v_out[0] / l_out, v_out[1] / l_out)

        # Skip fillet if nearly collinear
        if abs(u_in[0] * u_out[1] - u_in[1] * u_out[0]) < 1e-3:
            continue

        cut = min(fillet_r, 0.42 * l_in, 0.42 * l_out)
        p_enter = (p_cur[0] - u_in[0] * cut, p_cur[1] - u_in[1] * cut)
        p_exit = (p_cur[0] + u_out[0] * cut, p_cur[1] + u_out[1] * cut)

        cmds.append(f"L {fmt(p_enter[0])} {fmt(p_enter[1])}")
        cmds.append(f"Q {fmt(p_cur[0])} {fmt(p_cur[1])}, {fmt(p_exit[0])} {fmt(p_exit[1])}")
        spans.append((cur_start, p_enter))
        cur_start = p_exit

    cmds.append(f"L {fmt(pts[-1][0])} {fmt(pts[-1][1])}")
    spans.append((cur_start, pts[-1]))
    return (" ".join(cmds), spans)


HEX_DIRS: list[tuple[str, tuple[float, float]]] = [
    ("E", (1.0, 0.0)),
    ("SE", (0.5, math.sqrt(3) / 2.0)),
    ("SW", (-0.5, math.sqrt(3) / 2.0)),
    ("W", (-1.0, 0.0)),
    ("NW", (-0.5, -math.sqrt(3) / 2.0)),
    ("NE", (0.5, -math.sqrt(3) / 2.0)),
]
HEX_NORMALS: dict[str, tuple[float, float]] = dict(HEX_DIRS)


def clip_half_planes(
    planes: list[tuple[str, tuple[float, float], float]],
) -> tuple[list[tuple[float, float]], dict[str, tuple[tuple[float, float], tuple[float, float]]]]:
    """Intersect 2D half-planes (nx*x + ny*y <= d) via Sutherland-Hodgman clipping."""
    big = 1e5
    poly: list[tuple[float, float]] = [(-big, -big), (big, -big), (big, big), (-big, big)]

    for _dname, (nx, ny), d in planes:
        if not poly:
            break
        out: list[tuple[float, float]] = []
        n_pts = len(poly)
        for i in range(n_pts):
            a = poly[i]
            b = poly[(i + 1) % n_pts]
            da = nx * a[0] + ny * a[1] - d
            db = nx * b[0] + ny * b[1] - d
            a_in = da <= 1e-6
            b_in = db <= 1e-6
            if a_in and b_in:
                out.append(b)
            elif a_in and not b_in:
                t = da / (da - db) if abs(da - db) > 1e-9 else 0.0
                out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
            elif (not a_in) and b_in:
                t = da / (da - db) if abs(da - db) > 1e-9 else 0.0
                out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
                out.append(b)
        poly = out

    # Deduplicate near-identical consecutive vertices
    cleaned: list[tuple[float, float]] = []
    for p in poly:
        if not cleaned or math.hypot(p[0] - cleaned[-1][0], p[1] - cleaned[-1][1]) > 1e-3:
            cleaned.append(p)
    if len(cleaned) >= 2 and math.hypot(cleaned[0][0] - cleaned[-1][0], cleaned[0][1] - cleaned[-1][1]) <= 1e-3:
        cleaned.pop()

    # Map each active bounding half-plane name to its exact polygon edge (a, b)
    edge_map: dict[str, tuple[tuple[float, float], tuple[float, float]]] = {}
    m = len(cleaned)
    for dname, (nx, ny), d in planes:
        for i in range(m):
            p0 = cleaned[i]
            p1 = cleaned[(i + 1) % m]
            if (
                abs(nx * p0[0] + ny * p0[1] - d) < 1e-2
                and abs(nx * p1[0] + ny * p1[1] - d) < 1e-2
                and math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 1.0
            ):
                edge_map[dname] = (p0, p1)
                break

    return (cleaned, edge_map)


def compute_zone_geometry(
    zn: dict[str, Any],
    node_pos: dict[str, tuple[float, float]],
    grid_r: float,
) -> dict[str, Any]:
    """Compute lattice-snapped honeycomb or fallback rectangular zone geometry in grid space."""
    dx = math.sqrt(3) * grid_r
    half_dx = 0.5 * dx
    shape = zn.get("shape", "rect")

    if shape == "hex":
        c_col, c_row = zn["center"]
        cx, cy = hex_to_px(c_col, c_row, grid_r)
        radius_dx = float(zn.get("radius", 2.0))
        expand = zn.get("expand", {})
        planes: list[tuple[str, tuple[float, float], float]] = []
        for dname, (nx, ny) in HEX_DIRS:
            raw_d = (nx * cx + ny * cy) + (radius_dx + float(expand.get(dname, 0.0))) * dx
            snapped_d = math.ceil((raw_d - 1e-6) / half_dx) * half_dx
            planes.append((dname, (nx, ny), snapped_d))
        pts, edge_map = clip_half_planes(planes)
        return {"shape": "poly", "points": pts, "edge_map": edge_map, "spec": zn}

    if shape == "hex_hull":
        pts_in: list[tuple[float, float]] = [node_pos[nid] for nid in zn.get("nodes", [])]
        for cell in zn.get("cells", []):
            pts_in.append(hex_to_px(cell[0], cell[1], grid_r))
        if not pts_in:
            raise ValueError(f"hex_hull zone {zn.get('id')!r} requires `nodes` or `cells`")
        pad_dx = float(zn.get("pad", 1.0))
        expand = zn.get("expand", {})
        planes = []
        for dname, (nx, ny) in HEX_DIRS:
            base = max(nx * px + ny * py for px, py in pts_in)
            raw_d = base + (pad_dx + float(expand.get(dname, 0.0))) * dx
            snapped_d = math.ceil((raw_d - 1e-6) / half_dx) * half_dx
            planes.append((dname, (nx, ny), snapped_d))
        pts, edge_map = clip_half_planes(planes)
        return {"shape": "poly", "points": pts, "edge_map": edge_map, "spec": zn}

    # Legacy rectangular fallback
    c0, r0, c1, r1 = zn["cells"]
    p0 = hex_to_px(c0, r0, grid_r)
    p1 = hex_to_px(c1, r1, grid_r)
    x0 = min(p0[0], p1[0]) - grid_r * 1.15
    y0 = min(p0[1], p1[1]) - grid_r * 1.15
    x1 = max(p0[0], p1[0]) + grid_r * 1.15
    y1 = max(p0[1], p1[1]) + grid_r * 1.15
    pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return {"shape": "rect", "bounds": (x0, y0, x1 - x0, y1 - y0), "points": pts, "spec": zn}


# =============================================================================
# 2. Layer Renderers (L0 Zones, L1 Tullegrond Mesh, L2 Threads, L3 Nodes, L4 Labels)
# =============================================================================

def render_theme_css(tokens: dict[str, Any], theme: str) -> str:
    surf = tokens["surfaces"][theme]
    deprecated_col = tokens["families"]["deprecated"][theme]
    mono_font = "'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace"
    sans_font = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif"
    lines = [
        f".canvas-bg {{ fill: {surf['bg']}; }}",
        f".mesh-line {{ fill: none; stroke: {surf['mesh_stroke']}; stroke-opacity: {surf['mesh_opacity']}; stroke-linecap: round; stroke-linejoin: round; }}",
        f".mesh-pin {{ fill: {surf['mesh_stroke']}; fill-opacity: {surf['mesh_pin_opacity']}; }}",
        f".zone-box {{ fill: {surf['zone_fill']}; stroke: {surf['zone_fill']}; stroke-opacity: {surf['zone_border_opacity']}; stroke-dasharray: 5 4; stroke-width: 1.15; stroke-linejoin: round; }}",
        f".zone-tag-halo {{ font-family: {sans_font}; font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; fill: none; stroke: {surf['halo']}; stroke-width: 3.5px; stroke-opacity: 0.72; stroke-linejoin: round; stroke-linecap: round; }}",
        f".zone-tag {{ font-family: {sans_font}; font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; fill: {surf['muted']}; }}",
        f".node-hex {{ fill: {surf['node_fill']}; stroke: {surf['node_rim']}; stroke-width: 2.1; stroke-linejoin: round; }}",
        f".node-hex-deprecated {{ fill: {surf['node_fill']}; stroke: {deprecated_col}; stroke-width: 2.1; stroke-dasharray: 4 3; stroke-linejoin: round; }}",
        f".hub-ring {{ fill: none; stroke: {surf['node_rim']}; stroke-width: 1.1; stroke-opacity: 0.65; stroke-linejoin: round; }}",
        f".hub-pin {{ fill: {surf['node_rim']}; fill-opacity: 0.75; }}",
        f".icon-stroke {{ fill: none; stroke: {surf['node_rim']}; stroke-linecap: round; stroke-linejoin: round; }}",
        f".icon-fill {{ fill: {surf['node_rim']}; }}",
        f".icon-deprecated {{ fill: none; stroke: {deprecated_col}; stroke-linecap: round; }}",
        f".uri-label-halo {{ font-family: {mono_font}; font-size: 11.5px; font-weight: 600; fill: none; stroke: {surf['halo']}; stroke-width: 5px; stroke-linejoin: round; stroke-linecap: round; }}",
        f".uri-label {{ font-family: {mono_font}; font-size: 11.5px; font-weight: 600; fill: {surf['ink']}; }}",
        f".rel-label-halo {{ font-family: {mono_font}; font-size: 10.5px; font-weight: 700; fill: none; stroke: {surf['halo']}; stroke-width: 4.5px; stroke-linejoin: round; stroke-linecap: round; }}",
        f".rel-label {{ font-family: {mono_font}; font-size: 10.5px; font-weight: 700; }}",
        f".node-badge-bg {{ fill: {surf['ink']}; }}",
        f".node-badge-text {{ font-family: {mono_font}; font-size: 9px; font-weight: 700; fill: {surf['node_fill']}; text-anchor: middle; }}",
        f".legend-title {{ font-family: {sans_font}; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; fill: {surf['ink']}; }}",
        f".legend-text {{ font-family: {sans_font}; font-size: 11px; font-weight: 600; fill: {surf['ink']}; }}",
        f".legend-sub {{ font-family: {mono_font}; font-size: 9.5px; fill: {surf['muted']}; }}",
    ]
    return "\n  ".join(lines)


def build_backdrop_mesh(
    width: float,
    height: float,
    origin_x: float,
    origin_y: float,
    grid_r: float,
) -> tuple[str, str]:
    """Generate 60-degree tullegrond backdrop mesh aligned to hex centers."""
    dx = math.sqrt(3) * grid_r
    dy = 1.5 * grid_r
    c_min = math.floor((-origin_x - dx) / dx) - 1
    c_max = math.ceil((width - origin_x + dx) / dx) + 1
    r_min = math.floor((-origin_y - dy) / dy) - 1
    r_max = math.ceil((height - origin_y + dy) / dy) + 1

    def vkey(x: float, y: float) -> tuple[int, int]:
        return (int(round(x * 10)), int(round(y * 10)))

    edge_seen: set[tuple[tuple[int, int], tuple[int, int]]] = set()
    edge_cmds: list[str] = []
    node_coords: dict[tuple[int, int], tuple[float, float]] = {}

    for r_idx in range(r_min, r_max + 1):
        for c_idx in range(c_min, c_max + 1):
            px, py = hex_to_px(c_idx, r_idx, grid_r)
            cx, cy = origin_x + px, origin_y + py
            verts = pointy_hex_vertices(cx, cy, grid_r)
            for k in range(6):
                p1, p2 = verts[k], verts[(k + 1) % 6]
                if not (
                    (-dx <= p1[0] <= width + dx and -dy <= p1[1] <= height + dy)
                    or (-dx <= p2[0] <= width + dx and -dy <= p2[1] <= height + dy)
                ):
                    continue
                k1, k2 = vkey(*p1), vkey(*p2)
                ek = (k1, k2) if k1 < k2 else (k2, k1)
                if ek not in edge_seen:
                    edge_seen.add(ek)
                    edge_cmds.append(f"M {fmt(p1[0])} {fmt(p1[1])} L {fmt(p2[0])} {fmt(p2[1])}")
                    node_coords[k1] = p1
                    node_coords[k2] = p2

    pins = [
        f'<circle class="mesh-pin" cx="{fmt(vx)}" cy="{fmt(vy)}" r="1.05"/>'
        for vx, vy in node_coords.values()
        if -4 <= vx <= width + 4 and -4 <= vy <= height + 4
    ]
    return (" ".join(edge_cmds), "".join(pins))


def resolve_family(edge: dict[str, Any], tokens: dict[str, Any]) -> str:
    if "family" in edge:
        return edge["family"]
    rel = str(edge.get("rel", "")).strip()
    rel_clean = rel.split(";")[0].replace("rel=", "").strip()
    for fam_key, fam in tokens["families"].items():
        if rel_clean in fam["relations"]:
            return fam_key
    raise KeyError(f"Cannot resolve relation family for edge: {edge!r}")


def _label_normal(tx: float, ty: float, side: str) -> tuple[float, float]:
    """Return unit normal vector for screen-intuitive label placement."""
    nx, ny = -ty, tx
    if side == "top":
        return (-nx, -ny) if ny > 0 else (nx, ny)
    if side == "bottom":
        return (-nx, -ny) if ny < 0 else (nx, ny)
    if side == "left":
        return (-nx, -ny) if nx > 0 else (nx, ny)
    if side == "right":
        return (-nx, -ny) if nx < 0 else (nx, ny)
    # Default: perpendicular above/left
    return (-nx, -ny) if ny > 0 else (nx, ny)


def render_chevron(
    cx: float,
    cy: float,
    angle_deg: float,
    color_hex: str,
    halo_hex: str,
    scale: float,
) -> str:
    d = "M -4.2 -3.3 L 3.4 0 L -4.2 3.3 L -1.8 0 Z"
    return (
        f'<g transform="translate({fmt(cx)}, {fmt(cy)}) rotate({fmt(angle_deg)}) scale({fmt(scale)})">'
        f'<path d="{d}" fill="{halo_hex}" stroke="{halo_hex}" stroke-width="2.2" stroke-linejoin="round"/>'
        f'<path d="{d}" fill="{color_hex}"/>'
        f"</g>"
    )


def render_multilines(
    text: str,
    x: float,
    y: float,
    css_class: str,
    anchor: str,
    fill_style: str = "",
    transform: str = "",
    line_height: float = 13.5,
    halo_class: str = "",
) -> str:
    lines = text.split("\n")
    attr_xf = f' transform="{transform}"' if transform else ""

    def _emit_text(cls: str, include_fill: bool) -> str:
        attr_fill = f' fill="{fill_style}"' if (include_fill and fill_style) else ""
        if len(lines) == 1:
            return (
                f'<text class="{cls}" x="{fmt(x)}" y="{fmt(y)}" '
                f'text-anchor="{anchor}" dominant-baseline="central"{attr_fill}{attr_xf}>'
                f"{html.escape(lines[0])}</text>"
            )
        y_start = y - 0.5 * (len(lines) - 1) * line_height
        tspans = []
        for idx, line in enumerate(lines):
            dy_attr = "0" if idx == 0 else fmt(line_height)
            tspans.append(f'<tspan x="{fmt(x)}" dy="{dy_attr}">{html.escape(line)}</tspan>')
        return (
            f'<text class="{cls}" x="{fmt(x)}" y="{fmt(y_start)}" '
            f'text-anchor="{anchor}" dominant-baseline="central"{attr_fill}{attr_xf}>'
            + "".join(tspans)
            + "</text>"
        )

    if halo_class:
        return _emit_text(halo_class, False) + _emit_text(css_class, True)
    return _emit_text(css_class, True)


def render_map_svg(
    spec: dict[str, Any],
    tokens: dict[str, Any],
    theme: str = "light",
) -> str:
    grid_cfg = tokens["grid"]
    grid_r = float(spec.get("grid", {}).get("r", grid_cfg["r"]))
    node_r = float(grid_cfg["node_r"])
    hub_r = float(grid_cfg["hub_r"])
    hub_outer_r = float(grid_cfg["hub_outer_r"])
    lane_step = float(grid_cfg["lane_step"])
    fillet_r = float(grid_cfg["fillet_r"])
    chevron_step = float(grid_cfg["chevron_step"])

    pad = spec.get("padding", {})
    pad_l = float(pad.get("left", 110))
    pad_r = float(pad.get("right", 110))
    pad_t = float(pad.get("top", 65))
    pad_b = float(pad.get("bottom", 65))

    nodes_raw = spec["nodes"]
    zones_raw = spec.get("zones", [])
    edges_raw = spec.get("edges", [])

    # Compute raw coordinate bounding box across nodes, waypoints, and zones
    xs: list[float] = []
    ys: list[float] = []
    node_pos: dict[str, tuple[float, float]] = {}
    node_radius: dict[str, float] = {}
    for nid, nd in nodes_raw.items():
        px, py = hex_to_px(nd["col"], nd["row"], grid_r)
        node_pos[nid] = (px, py)
        is_hub = bool(nd.get("hub", False))
        node_radius[nid] = (hub_outer_r if is_hub else node_r)
        xs.append(px)
        ys.append(py)

    for ed in edges_raw:
        for wc, wr in ed.get("route", []):
            wx, wy = hex_to_px(wc, wr, grid_r)
            xs.append(wx)
            ys.append(wy)

    zone_geoms = [compute_zone_geometry(zn, node_pos, grid_r) for zn in zones_raw]
    for zg in zone_geoms:
        for vx, vy in zg["points"]:
            xs.append(vx)
            ys.append(vy)

    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)

    width = math.ceil((max_x - min_x) + pad_l + pad_r)
    height = math.ceil((max_y - min_y) + pad_t + pad_b)
    origin_x = pad_l - min_x
    origin_y = pad_t - min_y

    def to_canvas(pt: tuple[float, float]) -> tuple[float, float]:
        return (origin_x + pt[0], origin_y + pt[1])

    surf = tokens["surfaces"][theme]
    zone_opacities = surf["zone_opacities"]

    # Layer 0: Monochrome Linen Zones (Lattice-snapped honeycomb or fallback rect)
    zone_elems: list[str] = []
    for zg in zone_geoms:
        zn = zg["spec"]
        shade = int(zn.get("shade", 0)) % len(zone_opacities)
        zop = zone_opacities[shade]
        if zg["shape"] == "poly":
            cpts = [to_canvas(p) for p in zg["points"]]
            pts_str = " ".join(f"{fmt(px)},{fmt(py)}" for px, py in cpts)
            zone_elems.append(
                f'<polygon class="zone-box" points="{pts_str}" style="fill-opacity: {zop}"/>'
            )
            zlabel = zn.get("label", "")
            if zlabel:
                ledge = zn.get("label_edge", "NE")
                edge_map = zg["edge_map"]
                if ledge not in edge_map and edge_map:
                    ledge = next(iter(edge_map))
                if ledge in edge_map:
                    p0, p1 = to_canvas(edge_map[ledge][0]), to_canvas(edge_map[ledge][1])
                    # Orient left-to-right so text always reads upright (-90° < ang <= +90°)
                    if p1[0] < p0[0] - 1e-3 or (abs(p1[0] - p0[0]) <= 1e-3 and p1[1] < p0[1]):
                        ea, eb = p1, p0
                    else:
                        ea, eb = p0, p1
                    elen = math.hypot(eb[0] - ea[0], eb[1] - ea[1]) or 1.0
                    tx = (eb[0] - ea[0]) / elen
                    ty = (eb[1] - ea[1]) / elen
                    lt = float(zn.get("label_t", 0.5))
                    lx = ea[0] + (eb[0] - ea[0]) * lt
                    ly = ea[1] + (eb[1] - ea[1]) * lt
                    nx, ny = HEX_NORMALS[ledge]
                    lside = zn.get("label_side", "inside")
                    sign = 1.0 if lside == "outside" else -1.0
                    default_off = 11.0 if lside == "outside" else 13.0
                    loff = float(zn.get("label_offset", default_off))
                    lx += sign * nx * loff + float(zn.get("label_dx", 0.0))
                    ly += sign * ny * loff + float(zn.get("label_dy", 0.0))
                    ang = math.degrees(math.atan2(ty, tx))
                    if ang > 90.0:
                        ang -= 180.0
                    elif ang <= -90.0:
                        ang += 180.0
                    xf = f"rotate({fmt(ang)}, {fmt(lx)}, {fmt(ly)})" if abs(ang) > 0.5 else ""
                    anc = zn.get("label_anchor", "middle")
                    zone_elems.append(
                        render_multilines(
                            zlabel,
                            lx,
                            ly,
                            "zone-tag",
                            anc,
                            transform=xf,
                            line_height=12.5,
                            halo_class="zone-tag-halo",
                        )
                    )
        else:
            x0, y0, zw, zh = zg["bounds"]
            zx, zy = to_canvas((x0, y0))
            zone_elems.append(
                f'<rect class="zone-box" x="{fmt(zx)}" y="{fmt(zy)}" width="{fmt(zw)}" '
                f'height="{fmt(zh)}" rx="14" style="fill-opacity: {zop}"/>'
            )
            zlabel = zn.get("label", "")
            if zlabel:
                lpos = zn.get("label_pos", "BL")
                lx = zx + 12 if "L" in lpos else zx + zw - 12
                ly = zy + 15 if "T" in lpos else zy + zh - 12
                anc = "start" if "L" in lpos else "end"
                zone_elems.append(
                    render_multilines(zlabel, lx, ly, "zone-tag", anc, line_height=12.5, halo_class="zone-tag-halo")
                )

    # Layer 1: Ghosted Tullegrond Backdrop
    mesh_d, mesh_pins = build_backdrop_mesh(width, height, origin_x, origin_y, grid_r)

    # Layer 2: Transit Threads, Chevrons & Rotated Labels
    edge_paths: list[str] = []
    edge_chevrons: list[str] = []
    edge_dock_beads: list[str] = []
    edge_labels: list[str] = []

    for ed in edges_raw:
        src_id = ed["from"]
        tgt_id = ed["to"]
        src_c = to_canvas(node_pos[src_id])
        tgt_c = to_canvas(node_pos[tgt_id])
        raw_pts = [src_c] + [to_canvas(hex_to_px(c, r, grid_r)) for c, r in ed.get("route", [])] + [tgt_c]

        lane = float(ed.get("lane", 0.0))
        shifted = offset_polyline(raw_pts, lane * lane_step)

        src_rim = node_radius[src_id] + 1.5
        tgt_rim = node_radius[tgt_id] + 2.2
        trimmed = trim_polyline_to_hexes(shifted, src_c, src_rim, tgt_c, tgt_rim)

        path_d, spans = build_filleted_path(trimmed, fillet_r)
        fam = resolve_family(ed, tokens)
        fam_hex = tokens["families"][fam][theme]
        halo_hex = surf["halo"]
        st_name = ed.get("style", "declared")
        st_cfg = tokens["styles"][st_name]
        sw = float(st_cfg["stroke_width"])
        dash = f' stroke-dasharray="{st_cfg["dasharray"]}"' if st_cfg["dasharray"] else ""
        c_scale = float(st_cfg["chevron_scale"])

        edge_paths.append(
            f'<path d="{path_d}" fill="none" stroke="{fam_hex}" '
            f'stroke-width="{fmt(sw)}" stroke-linecap="round" stroke-linejoin="round"{dash}/>'
        )

        # Docking pin-bead right at target hex rim
        end_pt = trimmed[-1]
        edge_dock_beads.append(
            f'<circle cx="{fmt(end_pt[0])}" cy="{fmt(end_pt[1])}" r="{fmt(max(2.1, sw * 0.92))}" '
            f'fill="{fam_hex}" stroke="{halo_hex}" stroke-width="1.0"/>'
        )

        # Grid-rhythmic directional chevrons along every straight span
        for a, b in spans:
            span_len = math.hypot(b[0] - a[0], b[1] - a[1])
            if span_len < 22.0:
                continue
            tx = (b[0] - a[0]) / span_len
            ty = (b[1] - a[1]) / span_len
            ang_deg = math.degrees(math.atan2(ty, tx))
            n_chev = max(1, int(round((span_len - 10.0) / chevron_step)))
            half_span_used = 0.5 * (n_chev - 1) * chevron_step
            mid_s = 0.5 * span_len
            for idx in range(n_chev):
                s = mid_s - half_span_used + idx * chevron_step
                s = max(13.0, min(span_len - 13.0, s))
                cx = a[0] + tx * s
                cy = a[1] + ty * s
                edge_chevrons.append(render_chevron(cx, cy, ang_deg, fam_hex, halo_hex, c_scale))

        # Relation label along chosen segment
        label = ed.get("label", ed.get("rel", ""))
        if label and spans:
            seg_idx = ed.get("label_seg")
            if seg_idx is None:
                seg_idx = max(range(len(spans)), key=lambda i: math.hypot(spans[i][1][0] - spans[i][0][0], spans[i][1][1] - spans[i][0][1]))
            seg_idx = min(int(seg_idx), len(spans) - 1)
            sa, sb = spans[seg_idx]
            slen = math.hypot(sb[0] - sa[0], sb[1] - sa[1]) or 1.0
            tx = (sb[0] - sa[0]) / slen
            ty = (sb[1] - sa[1]) / slen
            lt = float(ed.get("label_t", 0.5))
            lx = sa[0] + (sb[0] - sa[0]) * lt
            ly = sa[1] + (sb[1] - sa[1]) * lt

            lside = ed.get("label_side", "top")
            loff = float(ed.get("label_offset", 12.5))
            nx, ny = _label_normal(tx, ty, lside)
            lx += nx * loff + float(ed.get("label_dx", 0.0))
            ly += ny * loff + float(ed.get("label_dy", 0.0))

            rot = bool(ed.get("label_rotate", True))
            xf = ""
            anchor = ed.get("label_anchor", "middle")
            if rot:
                ang = math.degrees(math.atan2(ty, tx))
                if ang > 90.0:
                    ang -= 180.0
                elif ang <= -90.0:
                    ang += 180.0
                if abs(ang) > 1.0:
                    xf = f"rotate({fmt(ang)}, {fmt(lx)}, {fmt(ly)})"
            else:
                if lside == "left":
                    anchor = ed.get("label_anchor", "end")
                elif lside == "right":
                    anchor = ed.get("label_anchor", "start")

            edge_labels.append(
                render_multilines(
                    label,
                    lx,
                    ly,
                    "rel-label",
                    anchor,
                    fill_style=fam_hex,
                    transform=xf,
                    line_height=12.0,
                    halo_class="rel-label-halo",
                )
            )

    # Layer 3 & 4: Hexagonal Station Nodes + Symbology + URI Labels
    node_elems: list[str] = []
    node_labels: list[str] = []
    compass_vecs = {
        "N": (0.0, -1.0, "middle"),
        "S": (0.0, 1.0, "middle"),
        "E": (1.0, 0.0, "start"),
        "W": (-1.0, 0.0, "end"),
        "NE": (0.76, -0.76, "start"),
        "NW": (-0.76, -0.76, "end"),
        "SE": (0.76, 0.76, "start"),
        "SW": (-0.76, 0.76, "end"),
    }

    for nid, nd in nodes_raw.items():
        cx, cy = to_canvas(node_pos[nid])
        kind = nd.get("kind", "resource")
        if kind not in ICONS:
            raise KeyError(f"Unknown node kind {kind!r} on node {nid!r}")
        is_hub = bool(nd.get("hub", False))
        r_inner = hub_r if is_hub else node_r

        if is_hub:
            outer_verts = pointy_hex_vertices(cx, cy, hub_outer_r)
            node_elems.append(f'<polygon class="hub-ring" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in outer_verts)}"/>')
            for vx, vy in outer_verts:
                node_elems.append(f'<circle class="hub-pin" cx="{fmt(vx)}" cy="{fmt(vy)}" r="1.45"/>')

        hex_cls = "node-hex-deprecated" if kind == "deprecated" else "node-hex"
        inner_verts = pointy_hex_vertices(cx, cy, r_inner)
        node_elems.append(
            f'<polygon class="{hex_cls}" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in inner_verts)}"/>'
        )
        node_elems.append(f'<g transform="translate({fmt(cx)}, {fmt(cy)})">{ICONS[kind]}</g>')

        badge = nd.get("badge")
        if badge:
            bx = cx + r_inner * 0.78
            by = cy - r_inner * 0.78
            bw = max(16.0, 6.5 * len(str(badge)) + 6.0)
            node_elems.append(
                f'<rect class="node-badge-bg" x="{fmt(bx - 0.5*bw)}" y="{fmt(by - 7)}" '
                f'width="{fmt(bw)}" height="14" rx="7"/>'
                f'<text class="node-badge-text" x="{fmt(bx)}" y="{fmt(by)}" dominant-baseline="central">{html.escape(str(badge))}</text>'
            )

        nlabel = nd.get("label")
        if nlabel:
            lpos = nd.get("label_pos", "N")
            vx, vy, anchor = compass_vecs[lpos]
            dist = (hub_outer_r if is_hub else node_r) + 12.0
            lx = cx + vx * dist + float(nd.get("label_dx", 0.0))
            ly = cy + vy * dist + float(nd.get("label_dy", 0.0))
            node_labels.append(render_multilines(nlabel, lx, ly, "uri-label", anchor, halo_class="uri-label-halo"))

    css = render_theme_css(tokens, theme)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}">
  <style>
  {css}
  </style>
  <defs>
    <radialGradient id="mesh-vignette" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#282828"/>
    </radialGradient>
    <mask id="mesh-fade-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="{width}" height="{height}">
      <rect x="0" y="0" width="{width}" height="{height}" fill="url(#mesh-vignette)"/>
    </mask>
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="{width}" height="{height}" rx="10"/>
  <g id="layer-zones">
    {"".join(zone_elems)}
  </g>
  <g id="layer-tullegrond" mask="url(#mesh-fade-mask)">
    <path class="mesh-line" stroke-width="0.7" d="{mesh_d}"/>
    <g>{mesh_pins}</g>
  </g>
  <g id="layer-threads">
    {"".join(edge_paths)}
    {"".join(edge_chevrons)}
    {"".join(edge_dock_beads)}
  </g>
  <g id="layer-stations">
    {"".join(node_elems)}
  </g>
  <g id="layer-labels">
    {"".join(edge_labels)}
    {"".join(node_labels)}
  </g>
</svg>
'''


# =============================================================================
# 3. Master Cartography Legend Sheet (Semantic Tube Lines + 14 Hex Icons)
# =============================================================================

def _wrap_tokens(text: str, max_chars: int = 41) -> list[str]:
    parts = [p.strip() for p in text.split(",")]
    lines: list[str] = []
    cur = ""
    for idx, part in enumerate(parts):
        suffix = "," if idx < len(parts) - 1 else ""
        token = part + suffix
        if not cur:
            cur = token
        elif len(cur) + 1 + len(token) <= max_chars:
            cur += " " + token
        else:
            lines.append(cur)
            cur = token
    if cur:
        lines.append(cur)
    return lines or [text]


def render_legend_svg(tokens: dict[str, Any], theme: str = "light") -> str:
    grid_r = float(tokens["grid"]["r"])
    hub_r = float(tokens["grid"]["hub_r"])
    hub_outer_r = float(tokens["grid"]["hub_outer_r"])
    width, height = 1010, 612

    mesh_d, mesh_pins = build_backdrop_mesh(width, height, 30.0, 30.0, grid_r)

    surf = tokens["surfaces"][theme]
    halo_hex = surf["halo"]
    ink_hex = surf["ink"]

    # Left column: 9 Semantic Link Families + Line Semantics
    fam_elems: list[str] = []
    y_cursor = 70.0
    for fam_key, fam in tokens["families"].items():
        fam_hex = fam[theme]
        st_name = fam_key if fam_key in ("transport", "deprecated") else "declared"
        st = tokens["styles"][st_name]
        dash = f' stroke-dasharray="{st["dasharray"]}"' if st["dasharray"] else ""
        x0, x1 = 36.0, 146.0
        fam_elems.append(
            f'<line x1="{fmt(x0)}" y1="{fmt(y_cursor)}" x2="{fmt(x1)}" y2="{fmt(y_cursor)}" '
            f'stroke="{fam_hex}" stroke-width="{fmt(st["stroke_width"])}" stroke-linecap="round"{dash}/>'
        )
        fam_elems.append(render_chevron(0.5 * (x0 + x1) - 18.0, y_cursor, 0.0, fam_hex, halo_hex, st["chevron_scale"]))
        fam_elems.append(render_chevron(0.5 * (x0 + x1) + 18.0, y_cursor, 0.0, fam_hex, halo_hex, st["chevron_scale"]))
        fam_elems.append(f'<circle cx="{fmt(x1)}" cy="{fmt(y_cursor)}" r="2.5" fill="{fam_hex}"/>')
        rel_lines = _wrap_tokens(", ".join(fam["relations"]), max_chars=41)
        title_y = y_cursor - (8.0 if len(rel_lines) > 1 else 6.0)
        fam_elems.append(
            f'<text class="legend-text" x="162" y="{fmt(title_y)}" dominant-baseline="central">{html.escape(fam["label"])}</text>'
        )
        for li, rline in enumerate(rel_lines):
            ry = y_cursor + (6.0 if len(rel_lines) > 1 else 8.0) + li * 11.5
            fam_elems.append(
                f'<text class="legend-sub" x="162" y="{fmt(ry)}" dominant-baseline="central">{html.escape(rline)}</text>'
            )
        y_cursor += 46.0 if len(rel_lines) > 1 else 41.0

    # Line status key & honeycomb zone swatch at bottom-left
    status_y = 496.0
    fam_elems.append('<text class="legend-title" x="36" y="474">LINE SEMANTICS &amp; ZONES</text>')
    for idx, (st_key, st_label) in enumerate([
        ("declared", "Explicit link (solid)"),
        ("inferred", "Inferred / composed (dashed)"),
        ("transport", "HTTP redirect / crawl (dotted)"),
    ]):
        sy = status_y + idx * 22.0
        st = tokens["styles"][st_key]
        dash = f' stroke-dasharray="{st["dasharray"]}"' if st["dasharray"] else ""
        fam_elems.append(
            f'<line x1="36" y1="{fmt(sy)}" x2="110" y2="{fmt(sy)}" stroke="{ink_hex}" '
            f'stroke-width="{fmt(st["stroke_width"])}" stroke-linecap="round"{dash}/>'
        )
        fam_elems.append(
            f'<text class="legend-sub" x="122" y="{fmt(sy)}" dominant-baseline="central">{html.escape(st_label)}</text>'
        )

    # Miniature nested pointy-top honeycomb zone swatch
    zy = status_y + 3 * 22.0 + 4.0
    z_op = surf["zone_opacities"][0]
    outer_pts = pointy_hex_vertices(73.0, zy, 12.5)
    inner_pts = pointy_hex_vertices(73.0, zy, 7.5)
    fam_elems.append(
        f'<polygon class="zone-box" points="{" ".join(f"{fmt(px)},{fmt(py)}" for px, py in outer_pts)}" style="fill-opacity: {z_op}"/>'
    )
    fam_elems.append(
        f'<polygon class="zone-box" points="{" ".join(f"{fmt(px)},{fmt(py)}" for px, py in inner_pts)}" style="fill-opacity: {z_op}"/>'
    )
    fam_elems.append(
        f'<text class="legend-sub" x="122" y="{fmt(zy)}" dominant-baseline="central">Honeycomb zone (nested = cumulative)</text>'
    )

    # Right column: 14 Hexagonal Station Symbology + Hub callout
    icon_elems: list[str] = []
    kinds = list(tokens["node_kinds"].items())
    for idx, (kind, meta) in enumerate(kinds):
        col_i = idx // 7
        row_i = idx % 7
        cx = 492.0 + col_i * 258.0
        cy = 84.0 + row_i * 60.0
        hex_cls = "node-hex-deprecated" if kind == "deprecated" else "node-hex"
        verts = pointy_hex_vertices(cx, cy, 16.5)
        icon_elems.append(
            f'<polygon class="{hex_cls}" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in verts)}"/>'
        )
        icon_elems.append(f'<g transform="translate({fmt(cx)}, {fmt(cy)}) scale(0.92)">{ICONS[kind]}</g>')
        icon_elems.append(
            f'<text class="legend-text" x="{fmt(cx + 26)}" y="{fmt(cy - 6)}" dominant-baseline="central">{html.escape(meta["label"])}</text>'
        )
        icon_elems.append(
            f'<text class="legend-sub" x="{fmt(cx + 26)}" y="{fmt(cy + 8)}" dominant-baseline="central">{html.escape(kind)}</text>'
        )

    # Interchange hub callout bottom-right
    hx, hy = 497.0, 524.0
    outer_verts = pointy_hex_vertices(hx, hy, hub_outer_r * 0.9)
    inner_verts = pointy_hex_vertices(hx, hy, hub_r * 0.85)
    icon_elems.append(f'<polygon class="hub-ring" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in outer_verts)}"/>')
    for vx, vy in outer_verts:
        icon_elems.append(f'<circle class="hub-pin" cx="{fmt(vx)}" cy="{fmt(vy)}" r="1.35"/>')
    icon_elems.append(f'<polygon class="node-hex" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in inner_verts)}"/>')
    icon_elems.append(f'<g transform="translate({fmt(hx)}, {fmt(hy)}) scale(0.92)">{ICONS["concept"]}</g>')
    icon_elems.append(f'<text class="legend-text" x="{fmt(hx + 34)}" y="{fmt(hy - 6)}" dominant-baseline="central">Interchange Hub (Double Lace Rim)</text>')
    icon_elems.append(f'<text class="legend-sub" x="{fmt(hx + 34)}" y="{fmt(hy + 9)}" dominant-baseline="central">Central conceptual / API / catalog anchor</text>')

    css = render_theme_css(tokens, theme)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}">
  <style>
  {css}
  </style>
  <defs>
    <radialGradient id="mesh-vignette" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#282828"/>
    </radialGradient>
    <mask id="mesh-fade-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="{width}" height="{height}">
      <rect x="0" y="0" width="{width}" height="{height}" fill="url(#mesh-vignette)"/>
    </mask>
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="{width}" height="{height}" rx="10"/>
  <g mask="url(#mesh-fade-mask)">
    <path class="mesh-line" stroke-width="0.7" d="{mesh_d}"/>
    <g>{mesh_pins}</g>
  </g>
  <rect class="zone-box" x="18" y="18" width="424" height="576" rx="14" style="fill-opacity: 0.025"/>
  <rect class="zone-box" x="458" y="18" width="534" height="576" rx="14" style="fill-opacity: 0.025"/>
  <text class="legend-title" x="36" y="42">SEMANTIC LINK FAMILIES (TRANSIT LINES)</text>
  <text class="legend-title" x="476" y="42">HEXAGONAL STATION SYMBOLOGY (14 RESOURCE TYPES)</text>
  <g>{"".join(fam_elems)}</g>
  <g>{"".join(icon_elems)}</g>
</svg>
'''


# =============================================================================
# 4. CLI Entrypoint
# =============================================================================

def main() -> None:
    parser = argparse.ArgumentParser(description="Render 60-degree Hex-Lace Transit Cartography maps.")
    parser.add_argument("--svg-only", action="store_true", help="Skip PNG rasterization.")
    parser.add_argument("--map", default=None, help="Render only a specific map stem.")
    args = parser.parse_args()

    tokens = load_tokens()
    SVG_DIR.mkdir(parents=True, exist_ok=True)
    if not args.svg_only:
        if not shutil.which("rsvg-convert"):
            raise RuntimeError("rsvg-convert is required for PNG rasterization (or pass --svg-only).")
        PNG_DIR.mkdir(parents=True, exist_ok=True)

    export_icons_json(CART_DIR / "icons.json")

    rendered: list[tuple[Path, Path | None]] = []

    if args.map is None or args.map == "rt-cartography-legend":
        for theme, suffix in (("light", ""), ("dark", "-inverse")):
            svg_str = render_legend_svg(tokens, theme=theme)
            ET.fromstring(svg_str)
            svg_path = SVG_DIR / f"rt-cartography-legend{suffix}.svg"
            svg_path.write_text(svg_str, encoding="utf-8")
            print(f"Wrote {svg_path.relative_to(CART_DIR)} ({len(svg_str)} bytes)")
            png_path = (PNG_DIR / f"rt-cartography-legend{suffix}.png") if not args.svg_only else None
            if png_path is not None:
                render_png(svg_path, png_path, 1400)
                print(f"Rendered {png_path.relative_to(CART_DIR)}")
            rendered.append((svg_path, png_path))

    for yaml_path in sorted(MAPS_DIR.glob("*.map.yaml")):
        stem = yaml_path.name.replace(".map.yaml", "")
        if args.map is not None and args.map != stem:
            continue
        spec = yaml.safe_load(yaml_path.read_text(encoding="utf-8"))
        for theme, suffix in (("light", ""), ("dark", "-inverse")):
            svg_str = render_map_svg(spec, tokens, theme=theme)
            ET.fromstring(svg_str)
            svg_path = SVG_DIR / f"{stem}{suffix}.svg"
            svg_path.write_text(svg_str, encoding="utf-8")
            print(f"Wrote {svg_path.relative_to(CART_DIR)} ({len(svg_str)} bytes)")
            png_path = (PNG_DIR / f"{stem}{suffix}.png") if not args.svg_only else None
            if png_path is not None:
                render_png(svg_path, png_path, 1400)
                print(f"Rendered {png_path.relative_to(CART_DIR)}")
            rendered.append((svg_path, png_path))


if __name__ == "__main__":
    main()
