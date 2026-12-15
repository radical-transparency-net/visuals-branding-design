"""Deterministic 5-layer SVG serializer and PNG rasterizer for `rt-plot`."""

from __future__ import annotations

import html
import math
import subprocess
from pathlib import Path
from typing import Any

from rt_plot.icons import ICONS
from rt_plot.lattice import fmt, hex_to_px, pointy_hex_vertices
from rt_plot.layout import ComputedLayout, LabelLayout, compute_layout
from rt_plot.model import MapSpec, effective_tokens
from rt_plot.tokens import Tokens


def render_theme_css(tokens: Tokens, theme: str, text_scale: float = 1.0) -> str:
    """Emit static literal-color CSS classes for light or dark polarity SVG exports."""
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

    lines = [
        f".canvas-bg {{ fill: {surf.bg}; }}",
        f".mesh-line {{ fill: none; stroke: {surf.mesh_stroke}; stroke-opacity: {surf.mesh_opacity}; stroke-linecap: round; stroke-linejoin: round; }}",
        f".mesh-pin {{ fill: {surf.mesh_stroke}; fill-opacity: {surf.mesh_pin_opacity}; }}",
        f".zone-box {{ fill: {surf.zone_fill}; stroke: {surf.zone_fill}; stroke-opacity: {surf.zone_border_opacity}; stroke-dasharray: 5 4; stroke-width: 1.15; stroke-linejoin: round; }}",
        f".zone-tag-halo {{ font-family: {sans_font}; font-size: {zone_fs}px; font-weight: 700; letter-spacing: 0.08em; fill: none; stroke: {surf.halo}; stroke-width: {zone_halo}px; stroke-opacity: 0.72; stroke-linejoin: round; stroke-linecap: round; }}",
        f".zone-tag {{ font-family: {sans_font}; font-size: {zone_fs}px; font-weight: 700; letter-spacing: 0.08em; fill: {surf.muted}; }}",
        f".node-hex {{ fill: {surf.node_fill}; stroke: {surf.node_rim}; stroke-width: 2.1; stroke-linejoin: round; }}",
        f".node-hex-deprecated {{ fill: {surf.node_fill}; stroke: {deprecated_col}; stroke-width: 2.1; stroke-dasharray: 4 3; stroke-linejoin: round; }}",
        f".node-hex-missing {{ fill: {surf.node_fill}; stroke: {surf.missing_rim}; stroke-width: 1.85; stroke-dasharray: 4 3; stroke-linejoin: round; }}",
        f".missing-q-bg {{ fill: {surf.missing_rim}; }}",
        f".missing-q-text {{ font-family: {sans_font}; font-size: 8.5px; font-weight: 700; fill: {surf.node_fill}; text-anchor: middle; }}",
        f".hub-ring {{ fill: none; stroke: {surf.node_rim}; stroke-width: 1.1; stroke-opacity: 0.65; stroke-linejoin: round; }}",
        f".hub-pin {{ fill: {surf.node_rim}; fill-opacity: 0.75; }}",
        f".icon-stroke {{ fill: none; stroke: {surf.node_rim}; stroke-linecap: round; stroke-linejoin: round; }}",
        f".icon-fill {{ fill: {surf.node_rim}; }}",
        f".uri-label-halo {{ font-family: {mono_font}; font-size: {uri_fs}px; font-weight: 600; fill: none; stroke: {surf.halo}; stroke-width: {uri_halo}px; stroke-linejoin: round; stroke-linecap: round; }}",
        f".uri-label {{ font-family: {mono_font}; font-size: {uri_fs}px; font-weight: 600; fill: {surf.ink}; }}",
        f".rel-label-halo {{ font-family: {mono_font}; font-size: {rel_fs}px; font-weight: 700; fill: none; stroke: {surf.halo}; stroke-width: {rel_halo}px; stroke-linejoin: round; stroke-linecap: round; }}",
        f".rel-label {{ font-family: {mono_font}; font-size: {rel_fs}px; font-weight: 700; }}",
        f".pill-label-text {{ font-family: {mono_font}; font-size: {pill_fs}px; font-weight: 700; }}",
        f".station-pill-rect {{ fill: {surf.pill_bg}; stroke: {surf.ink}; stroke-width: 1.25; stroke-linejoin: round; }}",
        f".zone-split-badge-text {{ font-family: {sans_font}; font-size: {split_fs}px; font-weight: 700; letter-spacing: 0.04em; fill: {surf.node_fill}; text-anchor: middle; }}",
        f".zone-split-label-text {{ font-family: {sans_font}; font-size: {split_fs}px; font-weight: 600; text-anchor: middle; }}",
        f".node-badge-bg {{ fill: {surf.ink}; }}",
        f".node-badge-text {{ font-family: {mono_font}; font-size: 9px; font-weight: 700; fill: {surf.node_fill}; text-anchor: middle; }}",
        f".legend-title {{ font-family: {sans_font}; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; fill: {surf.ink}; }}",
        f".legend-text {{ font-family: {sans_font}; font-size: 11px; font-weight: 600; fill: {surf.ink}; }}",
        f".legend-sub {{ font-family: {mono_font}; font-size: 9.5px; fill: {surf.muted}; }}",
    ]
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
    color_hex: str,
    halo_hex: str,
    scale: float,
    opacity: float = 1.0,
) -> str:
    """Render a haloed directional chevron glyph centered at `(cx, cy)`."""
    d = "M -4.2 -3.3 L 3.4 0 L -4.2 3.3 L -1.8 0 Z"
    op_attr = f' opacity="{fmt(opacity)}"' if opacity < 0.999 else ""
    return (
        f'<g transform="translate({fmt(cx)}, {fmt(cy)}) rotate({fmt(angle_deg)}) scale({fmt(scale)})">'
        f'<path d="{d}" fill="{halo_hex}" stroke="{halo_hex}" stroke-width="2.2" stroke-linejoin="round"/>'
        f'<path d="{d}" fill="{color_hex}"{op_attr}/>'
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

    focused_zones: set[str] = set(f_zones)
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


def _render_edge_pill(
    lbl: LabelLayout,
    fam_hex: str,
    surf_pill_bg: str,
    border_w: float,
    dasharray: str | None,
    opacity: float,
    extra_attrs: str = "",
) -> str:
    assert lbl.pill_rect is not None
    rx, ry, rw, rh = lbl.pill_rect
    dash_attr = f' stroke-dasharray="{dasharray}"' if dasharray else ""
    op_attr = f' opacity="{fmt(opacity)}"' if opacity < 0.999 else ""
    text_svg = render_multilines(
        lbl.text,
        lbl.x,
        lbl.y,
        "pill-label-text",
        lbl.anchor,
        fill_style=fam_hex,
        transform=lbl.transform,
        line_height=lbl.line_height,
    )
    return (
        f'<g{extra_attrs}{op_attr}>'
        f'<rect x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" '
        f'rx="{fmt(0.5 * rh)}" fill="{surf_pill_bg}" stroke="{fam_hex}" '
        f'stroke-width="{fmt(border_w)}" stroke-linejoin="round"{dash_attr}/>'
        f"{text_svg}</g>"
    )


def render_zones_layer(
    layout: ComputedLayout,
    tokens: Tokens,
    theme: str,
    focus_sets: dict[str, Any] | None = None,
) -> str:
    """L0 — Monochrome or tinted Honeycomb Zones (optional)."""
    surf = tokens.surfaces[theme]
    zone_opacities = surf.zone_opacities
    zone_tint_ops = surf.zone_tint_opacities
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
        g_head = (
            f'<g class="zone-group" data-zone-id="{html.escape(zid)}"'
            f'{fam_attr} data-state="{html.escape(zstate)}"{op_attr}>'
        )

        shade = int(zl.spec.get("shade", 0))
        if zfam and str(zfam) in tokens.families:
            fam_hex = tokens.families[str(zfam)].color_for(theme)
            zop = zone_tint_ops[shade % len(zone_tint_ops)]
            style_attr = f'fill: {fam_hex}; fill-opacity: {zop}; stroke: {fam_hex}; stroke-opacity: 0.72; stroke-width: 1.35; stroke-linejoin: round;'
            cls = "zone-box-tinted"
        else:
            zop = zone_opacities[shade % len(zone_opacities)]
            style_attr = f"fill-opacity: {zop}"
            cls = "zone-box"

        inner: list[str] = []
        if zl.shape == "poly":
            pts_str = " ".join(f"{fmt(px)},{fmt(py)}" for px, py in zl.points)
            inner.append(f'<polygon class="{cls}" points="{pts_str}" style="{style_attr}"/>')
        elif zl.bounds is not None:
            zx, zy, zw, zh = zl.bounds
            inner.append(
                f'<rect class="{cls}" x="{fmt(zx)}" y="{fmt(zy)}" width="{fmt(zw)}" '
                f'height="{fmt(zh)}" rx="14" style="{style_attr}"/>'
            )
        if zl.label is not None and zl.label.style != "split_pill":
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
        fam_hex = tokens.families[th.family].color_for(theme)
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
        g_head = (
            f'<g class="thread-edge" data-edge-index="{th.index}" '
            f'data-src="{html.escape(th.src)}" data-tgt="{html.escape(th.tgt)}" '
            f'data-family="{html.escape(th.family)}" data-style="{html.escape(th.style)}" '
            f'data-state="{html.escape(th.state)}"{b_attr}{g_op}>'
        )

        parts = [
            f'<path d="{tl.path_d}" fill="none" stroke="{fam_hex}" '
            f'stroke-width="{fmt(sw)}" stroke-linecap="round" stroke-linejoin="round"{dash}{op_attr}/>'
        ]
        for ch in tl.chevrons:
            parts.append(
                render_chevron(ch.cx, ch.cy, ch.angle_deg, fam_hex, halo_hex, ch.scale, opacity=st_cfg.opacity)
            )
        parts.append(
            f'<circle cx="{fmt(tl.dock_pt[0])}" cy="{fmt(tl.dock_pt[1])}" '
            f'r="{fmt(max(2.1, sw * 0.92))}" fill="{fam_hex}"{fill_op_attr} stroke="{halo_hex}" stroke-width="1.0"/>'
        )
        groups.append(g_head + "".join(parts) + "</g>")

    return "".join(groups)


def _resolve_info_pill_color(tone: str | None, tokens: Tokens, theme: str) -> str:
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


def _render_info_pill_glyph(icon: str, mx: float, my: float, fg_hex: str) -> str:
    key = icon.strip().lower()
    if key in ("check", "✓"):
        return (
            f'<g transform="translate({fmt(mx)}, {fmt(my)})">'
            f'<path d="M -2.7 0.2 L -0.7 2.3 L 2.9 -2.1" fill="none" stroke="{fg_hex}" '
            f'stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></g>'
        )
    if key in ("x", "×", "error"):
        return (
            f'<g transform="translate({fmt(mx)}, {fmt(my)})">'
            f'<path d="M -2.2 -2.2 L 2.2 2.2 M 2.2 -2.2 L -2.2 2.2" fill="none" stroke="{fg_hex}" '
            f'stroke-width="1.65" stroke-linecap="round"/></g>'
        )
    if key == "lock":
        return (
            f'<g transform="translate({fmt(mx)}, {fmt(my)})">'
            f'<path d="M -1.8 -0.4 V -1.7 A 1.8 1.8 0 0 1 1.8 -1.7 V -0.4" fill="none" stroke="{fg_hex}" '
            f'stroke-width="1.25" stroke-linecap="round"/>'
            f'<rect x="-2.6" y="-0.4" width="5.2" height="3.8" rx="0.9" fill="{fg_hex}"/></g>'
        )
    if key == "clock":
        return (
            f'<g transform="translate({fmt(mx)}, {fmt(my)})">'
            f'<circle cx="0" cy="0" r="3.2" fill="none" stroke="{fg_hex}" stroke-width="1.2"/>'
            f'<path d="M 0 -1.8 V 0.2 L 1.4 1.1" fill="none" stroke="{fg_hex}" '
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
        f'<text class="missing-q-text" x="{fmt(mx)}" y="{fmt(my)}" '
        f'dominant-baseline="central"{fs_attr}>{html.escape(disp)}</text>'
    )


def render_stations_layer(
    layout: ComputedLayout,
    tokens: Tokens,
    theme: str,
    icons: dict[str, str],
    focus_sets: dict[str, Any] | None = None,
) -> str:
    """L3 — Hexagonal station nodes, double-rim hubs, missing/deprecated rims, badges, and glyphs."""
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
            rad = 4.0 if sl.badge_pos == "top" else 7.0
            parts.append(
                f'<rect class="node-badge-bg" x="{fmt(rx)}" y="{fmt(ry)}" '
                f'width="{fmt(bw)}" height="{fmt(bh)}" rx="{fmt(rad)}"/>'
                f'<text class="node-badge-text" x="{fmt(bx)}" y="{fmt(by)}" '
                f'dominant-baseline="central">{html.escape(st.badge)}</text>'
            )

        if sl.info_pill_center is not None and sl.info_pill_icon is not None:
            mx, my = sl.info_pill_center
            bg_hex = _resolve_info_pill_color(sl.info_pill_tone, tokens, theme)
            glyph = _render_info_pill_glyph(sl.info_pill_icon, mx, my, surf.node_fill)
            parts.append(
                f'<g class="station-info-pill" data-icon="{html.escape(sl.info_pill_icon)}" '
                f'data-tone="{html.escape(sl.info_pill_tone or "")}">'
                f'<circle cx="{fmt(mx)}" cy="{fmt(my)}" r="6.5" fill="{bg_hex}"/>'
                f"{glyph}</g>"
            )
        elif st.style == "missing" and sl.missing_badge_center is not None:
            mx, my = sl.missing_badge_center
            parts.append(
                f'<circle class="missing-q-bg" cx="{fmt(mx)}" cy="{fmt(my)}" r="6.2"/>'
                f'<text class="missing-q-text" x="{fmt(mx)}" y="{fmt(my)}" '
                f'dominant-baseline="central">?</text>'
            )

        elems.append(
            f'<g class="station-node" data-station-id="{html.escape(st.id)}" '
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
    focus_sets: dict[str, Any] | None = None,
) -> str:
    """L4 — Two-pass haloed labels, pill edge/bundle labels, station pills, and split zone badges."""
    surf = tokens.surfaces[theme]
    edge_labels: list[str] = []
    for tl in layout.threads:
        if tl.label is None:
            continue
        th = tl.thread
        fam_hex = tokens.families[th.family].color_for(theme)
        st_cfg = tokens.styles[th.style]
        dimmed = th.state == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and th.index not in focus_sets["threads"]
        )
        eff_op = surf.dimmed_opacity if dimmed else st_cfg.label_opacity

        if tl.label.style == "pill" and tl.label.pill_rect is not None:
            attrs = (
                f' class="edge-label-pill" data-edge-index="{th.index}" '
                f'data-src="{html.escape(th.src)}" data-tgt="{html.escape(th.tgt)}" '
                f'data-family="{html.escape(th.family)}" data-state="{html.escape(th.state)}"'
            )
            edge_labels.append(
                _render_edge_pill(
                    tl.label,
                    fam_hex,
                    surf.pill_bg,
                    surf.pill_border_width,
                    st_cfg.dasharray,
                    eff_op,
                    extra_attrs=attrs,
                )
            )
        else:
            edge_labels.append(
                render_multilines(
                    tl.label.text,
                    tl.label.x,
                    tl.label.y,
                    "rel-label",
                    tl.label.anchor,
                    fill_style=fam_hex,
                    transform=tl.label.transform,
                    line_height=tl.label.line_height,
                    halo_class="rel-label-halo",
                    opacity=eff_op,
                )
            )

    bundle_labels_svg: list[str] = []
    for bl in layout.bundle_labels:
        fam_hex = tokens.families[bl.family].color_for(theme)
        st_cfg = tokens.styles[bl.style]
        dimmed = bl.state == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and bl.id not in focus_sets["bundles"]
        )
        eff_op = surf.dimmed_opacity if dimmed else st_cfg.label_opacity
        if bl.label.style == "pill" and bl.label.pill_rect is not None:
            attrs = (
                f' class="bundle-label-pill" data-bundle-id="{html.escape(bl.id)}" '
                f'data-count="{bl.count}" data-family="{html.escape(bl.family)}" '
                f'data-state="{html.escape(bl.state)}"'
            )
            bundle_labels_svg.append(
                _render_edge_pill(
                    bl.label,
                    fam_hex,
                    surf.pill_bg,
                    surf.pill_border_width,
                    st_cfg.dasharray,
                    eff_op,
                    extra_attrs=attrs,
                )
            )
        else:
            bundle_labels_svg.append(
                render_multilines(
                    bl.label.text,
                    bl.label.x,
                    bl.label.y,
                    "rel-label",
                    bl.label.anchor,
                    fill_style=fam_hex,
                    transform=bl.label.transform,
                    line_height=bl.label.line_height,
                    halo_class="rel-label-halo",
                    opacity=eff_op,
                )
            )

    node_labels: list[str] = []
    for sl in layout.stations.values():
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
            node_labels.append(
                f'<g class="station-label-pill" data-station-id="{html.escape(st.id)}"{op_attr}>'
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
            node_labels.append(
                render_multilines(
                    sl.label.text,
                    sl.label.x,
                    sl.label.y,
                    "uri-label",
                    sl.label.anchor,
                    line_height=sl.label.line_height,
                    halo_class="uri-label-halo",
                    opacity=lbl_op,
                )
            )

    zone_split_labels: list[str] = []
    for idx, zl in enumerate(layout.zones):
        if zl.label is None or zl.label.style != "split_pill" or zl.label.pill_rect is None:
            continue
        zid = str(zl.spec.get("id", f"z{idx}"))
        zfam = zl.spec.get("family")
        zstate = str(zl.spec.get("state", "normal"))
        dimmed = zstate == "dimmed" or (
            bool(focus_sets and focus_sets.get("active")) and zid not in focus_sets["zones"]
        )
        op_attr = f' opacity="{fmt(surf.dimmed_opacity)}"' if dimmed else ""
        accent = (
            tokens.families[str(zfam)].color_for(theme)
            if (zfam and str(zfam) in tokens.families)
            else surf.ink
        )
        rx, ry, rw, rh = zl.label.pill_rect
        bw = zl.label.split_badge_w
        clip_id = f"zone-split-clip-{idx}"
        badge_cx = rx + 0.5 * bw
        text_cx = rx + bw + 0.5 * (rw - bw)
        cy = ry + 0.5 * rh
        zone_split_labels.append(
            f'<g class="zone-split-pill" data-zone-id="{html.escape(zid)}"{op_attr}>'
            f'<clipPath id="{clip_id}"><rect x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5"/></clipPath>'
            f'<rect x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5" fill="{surf.pill_bg}"/>'
            f'<g clip-path="url(#{clip_id})"><rect x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(bw)}" height="{fmt(rh)}" fill="{accent}"/></g>'
            f'<rect x="{fmt(rx)}" y="{fmt(ry)}" width="{fmt(rw)}" height="{fmt(rh)}" rx="5" fill="none" stroke="{accent}" stroke-width="1.25"/>'
            f'<text class="zone-split-badge-text" x="{fmt(badge_cx)}" y="{fmt(cy)}" dominant-baseline="central">{html.escape(zl.label.badge_text or "")}</text>'
            + (
                f'<text class="zone-split-label-text" x="{fmt(text_cx)}" y="{fmt(cy)}" fill="{accent}" dominant-baseline="central">{html.escape(zl.label.text)}</text>'
                if zl.label.text
                else ""
            )
            + "</g>"
        )

    return "".join(edge_labels) + "".join(bundle_labels_svg) + "".join(node_labels) + "".join(zone_split_labels)


def render_map_svg(
    spec: MapSpec,
    tokens: Tokens,
    theme: str = "light",
    layout: ComputedLayout | None = None,
    icons: dict[str, str] | None = None,
    focus: dict[str, Any] | None = None,
) -> str:
    """Render a `MapSpec` to a deterministic 5-layer SVG document."""
    eff_tokens = effective_tokens(spec, tokens)
    eff_icons = ICONS if icons is None else icons
    computed = layout if layout is not None else compute_layout(spec, eff_tokens)
    focus_sets = _resolve_focus_sets(computed, focus)

    css = render_theme_css(eff_tokens, theme, text_scale=computed.text_scale)
    zones_svg = render_zones_layer(computed, eff_tokens, theme, focus_sets)
    mesh_d, mesh_pins = render_tullegrond_layer(computed)
    threads_svg = render_threads_layer(computed, eff_tokens, theme, focus_sets)
    stations_svg = render_stations_layer(computed, eff_tokens, theme, eff_icons, focus_sets)
    labels_svg = render_labels_layer(computed, eff_tokens, theme, focus_sets)

    w, h = computed.width, computed.height
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">
  <style>
  {css}
  </style>
  <defs>
    <radialGradient id="mesh-vignette" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#282828"/>
    </radialGradient>
    <mask id="mesh-fade-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="{w}" height="{h}">
      <rect x="0" y="0" width="{w}" height="{h}" fill="url(#mesh-vignette)"/>
    </mask>
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="{w}" height="{h}" rx="10"/>
  <g id="layer-zones">
    {zones_svg}
  </g>
  <g id="layer-tullegrond" mask="url(#mesh-fade-mask)">
    <path class="mesh-line" stroke-width="0.7" d="{mesh_d}"/>
    <g>{mesh_pins}</g>
  </g>
  <g id="layer-threads">
    {threads_svg}
  </g>
  <g id="layer-stations">
    {stations_svg}
  </g>
  <g id="layer-labels">
    {labels_svg}
  </g>
</svg>
'''


def rasterize_png(svg_path: Path, png_path: Path, width: int = 1400, height: int | None = None) -> None:
    """Rasterize an SVG file to PNG via `rsvg-convert`."""
    cmd = ["rsvg-convert", "-w", str(width)]
    if height is not None:
        cmd.extend(["-h", str(height)])
    cmd.extend([str(svg_path), "-o", str(png_path)])
    subprocess.run(cmd, check=True)
