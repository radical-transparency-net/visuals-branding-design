"""Deterministic 5-layer SVG serializer and PNG rasterizer for `rt-plot`."""

from __future__ import annotations

import base64
import html
import math
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from rt_plot.icons import ICONS
from rt_plot.lattice import fmt, hex_to_px, pointy_hex_vertices
from rt_plot.layout import ComputedLayout, LabelLayout, compute_layout
from rt_plot.model import MapSpec, effective_tokens
from rt_plot.tokens import Tokens


def sanitize_svg_id(raw: str) -> str:
    """Sanitize an identifier into a valid DOM/SVG `id` attribute."""
    cleaned = re.sub(r"[^A-Za-z0-9_.:-]+", "-", raw.strip()).strip("-")
    if not cleaned:
        return "rt-plot-map"
    if not re.match(r"^[A-Za-z_]", cleaned):
        cleaned = f"rt-{cleaned}"
    return cleaned


def _scope_selector_list(sel_text: str, prefix: str) -> str:
    parts: list[str] = []
    for raw_sel in sel_text.split(","):
        sel = raw_sel.strip()
        if not sel:
            continue
        if sel.startswith(prefix):
            parts.append(sel)
        elif sel == "svg" or sel.startswith(("svg.", "svg#", "svg[", "svg:")):
            parts.append(prefix + sel[3:])
        elif sel.startswith(":root"):
            parts.append(prefix + sel[5:])
        else:
            parts.append(f"{prefix} {sel}")
    return ", ".join(parts)


def scope_css(css_text: str, scope_id: str) -> str:
    """Scope CSS rules under `#<scope_id>` so multiple inline SVGs stay isolated."""
    prefix = f"#{scope_id}"
    cleaned = re.sub(r"/\*[\s\S]*?\*/", "", css_text)
    out: list[str] = []
    i = 0
    n = len(cleaned)
    while i < n:
        while i < n and cleaned[i].isspace():
            i += 1
        if i >= n:
            break
        brace_idx = cleaned.find("{", i)
        if brace_idx < 0:
            break
        header = cleaned[i:brace_idx].strip()
        depth = 1
        j = brace_idx + 1
        while j < n and depth > 0:
            if cleaned[j] == "{":
                depth += 1
            elif cleaned[j] == "}":
                depth -= 1
            j += 1
        body = cleaned[brace_idx + 1 : j - 1]
        if header.startswith("@"):
            if header.lower().startswith(("@keyframes", "@font-face", "@property")):
                out.append(f"{header} {{{body}}}")
            else:
                out.append(f"{header} {{\n  {scope_css(body, scope_id)}\n}}")
        else:
            scoped_hdr = _scope_selector_list(header, prefix)
            if scoped_hdr:
                out.append(f"{scoped_hdr} {{{body}}}")
        i = j
    return "\n  ".join(out)


def render_theme_css(
    tokens: Tokens,
    theme: str,
    text_scale: float = 1.0,
    scope_id: str | None = None,
    theme_css: str | None = None,
) -> str:
    """Emit scoped static literal-color CSS classes for light or dark polarity SVG exports."""
    surf = tokens.surfaces[theme]
    deprecated_col = tokens.families["deprecated"].color_for(theme)
    mono_font = "'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace"
    sans_font = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif"

    uri_fs = fmt(11.5 * text_scale)
    uri_halo = fmt(5.0 * text_scale)
    rel_fs = fmt(10.5 * text_scale)
    rel_halo = fmt(4.5 * text_scale)
    zone_fs = fmt(10.5 * text_scale)
    zone_halo = fmt(3.5 * text_scale)
    pill_fs = fmt(10.0 * text_scale)
    split_fs = fmt(9.5 * text_scale)

    p = f"#{scope_id} " if scope_id else ""

    lines = [
        f"{p}.canvas-bg {{ fill: {surf.bg}; }}",
        f"{p}.mesh-line {{ fill: none; stroke: {surf.mesh_stroke}; stroke-opacity: {surf.mesh_opacity}; stroke-linecap: round; stroke-linejoin: round; }}",
        f"{p}.mesh-pin {{ fill: {surf.mesh_stroke}; fill-opacity: {surf.mesh_pin_opacity}; }}",
        f"{p}.zone-box {{ fill: {surf.zone_fill}; stroke: {surf.zone_fill}; stroke-opacity: {surf.zone_border_opacity}; stroke-dasharray: 5 4; stroke-width: 1.15; stroke-linejoin: round; }}",
        f"{p}.zone-box-tinted {{ stroke-opacity: 0.72; stroke-width: 1.35; stroke-linejoin: round; }}",
    ]
    for s_idx, op in enumerate(surf.zone_opacities):
        lines.append(f"{p}.zone-box.zone-shade-{s_idx} {{ fill-opacity: {fmt(op)}; }}")
    for s_idx, op in enumerate(surf.zone_tint_opacities):
        lines.append(f"{p}.zone-box-tinted.zone-shade-{s_idx} {{ fill-opacity: {fmt(op)}; }}")

    lines.extend([
        f"{p}.zone-tag-halo {{ font-family: {sans_font}; font-size: {zone_fs}px; font-weight: 700; letter-spacing: 0.08em; fill: none; stroke: {surf.halo}; stroke-width: {zone_halo}px; stroke-opacity: 0.72; stroke-linejoin: round; stroke-linecap: round; }}",
        f"{p}.zone-tag {{ font-family: {sans_font}; font-size: {zone_fs}px; font-weight: 700; letter-spacing: 0.08em; fill: {surf.muted}; }}",
        f"{p}.thread-path {{ fill: none; stroke-linecap: round; stroke-linejoin: round; }}",
        f"{p}.thread-chevron-halo {{ fill: {surf.halo}; stroke: {surf.halo}; stroke-width: 2.2; stroke-linejoin: round; }}",
        f"{p}.thread-dock {{ stroke: {surf.halo}; stroke-width: 1.0; }}",
        f"{p}.node-hex {{ fill: {surf.node_fill}; stroke: {surf.node_rim}; stroke-width: 2.1; stroke-linejoin: round; }}",
        f"{p}.node-hex-deprecated {{ fill: {surf.node_fill}; stroke: {deprecated_col}; stroke-width: 2.1; stroke-dasharray: 4 3; stroke-linejoin: round; }}",
        f"{p}.node-hex-missing {{ fill: {surf.node_fill}; stroke: {surf.missing_rim}; stroke-width: 1.85; stroke-dasharray: 4 3; stroke-linejoin: round; }}",
        f"{p}.missing-q-bg {{ fill: {surf.missing_rim}; }}",
        f"{p}.missing-q-text {{ font-family: {sans_font}; font-size: 8.5px; font-weight: 700; fill: {surf.node_fill}; text-anchor: middle; }}",
        f"{p}.indicator-text {{ font-family: {sans_font}; font-size: 8.5px; font-weight: 700; fill: {surf.node_fill}; text-anchor: middle; }}",
        f"{p}.hub-ring {{ fill: none; stroke: {surf.node_rim}; stroke-width: 1.1; stroke-opacity: 0.65; stroke-linejoin: round; }}",
        f"{p}.hub-pin {{ fill: {surf.node_rim}; fill-opacity: 0.75; }}",
        f"{p}.icon-stroke {{ fill: none; stroke: {surf.node_rim}; stroke-linecap: round; stroke-linejoin: round; }}",
        f"{p}.icon-fill {{ fill: {surf.node_rim}; }}",
        f"{p}.uri-label-halo {{ font-family: {mono_font}; font-size: {uri_fs}px; font-weight: 600; fill: none; stroke: {surf.halo}; stroke-width: {uri_halo}px; stroke-linejoin: round; stroke-linecap: round; }}",
        f"{p}.uri-label {{ font-family: {mono_font}; font-size: {uri_fs}px; font-weight: 600; fill: {surf.ink}; }}",
        f"{p}.rel-label-halo {{ font-family: {mono_font}; font-size: {rel_fs}px; font-weight: 700; fill: none; stroke: {surf.halo}; stroke-width: {rel_halo}px; stroke-linejoin: round; stroke-linecap: round; }}",
        f"{p}.rel-label {{ font-family: {mono_font}; font-size: {rel_fs}px; font-weight: 700; }}",
        f"{p}.pill-bg {{ fill: {surf.pill_bg}; stroke-width: {fmt(surf.pill_border_width)}; stroke-linejoin: round; }}",
        f"{p}.pill-border {{ fill: none; stroke-width: {fmt(surf.pill_border_width)}; stroke-linejoin: round; }}",
        f"{p}.pill-label-text {{ font-family: {mono_font}; font-size: {pill_fs}px; font-weight: 700; }}",
        f"{p}.pill-badge-text {{ font-family: {sans_font}; font-size: {pill_fs}px; font-weight: 700; fill: {surf.node_fill}; text-anchor: middle; }}",
        f"{p}.pill-count-text {{ font-family: {sans_font}; font-size: {pill_fs}px; font-weight: 700; fill: {surf.node_fill}; text-anchor: middle; }}",
        f"{p}.station-pill-rect {{ fill: {surf.pill_bg}; stroke: {surf.ink}; stroke-width: 1.25; stroke-linejoin: round; }}",
        f"{p}.station-pill-border {{ fill: none; stroke: {surf.ink}; stroke-width: 1.25; stroke-linejoin: round; }}",
        f"{p}.station-pill-badge-bg {{ fill: {surf.ink}; }}",
        f"{p}.station-pill-badge-text {{ font-family: {sans_font}; font-size: {split_fs}px; font-weight: 700; letter-spacing: 0.04em; fill: {surf.node_fill}; text-anchor: middle; }}",
        f"{p}.zone-pill-bg {{ fill: {surf.pill_bg}; }}",
        f"{p}.zone-pill-badge-bg {{ fill: {surf.ink}; }}",
        f"{p}.zone-pill-border {{ fill: none; stroke: {surf.ink}; stroke-width: 1.25; }}",
        f"{p}.zone-pill-badge-text {{ font-family: {sans_font}; font-size: {split_fs}px; font-weight: 700; letter-spacing: 0.04em; fill: {surf.node_fill}; text-anchor: middle; }}",
        f"{p}.zone-pill-label-text {{ font-family: {sans_font}; font-size: {split_fs}px; font-weight: 600; fill: {surf.ink}; text-anchor: middle; }}",
        f"{p}.node-badge-bg {{ fill: {surf.ink}; }}",
        f"{p}.node-badge-text {{ font-family: {mono_font}; font-size: 9px; font-weight: 700; fill: {surf.node_fill}; text-anchor: middle; }}",
        f"{p}.legend-title {{ font-family: {sans_font}; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; fill: {surf.ink}; }}",
        f"{p}.legend-text {{ font-family: {sans_font}; font-size: 11px; font-weight: 600; fill: {surf.ink}; }}",
        f"{p}.legend-sub {{ font-family: {mono_font}; font-size: 9.5px; fill: {surf.muted}; }}",
    ])

    for fam_key, fam in tokens.families.items():
        f_hex = fam.color_for(theme)
        fc = f"{p}.family-{fam_key}"
        lines.extend([
            f"{fc} .thread-path {{ stroke: {f_hex}; }}",
            f"{fc} .thread-chevron {{ fill: {f_hex}; }}",
            f"{fc} .thread-dock {{ fill: {f_hex}; }}",
            f"{fc} .pill-bg, {fc} .pill-border {{ stroke: {f_hex}; }}",
            f"{fc} .pill-label-text {{ fill: {f_hex}; }}",
            f"{fc} .pill-badge-cap {{ fill: {f_hex}; }}",
            f"{fc} .pill-count-cap {{ fill: {f_hex}; }}",
            f"{fc} .rel-label {{ fill: {f_hex}; }}",
            f"{fc} .zone-box-tinted {{ fill: {f_hex}; stroke: {f_hex}; }}",
            f"{fc} .zone-pill-badge-bg {{ fill: {f_hex}; }}",
            f"{fc} .zone-pill-border {{ stroke: {f_hex}; }}",
            f"{fc} .zone-pill-label-text {{ fill: {f_hex}; }}",
        ])

    if theme_css and theme_css.strip():
        scoped_custom = scope_css(theme_css, scope_id) if scope_id else theme_css.strip()
        if scoped_custom:
            lines.append(scoped_custom)

    return "\n  ".join(lines)


def build_backdrop_mesh(
    width: float,
    height: float,
    origin_x: float,
    origin_y: float,
    grid_r: float,
) -> tuple[str, str]:
    """Generate the 60-degree tullegrond backdrop mesh aligned to hex centers."""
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


def render_chevron(
    cx: float,
    cy: float,
    angle_deg: float,
    color_hex: str | None,
    halo_hex: str,
    scale: float,
    opacity: float = 1.0,
) -> str:
    """Render a haloed directional chevron glyph centered at `(cx, cy)`."""
    d = "M -4.2 -3.3 L 3.4 0 L -4.2 3.3 L -1.8 0 Z"
    op_attr = f' opacity="{fmt(opacity)}"' if opacity < 0.999 else ""
    if color_hex:
        return (
            f'<g transform="translate({fmt(cx)}, {fmt(cy)}) rotate({fmt(angle_deg)}) scale({fmt(scale)})">'
            f'<path d="{d}" fill="{halo_hex}" stroke="{halo_hex}" stroke-width="2.2" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="{color_hex}"{op_attr}/>'
            f"</g>"
        )
    return (
        f'<g transform="translate({fmt(cx)}, {fmt(cy)}) rotate({fmt(angle_deg)}) scale({fmt(scale)})">'
        f'<path class="thread-chevron-halo" d="{d}"/>'
        f'<path class="thread-chevron" d="{d}"{op_attr}/>'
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
    opacity: float = 1.0,
) -> str:
    """Render single- or multi-line SVG text with optional two-pass `-halo` underlay."""
    lines = text.split("\n")
    attr_xf = f' transform="{transform}"' if transform else ""

    def _emit_text(cls: str, include_fill: bool) -> str:
        attr_fill = f' fill="{fill_style}"' if (include_fill and fill_style) else ""
        attr_op = f' opacity="{fmt(opacity)}"' if (include_fill and opacity < 0.999) else ""
        if len(lines) == 1:
            return (
                f'<text class="{cls}" x="{fmt(x)}" y="{fmt(y)}" '
                f'text-anchor="{anchor}" dominant-baseline="central"{attr_fill}{attr_op}{attr_xf}>'
                f"{html.escape(lines[0])}</text>"
            )
        y_start = y - 0.5 * (len(lines) - 1) * line_height
        tspans = []
        for idx, line in enumerate(lines):
            dy_attr = "0" if idx == 0 else fmt(line_height)
            tspans.append(f'<tspan x="{fmt(x)}" dy="{dy_attr}">{html.escape(line)}</tspan>')
        return (
            f'<text class="{cls}" x="{fmt(x)}" y="{fmt(y_start)}" '
            f'text-anchor="{anchor}" dominant-baseline="central"{attr_fill}{attr_op}{attr_xf}>'
            + "".join(tspans)
            + "</text>"
        )

    if halo_class:
        return _emit_text(halo_class, False) + _emit_text(css_class, True)
    return _emit_text(css_class, True)


def _resolve_focus_sets(layout: ComputedLayout, focus: dict[str, Any] | None) -> dict[str, Any]:
    if not focus:
        return {"active": False}
    f_zones = {str(z) for z in (focus.get("zones") or ())}
    f_stations = {str(s) for s in (focus.get("stations") or ())}
    f_families = {str(f) for f in (focus.get("families") or ())}
    f_edges = {e if isinstance(e, int) else str(e) for e in (focus.get("edges") or ())}
    if not (f_zones or f_stations or f_families or f_edges):
        return {"active": False}

    for zl in layout.zones:
        if str(zl.spec.get("id", "")) in f_zones:
            for nid in zl.spec.get("nodes", ()):
                f_stations.add(str(nid))

    focused_threads: set[int] = set()
    for tl in layout.threads:
        th = tl.thread
        if (
            th.family in f_families
            or th.index in f_edges
            or f"{th.src}->{th.tgt}" in f_edges
            or th.src in f_stations
            or th.tgt in f_stations
        ):
            focused_threads.add(th.index)

    focused_stations = set(f_stations)
    for tl in layout.threads:
        if tl.thread.index in focused_threads:
            focused_stations.add(tl.thread.src)
            focused_stations.add(tl.thread.tgt)

    focused_zones = set(f_zones)
    for zl in layout.zones:
        zid = str(zl.spec.get("id", ""))
        zfam = zl.spec.get("family")
        znodes = {str(n) for n in zl.spec.get("nodes", ())}
        if (zfam and str(zfam) in f_families) or (znodes & f_stations):
            focused_zones.add(zid)

    focused_bundles = {
        bl.id for bl in layout.bundle_labels if any(idx in focused_threads for idx in bl.thread_indices)
    }
    return {
        "active": True,
        "threads": focused_threads,
        "stations": focused_stations,
        "zones": focused_zones,
        "bundles": focused_bundles,
    }


def _join_classes(base: list[str], extra: tuple[str, ...]) -> str:
    seen: set[str] = set()
    out: list[str] = []
    for c in (*base, *extra):
        if c and c not in seen:
            seen.add(c)
            out.append(c)
    return " ".join(out)


def _render_edge_pill(
    lbl: LabelLayout,
    root_id: str,
    pill_idx: int,
    text_scale: float,
    border_w: float,
    dasharray: str | None,
    opacity: float,
    cls_str: str,
    extra_attrs: str = "",
) -> str:
    assert lbl.pill_rect is not None
    rx, ry, rw, rh = lbl.pill_rect
    cx = rx + 0.5 * rw
    cy = ry + 0.5 * rh
    dash_attr = f' stroke-dasharray="{dasharray}"' if dasharray else ""
    op_attr = f' opacity="{fmt(opacity)}"' if opacity < 0.999 else ""
    rot_open = f'<g transform="rotate({fmt(lbl.angle_deg)}, {fmt(cx)}, {fmt(cy)})">' if abs(lbl.angle_deg) > 0.5 else ""
    rot_close = "</g>" if rot_open else ""

    if lbl.split_badge_w > 0.0 or (lbl.count_text is not None and lbl.count_cap_w > 0.0):
        bw = lbl.split_badge_w
        cap_w = lbl.count_cap_w
        body_w = rw - bw - cap_w
        body_cx = rx + bw + 0.5 * body_w
        clip_id = f"pill-clip-{root_id}-{pill_idx}"
        parts: list[str] = [
            f'<g class="{html.escape(cls_str)}"{extra_attrs}{op_attr}>{rot_open}',
            f'<clipPath id="{clip_id}"><rect x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="{fmt(0.5 * rh)}"/></clipPath>',
            f'<rect class="pill-bg" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="{fmt(0.5 * rh)}" stroke="none"/>',
        ]
        if bw > 0.0 and lbl.badge_text:
            parts.append(
                f'<g clip-path="url(#{clip_id})"><rect class="pill-badge-cap" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(bw)}" height="{fmt(rh)}"/></g>'
            )
        if cap_w > 0.0 and lbl.count_text is not None:
            cap_x = rx + rw - cap_w
            parts.append(
                f'<g clip-path="url(#{clip_id})"><rect class="pill-count-cap" x="{fmt(cap_x)}" y="{fmt(ry)}" width="{fmt(cap_w)}" height="{fmt(rh)}"/></g>'
            )
        parts.append(
            f'<rect class="pill-border" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" '
            f'rx="{fmt(0.5 * rh)}" stroke-width="{fmt(border_w)}"{dash_attr}/>'
        )
        if bw > 0.0 and lbl.badge_text:
            parts.append(
                f'<text class="pill-badge-text" x="{fmt(rx + 0.5 * bw)}" y="{fmt(cy)}" dominant-baseline="central">'
                f"{html.escape(lbl.badge_text)}</text>"
            )
        if lbl.text:
            parts.append(
                render_multilines(
                    lbl.text,
                    body_cx,
                    cy,
                    "pill-label-text",
                    "middle",
                    line_height=lbl.line_height,
                )
            )
        if cap_w > 0.0 and lbl.count_text is not None:
            cap_cx = rx + rw - 0.5 * cap_w
            parts.append(
                f'<text class="pill-count-text" x="{fmt(cap_cx)}" y="{fmt(cy)}" dominant-baseline="central">'
                f"{html.escape(lbl.count_text)}</text>"
            )
        parts.append(f"{rot_close}</g>")
        return "".join(parts)

    pad_x = 7.0 * text_scale
    if lbl.anchor == "start":
        text_x = rx + pad_x
    elif lbl.anchor == "end":
        text_x = rx + rw - pad_x
    else:
        text_x = cx

    text_svg = render_multilines(
        lbl.text,
        text_x,
        cy,
        "pill-label-text",
        lbl.anchor,
        line_height=lbl.line_height,
    )
    return (
        f'<g class="{html.escape(cls_str)}"{extra_attrs}{op_attr}>{rot_open}'
        f'<rect class="pill-bg" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" '
        f'rx="{fmt(0.5 * rh)}" stroke-width="{fmt(border_w)}"{dash_attr}/>'
        f"{text_svg}{rot_close}</g>"
    )


def render_zones_layer(
    layout: ComputedLayout,
    tokens: Tokens,
    theme: str,
    focus_sets: dict[str, Any] | None = None,
) -> str:
    """L0 — Monochrome or tinted Honeycomb Zones (optional)."""
    surf = tokens.surfaces[theme]
    n_mono_shades = len(surf.zone_opacities)
    n_tint_shades = len(surf.zone_tint_opacities)
    elems: list[str] = []
    for zl in layout.zones:
        zid = str(zl.spec.get("id", ""))
        zfam = zl.spec.get("family")
        zstate = str(zl.spec.get("state", "normal"))
        dimmed = zstate == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and zid not in focus_sets["zones"]
        )
        op_attr = f' opacity="{fmt(surf.dimmed_opacity)}"' if dimmed else ""
        fam_attr = f' data-family="{html.escape(str(zfam))}"' if zfam else ""
        id_attr = f' id="{html.escape(zl.html_id)}"' if zl.html_id else ""

        base_cls = ["zone-group", f"state-{zstate}"]
        if zfam and str(zfam) in tokens.families:
            base_cls.append(f"family-{zfam}")
        cls_str = _join_classes(base_cls, zl.css_classes)

        g_head = (
            f'<g{id_attr} class="{html.escape(cls_str)}" data-zone-id="{html.escape(zid)}"'
            f'{fam_attr} data-state="{html.escape(zstate)}"{op_attr}>'
        )

        shade = int(zl.spec.get("shade", 0))
        if zfam and str(zfam) in tokens.families:
            s_idx = shade % n_tint_shades
            cls = f"zone-box-tinted zone-shade-{s_idx}"
        else:
            s_idx = shade % n_mono_shades
            cls = f"zone-box zone-shade-{s_idx}"

        inner: list[str] = []
        if zl.shape == "poly":
            pts_str = " ".join(f"{fmt(px)},{fmt(py)}" for px, py in zl.points)
            inner.append(f'<polygon class="{cls}" points="{pts_str}"/>')
        elif zl.bounds is not None:
            zx, zy, zw, zh = zl.bounds
            inner.append(
                f'<rect class="{cls}" x="{fmt(zx)}" y="{fmt(zy)}" width="{fmt(zw)}" '
                f'height="{fmt(zh)}" rx="14"/>'
            )
        if zl.label is not None and zl.label.style != "pill":
            inner.append(
                render_multilines(
                    zl.label.text,
                    zl.label.x,
                    zl.label.y,
                    "zone-tag",
                    zl.label.anchor,
                    transform=zl.label.transform,
                    line_height=zl.label.line_height,
                    halo_class="zone-tag-halo",
                )
            )
        elems.append(g_head + "".join(inner) + "</g>")
    return "".join(elems)


def render_tullegrond_layer(layout: ComputedLayout) -> tuple[str, str]:
    """L1 — Ghosted 60-degree tullegrond backdrop mesh and fade mask."""
    return build_backdrop_mesh(
        layout.width, layout.height, layout.origin_x, layout.origin_y, layout.grid_r
    )


def render_threads_layer(
    layout: ComputedLayout,
    tokens: Tokens,
    theme: str,
    focus_sets: dict[str, Any] | None = None,
) -> str:
    """L2 — Filleted transit threads, directional chevrons, and docking beads."""
    surf = tokens.surfaces[theme]
    halo_hex = surf.halo
    groups: list[str] = []

    for tl in layout.threads:
        th = tl.thread
        st_cfg = tokens.styles[th.style]
        sw = st_cfg.stroke_width
        dash = f' stroke-dasharray="{st_cfg.dasharray}"' if st_cfg.dasharray else ""
        op_attr = f' stroke-opacity="{fmt(st_cfg.opacity)}"' if st_cfg.opacity < 0.999 else ""
        fill_op_attr = f' fill-opacity="{fmt(st_cfg.opacity)}"' if st_cfg.opacity < 0.999 else ""

        dimmed = th.state == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and th.index not in focus_sets["threads"]
        )
        g_op = f' opacity="{fmt(surf.dimmed_opacity)}"' if dimmed else ""
        b_attr = f' data-bundle-id="{html.escape(tl.bundle_id)}"' if tl.bundle_id else ""
        id_attr = f' id="{html.escape(th.html_id)}"' if th.html_id else ""
        cls_str = _join_classes(
            ["thread-edge", f"family-{th.family}", f"style-{th.style}", f"state-{th.state}"],
            th.css_classes,
        )
        g_head = (
            f'<g{id_attr} class="{html.escape(cls_str)}" data-edge-index="{th.index}" '
            f'data-src="{html.escape(th.src)}" data-tgt="{html.escape(th.tgt)}" '
            f'data-family="{html.escape(th.family)}" data-style="{html.escape(th.style)}" '
            f'data-state="{html.escape(th.state)}"{b_attr}{g_op}>'
        )

        parts = [
            f'<path class="thread-path" d="{tl.path_d}" '
            f'stroke-width="{fmt(sw)}"{dash}{op_attr}/>'
        ]
        for ch in tl.chevrons:
            parts.append(
                render_chevron(ch.cx, ch.cy, ch.angle_deg, None, halo_hex, ch.scale, opacity=st_cfg.opacity)
            )
        parts.append(
            f'<circle class="thread-dock" cx="{fmt(tl.dock_pt[0])}" cy="{fmt(tl.dock_pt[1])}" '
            f'r="{fmt(max(2.1, sw * 0.92))}"{fill_op_attr}/>'
        )
        groups.append(g_head + "".join(parts) + "</g>")

    return "".join(groups)


def _resolve_indicator_color(tone: str | None, tokens: Tokens, theme: str) -> str:
    surf = tokens.surfaces[theme]
    if tone == "muted":
        return surf.missing_rim
    if tone == "ink":
        return surf.ink
    if tone == "ok":
        return tokens.families["identity"].color_for(theme)
    if tone == "warn":
        return tokens.families["structure"].color_for(theme)
    if tone == "danger":
        return tokens.families["deprecated"].color_for(theme)
    if tone and tone in tokens.families:
        return tokens.families[tone].color_for(theme)
    return surf.ink


def _render_indicator_glyph(icon: str, mx: float, my: float, fg_hex: str) -> str:
    key = icon.strip().lower()
    if key in ("check", "✓"):
        return (
            f'<g transform="translate({fmt(mx)}, {fmt(my)})">'
            f'<path class="indicator-glyph-stroke" d="M -2.7 0.2 L -0.7 2.3 L 2.9 -2.1" fill="none" stroke="{fg_hex}" '
            f'stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></g>'
        )
    if key in ("x", "×", "error"):
        return (
            f'<g transform="translate({fmt(mx)}, {fmt(my)})">'
            f'<path class="indicator-glyph-stroke" d="M -2.2 -2.2 L 2.2 2.2 M 2.2 -2.2 L -2.2 2.2" fill="none" stroke="{fg_hex}" '
            f'stroke-width="1.65" stroke-linecap="round"/></g>'
        )
    if key == "lock":
        return (
            f'<g transform="translate({fmt(mx)}, {fmt(my)})">'
            f'<path class="indicator-glyph-stroke" d="M -1.8 -0.4 V -1.7 A 1.8 1.8 0 0 1 1.8 -1.7 V -0.4" fill="none" stroke="{fg_hex}" '
            f'stroke-width="1.25" stroke-linecap="round"/>'
            f'<rect class="indicator-glyph-fill" x="-2.6" y="-0.4" width="5.2" height="3.8" rx="0.9" fill="{fg_hex}"/></g>'
        )
    if key == "clock":
        return (
            f'<g transform="translate({fmt(mx)}, {fmt(my)})">'
            f'<circle class="indicator-glyph-stroke" cx="0" cy="0" r="3.2" fill="none" stroke="{fg_hex}" stroke-width="1.2"/>'
            f'<path class="indicator-glyph-stroke" d="M 0 -1.8 V 0.2 L 1.4 1.1" fill="none" stroke="{fg_hex}" '
            f'stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></g>'
        )

    if key == "info":
        disp = "i"
    elif key == "question":
        disp = "?"
    elif key in ("warn", "warning"):
        disp = "!"
    else:
        disp = icon.strip()[:2]
    fs_attr = ' style="font-size: 7.2px;"' if len(disp) >= 2 else ""
    return (
        f'<text class="indicator-text" x="{fmt(mx)}" y="{fmt(my)}" '
        f'dominant-baseline="central"{fs_attr}>{html.escape(disp)}</text>'
    )


def render_stations_layer(
    layout: ComputedLayout,
    tokens: Tokens,
    theme: str,
    icons: dict[str, str],
    focus_sets: dict[str, Any] | None = None,
) -> str:
    """L3 — Hexagonal station nodes, double-rim hubs, missing/deprecated rims, badges, and indicators."""
    surf = tokens.surfaces[theme]
    elems: list[str] = []
    for sl in layout.stations.values():
        st = sl.station
        dimmed = st.state == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and st.id not in focus_sets["stations"]
        )
        g_op = f' opacity="{fmt(surf.dimmed_opacity)}"' if dimmed else ""
        parts: list[str] = []
        if st.style == "hub":
            outer_verts = pointy_hex_vertices(sl.cx, sl.cy, sl.outer_r)
            parts.append(
                f'<polygon class="hub-ring" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in outer_verts)}"/>'
            )
            for vx, vy in outer_verts:
                parts.append(f'<circle class="hub-pin" cx="{fmt(vx)}" cy="{fmt(vy)}" r="1.45"/>')

        if st.style == "deprecated":
            hex_cls = "node-hex-deprecated"
            icon_op = ' opacity="0.46"'
        elif st.style == "missing":
            hex_cls = "node-hex-missing"
            icon_op = ' opacity="0.42"'
        else:
            hex_cls = "node-hex"
            icon_op = ""

        inner_verts = pointy_hex_vertices(sl.cx, sl.cy, sl.inner_r)
        parts.append(
            f'<polygon class="{hex_cls}" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in inner_verts)}"/>'
        )
        parts.append(f'<g transform="translate({fmt(sl.cx)}, {fmt(sl.cy)})"{icon_op}>{icons[st.node_type]}</g>')

        if st.badge and sl.badge_rect is not None:
            rx, ry, bw, bh = sl.badge_rect
            bx = rx + 0.5 * bw
            by = ry + 0.5 * bh
            rad = 4.0 if sl.badge_pos in ("N", "S") else 7.0
            parts.append(
                f'<rect class="node-badge-bg" x="{fmt(rx)}" y="{fmt(ry)}" '
                f'width="{fmt(bw)}" height="{fmt(bh)}" rx="{fmt(rad)}"/>'
                f'<text class="node-badge-text" x="{fmt(bx)}" y="{fmt(by)}" '
                f'dominant-baseline="central">{html.escape(st.badge)}</text>'
            )

        if sl.indicator_center is not None and sl.indicator_icon is not None:
            mx, my = sl.indicator_center
            bg_hex = _resolve_indicator_color(sl.indicator_tone, tokens, theme)
            glyph = _render_indicator_glyph(sl.indicator_icon, mx, my, surf.node_fill)
            ind_pos = st.indicator.pos if hasattr(st.indicator, "pos") else "NE"
            tone_cls = f" indicator-tone-{sl.indicator_tone}" if sl.indicator_tone else ""
            parts.append(
                f'<g class="station-indicator{html.escape(tone_cls)}" data-icon="{html.escape(sl.indicator_icon)}" '
                f'data-tone="{html.escape(sl.indicator_tone or "")}" data-pos="{html.escape(ind_pos)}">'
                f'<circle class="indicator-bg" cx="{fmt(mx)}" cy="{fmt(my)}" r="6.5" fill="{bg_hex}"/>'
                f"{glyph}</g>"
            )
        elif st.style == "missing" and sl.missing_badge_center is not None:
            mx, my = sl.missing_badge_center
            parts.append(
                f'<circle class="missing-q-bg" cx="{fmt(mx)}" cy="{fmt(my)}" r="6.2"/>'
                f'<text class="missing-q-text" x="{fmt(mx)}" y="{fmt(my)}" '
                f'dominant-baseline="central">?</text>'
            )

        id_attr = f' id="{html.escape(st.html_id)}"' if st.html_id else ""
        cls_str = _join_classes(
            ["station-node", f"node-type-{st.node_type}", f"node-style-{st.style}", f"state-{st.state}"],
            st.css_classes,
        )
        elems.append(
            f'<g{id_attr} class="{html.escape(cls_str)}" data-station-id="{html.escape(st.id)}" '
            f'data-node-type="{html.escape(st.node_type)}" data-style="{html.escape(st.style)}" '
            f'data-state="{html.escape(st.state)}"{g_op}>'
            + "".join(parts)
            + "</g>"
        )
    return "".join(elems)


def render_labels_layer(
    layout: ComputedLayout,
    tokens: Tokens,
    theme: str,
    root_id: str,
    focus_sets: dict[str, Any] | None = None,
) -> str:
    """L4 — Two-pass haloed labels, rotated/split pill edge & bundle labels, station pills, and zone split pills."""
    surf = tokens.surfaces[theme]
    pill_seq = 0
    edge_labels: list[str] = []
    for tl in layout.threads:
        if tl.label is None:
            continue
        th = tl.thread
        st_cfg = tokens.styles[th.style]
        dimmed = th.state == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and th.index not in focus_sets["threads"]
        )
        eff_op = surf.dimmed_opacity if dimmed else st_cfg.label_opacity

        if tl.label.style == "pill" and tl.label.pill_rect is not None:
            cls_str = _join_classes(
                ["edge-label-pill", f"family-{th.family}", f"style-{th.style}", f"state-{th.state}"],
                th.css_classes,
            )
            attrs = (
                f' data-edge-index="{th.index}" '
                f'data-src="{html.escape(th.src)}" data-tgt="{html.escape(th.tgt)}" '
                f'data-family="{html.escape(th.family)}" data-state="{html.escape(th.state)}"'
            )
            edge_labels.append(
                _render_edge_pill(
                    tl.label,
                    root_id,
                    pill_seq,
                    layout.text_scale,
                    surf.pill_border_width,
                    st_cfg.dasharray,
                    eff_op,
                    cls_str,
                    extra_attrs=attrs,
                )
            )
            pill_seq += 1
        else:
            cls_str = _join_classes(
                ["edge-label-group", f"family-{th.family}", f"style-{th.style}", f"state-{th.state}"],
                th.css_classes,
            )
            edge_labels.append(
                f'<g class="{html.escape(cls_str)}" data-edge-index="{th.index}" '
                f'data-family="{html.escape(th.family)}">'
                + render_multilines(
                    tl.label.text,
                    tl.label.x,
                    tl.label.y,
                    "rel-label",
                    tl.label.anchor,
                    transform=tl.label.transform,
                    line_height=tl.label.line_height,
                    halo_class="rel-label-halo",
                    opacity=eff_op,
                )
                + "</g>"
            )

    bundle_labels_svg: list[str] = []
    for bl in layout.bundle_labels:
        st_cfg = tokens.styles[bl.style]
        dimmed = bl.state == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and bl.id not in focus_sets["bundles"]
        )
        eff_op = surf.dimmed_opacity if dimmed else st_cfg.label_opacity
        id_attr = f' id="{html.escape(bl.html_id)}"' if bl.html_id else ""
        if bl.label.style == "pill" and bl.label.pill_rect is not None:
            cls_str = _join_classes(
                ["bundle-label-pill", f"family-{bl.family}", f"style-{bl.style}", f"state-{bl.state}"],
                bl.css_classes,
            )
            attrs = (
                f'{id_attr} data-bundle-id="{html.escape(bl.id)}" '
                f'data-count="{bl.count}" data-family="{html.escape(bl.family)}" '
                f'data-state="{html.escape(bl.state)}"'
            )
            bundle_labels_svg.append(
                _render_edge_pill(
                    bl.label,
                    root_id,
                    pill_seq,
                    layout.text_scale,
                    surf.pill_border_width,
                    st_cfg.dasharray,
                    eff_op,
                    cls_str,
                    extra_attrs=attrs,
                )
            )
            pill_seq += 1
        else:
            cls_str = _join_classes(
                ["bundle-label-group", f"family-{bl.family}", f"style-{bl.style}", f"state-{bl.state}"],
                bl.css_classes,
            )
            bundle_labels_svg.append(
                f'<g{id_attr} class="{html.escape(cls_str)}" data-bundle-id="{html.escape(bl.id)}" '
                f'data-count="{bl.count}" data-family="{html.escape(bl.family)}">'
                + render_multilines(
                    bl.label.text,
                    bl.label.x,
                    bl.label.y,
                    "rel-label",
                    bl.label.anchor,
                    transform=bl.label.transform,
                    line_height=bl.label.line_height,
                    halo_class="rel-label-halo",
                    opacity=eff_op,
                )
                + "</g>"
            )

    node_labels: list[str] = []
    for s_idx, sl in enumerate(layout.stations.values()):
        if sl.label is None:
            continue
        st = sl.station
        dimmed = st.state == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and st.id not in focus_sets["stations"]
        )
        if dimmed:
            lbl_op = surf.dimmed_opacity
        elif st.style == "deprecated":
            lbl_op = 0.72
        elif st.style == "missing":
            lbl_op = 0.62
        else:
            lbl_op = 1.0

        if sl.label.style == "pill" and sl.label.pill_rect is not None:
            rx, ry, rw, rh = sl.label.pill_rect
            op_attr = f' opacity="{fmt(lbl_op)}"' if lbl_op < 0.999 else ""
            cls_str = _join_classes(["station-label-pill", f"state-{st.state}"], st.css_classes)
            if sl.label.badge_text and sl.label.split_badge_w > 0.0:
                bw = sl.label.split_badge_w
                clip_id = f"station-pill-clip-{root_id}-{s_idx}"
                badge_cx = rx + 0.5 * bw
                text_cx = rx + bw + 0.5 * (rw - bw)
                cy = ry + 0.5 * rh
                body_svg = (
                    render_multilines(
                        sl.label.text,
                        text_cx,
                        cy,
                        "uri-label",
                        "middle",
                        line_height=sl.label.line_height,
                    )
                    if sl.label.text
                    else ""
                )
                node_labels.append(
                    f'<g class="{html.escape(cls_str)}" data-station-id="{html.escape(st.id)}"{op_attr}>'
                    f'<clipPath id="{clip_id}"><rect x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/></clipPath>'
                    f'<rect class="station-pill-rect" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5" stroke="none"/>'
                    f'<g clip-path="url(#{clip_id})"><rect class="station-pill-badge-bg" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(bw)}" height="{fmt(rh)}"/></g>'
                    f'<rect class="station-pill-border" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/>'
                    f'<text class="station-pill-badge-text" x="{fmt(badge_cx)}" y="{fmt(cy)}" dominant-baseline="central">{html.escape(sl.label.badge_text)}</text>'
                    f"{body_svg}</g>"
                )
            else:
                node_labels.append(
                    f'<g class="{html.escape(cls_str)}" data-station-id="{html.escape(st.id)}"{op_attr}>'
                    f'<rect class="station-pill-rect" x="{fmt(rx)}" y="{fmt(ry)}" '
                    f'width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/>'
                    + render_multilines(
                        sl.label.text,
                        sl.label.x,
                        sl.label.y,
                        "uri-label",
                        sl.label.anchor,
                        line_height=sl.label.line_height,
                    )
                    + "</g>"
                )
        else:
            cls_str = _join_classes(["station-label-group", f"state-{st.state}"], st.css_classes)
            node_labels.append(
                f'<g class="{html.escape(cls_str)}" data-station-id="{html.escape(st.id)}">'
                + render_multilines(
                    sl.label.text,
                    sl.label.x,
                    sl.label.y,
                    "uri-label",
                    sl.label.anchor,
                    line_height=sl.label.line_height,
                    halo_class="uri-label-halo",
                    opacity=lbl_op,
                )
                + "</g>"
            )

    zone_pill_labels: list[str] = []
    for idx, zl in enumerate(layout.zones):
        if zl.label is None or zl.label.style != "pill" or zl.label.pill_rect is None:
            continue
        zid = str(zl.spec.get("id", f"z{idx}"))
        zfam = zl.spec.get("family")
        zstate = str(zl.spec.get("state", "normal"))
        dimmed = zstate == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and zid not in focus_sets["zones"]
        )
        op_attr = f' opacity="{fmt(surf.dimmed_opacity)}"' if dimmed else ""
        base_cls = ["zone-pill", f"state-{zstate}"]
        if zfam and str(zfam) in tokens.families:
            base_cls.append(f"family-{zfam}")
        cls_str = _join_classes(base_cls, zl.css_classes)

        rx, ry, rw, rh = zl.label.pill_rect
        bw = zl.label.split_badge_w
        cy = ry + 0.5 * rh
        rot_open = (
            f'<g transform="rotate({fmt(zl.label.angle_deg)}, {fmt(zl.label.x)}, {fmt(zl.label.y)})">'
            if abs(zl.label.angle_deg) > 0.5
            else ""
        )
        rot_close = "</g>" if rot_open else ""

        if zl.label.badge_text and bw > 0.0:
            clip_id = f"zone-pill-clip-{root_id}-{idx}"
            badge_cx = rx + 0.5 * bw
            text_cx = rx + bw + 0.5 * (rw - bw)
            zone_pill_labels.append(
                f'<g class="{html.escape(cls_str)}" data-zone-id="{html.escape(zid)}"{op_attr}>{rot_open}'
                f'<clipPath id="{clip_id}"><rect x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/></clipPath>'
                f'<rect class="zone-pill-bg" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/>'
                f'<g clip-path="url(#{clip_id})"><rect class="zone-pill-badge-bg" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(bw)}" height="{fmt(rh)}"/></g>'
                f'<rect class="zone-pill-border" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/>'
                f'<text class="zone-pill-badge-text" x="{fmt(badge_cx)}" y="{fmt(cy)}" dominant-baseline="central">{html.escape(zl.label.badge_text)}</text>'
                + (
                    f'<text class="zone-pill-label-text" x="{fmt(text_cx)}" y="{fmt(cy)}" dominant-baseline="central">{html.escape(zl.label.text)}</text>'
                    if zl.label.text
                    else ""
                )
                + f"{rot_close}</g>"
            )
        else:
            text_cx = rx + 0.5 * rw
            zone_pill_labels.append(
                f'<g class="{html.escape(cls_str)}" data-zone-id="{html.escape(zid)}"{op_attr}>{rot_open}'
                f'<rect class="zone-pill-bg" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/>'
                f'<rect class="zone-pill-border" x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/>'
                f'<text class="zone-pill-label-text" x="{fmt(text_cx)}" y="{fmt(cy)}" dominant-baseline="central">{html.escape(zl.label.text)}</text>'
                + f"{rot_close}</g>"
            )

    return "".join(edge_labels) + "".join(bundle_labels_svg) + "".join(node_labels) + "".join(zone_pill_labels)


def render_map_svg(
    spec: MapSpec,
    tokens: Tokens,
    theme: str = "light",
    layout: ComputedLayout | None = None,
    icons: dict[str, str] | None = None,
    focus: dict[str, Any] | None = None,
    svg_id: str | None = None,
) -> str:
    """Render a `MapSpec` to a deterministic 5-layer SVG document with isolated IDs & scoped CSS."""
    eff_tokens = effective_tokens(spec, tokens)
    eff_icons = ICONS if icons is None else icons
    computed = layout if layout is not None else compute_layout(spec, eff_tokens)
    focus_sets = _resolve_focus_sets(computed, focus)

    root_id = sanitize_svg_id(svg_id or f"rt-plot-{spec.id}-{theme}")
    svg_classes = _join_classes(["rt-plot"], spec.css_classes)

    css = render_theme_css(
        eff_tokens,
        theme,
        text_scale=computed.text_scale,
        scope_id=root_id,
        theme_css=spec.theme_css,
    )
    zones_svg = render_zones_layer(computed, eff_tokens, theme, focus_sets)
    mesh_d, mesh_pins = render_tullegrond_layer(computed)
    threads_svg = render_threads_layer(computed, eff_tokens, theme, focus_sets)
    stations_svg = render_stations_layer(computed, eff_tokens, theme, eff_icons, focus_sets)
    labels_svg = render_labels_layer(computed, eff_tokens, theme, root_id, focus_sets)

    w, h = computed.width, computed.height
    vignette_id = f"mesh-vignette-{root_id}"
    mask_id = f"mesh-fade-mask-{root_id}"
    return f'''<svg id="{html.escape(root_id)}" class="{html.escape(svg_classes)}" data-map-id="{html.escape(spec.id)}" data-theme="{html.escape(theme)}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">
  <style>
  {css}
  </style>
  <defs>
    <radialGradient id="{vignette_id}" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#282828"/>
    </radialGradient>
    <mask id="{mask_id}" maskUnits="userSpaceOnUse" x="0" y="0" width="{w}" height="{h}">
      <rect x="0" y="0" width="{w}" height="{h}" fill="url(#{vignette_id})"/>
    </mask>
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="{w}" height="{h}" rx="10"/>
  <g id="layer-zones-{root_id}" class="rt-layer rt-layer-zones" data-layer="zones">
    {zones_svg}
  </g>
  <g id="layer-tullegrond-{root_id}" class="rt-layer rt-layer-tullegrond" data-layer="tullegrond" mask="url(#{mask_id})">
    <path class="mesh-line" stroke-width="0.7" d="{mesh_d}"/>
    <g>{mesh_pins}</g>
  </g>
  <g id="layer-threads-{root_id}" class="rt-layer rt-layer-threads" data-layer="threads">
    {threads_svg}
  </g>
  <g id="layer-stations-{root_id}" class="rt-layer rt-layer-stations" data-layer="stations">
    {stations_svg}
  </g>
  <g id="layer-labels-{root_id}" class="rt-layer rt-layer-labels" data-layer="labels">
    {labels_svg}
  </g>
</svg>
'''


def _find_chromium_browser() -> str | None:
    for cand in (
        shutil.which("msedge"),
        shutil.which("chrome"),
        shutil.which("chromium"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ):
        if cand and Path(cand).exists():
            return str(cand)
    return None


def _svg_dimensions(svg_text: str) -> tuple[float, float]:
    m = re.search(r'viewBox="0\s+0\s+([0-9.]+)\s+([0-9.]+)"', svg_text)
    if m:
        return (float(m.group(1)), float(m.group(2)))
    return (1400.0, 900.0)


def has_rasterizer() -> bool:
    """Return True if `rsvg-convert` or a headless Chromium browser is available."""
    return bool(shutil.which("rsvg-convert") or _find_chromium_browser())


def rasterize_png(svg_path: Path, png_path: Path, width: int = 1400, height: int | None = None) -> None:
    """Rasterize an SVG file to PNG via `rsvg-convert` (or headless Chromium fallback on Windows)."""
    rsvg = shutil.which("rsvg-convert")
    if rsvg:
        cmd = [rsvg, "-w", str(width)]
        if height is not None:
            cmd.extend(["-h", str(height)])
        cmd.extend([str(svg_path), "-o", str(png_path)])
        subprocess.run(cmd, check=True)
        return

    browser = _find_chromium_browser()
    if not browser:
        raise FileNotFoundError("Neither 'rsvg-convert' nor Edge/Chrome was found to rasterize PNGs.")

    svg_text = svg_path.read_text(encoding="utf-8")
    vb_w, vb_h = _svg_dimensions(svg_text)
    target_h = height if height is not None else max(1, round(width * (vb_h / vb_w)))
    b64 = base64.b64encode(svg_text.encode("utf-8")).decode("ascii")
    html_doc = (
        "<!doctype html><html><head><meta charset='utf-8'>"
        "<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden;}"
        f"img{{display:block;width:{width}px;height:{target_h}px;}}</style>"
        f"</head><body><img src='data:image/svg+xml;base64,{b64}'/></body></html>"
    )
    png_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
        tmp = Path(tmpdir)
        html_file = tmp / "render.html"
        ud_dir = tmp / "ud"
        html_file.write_text(html_doc, encoding="utf-8")
        cmd = [
            browser,
            "--headless",
            "--disable-gpu",
            "--no-sandbox",
            "--no-first-run",
            "--disable-extensions",
            "--disable-background-networking",
            f"--user-data-dir={ud_dir}",
            "--default-background-color=00000000",
            "--hide-scrollbars",
            f"--window-size={width},{target_h}",
            f"--screenshot={png_path.resolve()}",
            html_file.resolve().as_uri(),
        ]
        last_exc: Exception | None = None
        for _attempt in range(2):
            try:
                subprocess.run(
                    cmd,
                    check=True,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=30,
                )
                if png_path.exists():
                    return
            except subprocess.TimeoutExpired as exc:
                last_exc = exc
        if last_exc is not None:
            raise last_exc
        raise FileNotFoundError(f"Chromium completed without creating {png_path}")
