"""Deterministic 5-layer SVG serializer and PNG rasterizer for `rt-plot`."""

from __future__ import annotations

import html
import math
import subprocess
from pathlib import Path

from rt_plot.icons import ICONS
from rt_plot.lattice import fmt, hex_to_px, pointy_hex_vertices
from rt_plot.layout import ComputedLayout, compute_layout
from rt_plot.model import MapSpec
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

    lines = [
        f".canvas-bg {{ fill: {surf.bg}; }}",
        f".mesh-line {{ fill: none; stroke: {surf.mesh_stroke}; stroke-opacity: {surf.mesh_opacity}; stroke-linecap: round; stroke-linejoin: round; }}",
        f".mesh-pin {{ fill: {surf.mesh_stroke}; fill-opacity: {surf.mesh_pin_opacity}; }}",
        f".zone-box {{ fill: {surf.zone_fill}; stroke: {surf.zone_fill}; stroke-opacity: {surf.zone_border_opacity}; stroke-dasharray: 5 4; stroke-width: 1.15; stroke-linejoin: round; }}",
        f".zone-tag-halo {{ font-family: {sans_font}; font-size: {zone_fs}px; font-weight: 700; letter-spacing: 0.08em; fill: none; stroke: {surf.halo}; stroke-width: {zone_halo}px; stroke-opacity: 0.72; stroke-linejoin: round; stroke-linecap: round; }}",
        f".zone-tag {{ font-family: {sans_font}; font-size: {zone_fs}px; font-weight: 700; letter-spacing: 0.08em; fill: {surf.muted}; }}",
        f".node-hex {{ fill: {surf.node_fill}; stroke: {surf.node_rim}; stroke-width: 2.1; stroke-linejoin: round; }}",
        f".node-hex-deprecated {{ fill: {surf.node_fill}; stroke: {deprecated_col}; stroke-width: 2.1; stroke-dasharray: 4 3; stroke-linejoin: round; }}",
        f".hub-ring {{ fill: none; stroke: {surf.node_rim}; stroke-width: 1.1; stroke-opacity: 0.65; stroke-linejoin: round; }}",
        f".hub-pin {{ fill: {surf.node_rim}; fill-opacity: 0.75; }}",
        f".icon-stroke {{ fill: none; stroke: {surf.node_rim}; stroke-linecap: round; stroke-linejoin: round; }}",
        f".icon-fill {{ fill: {surf.node_rim}; }}",
        f".uri-label-halo {{ font-family: {mono_font}; font-size: {uri_fs}px; font-weight: 600; fill: none; stroke: {surf.halo}; stroke-width: {uri_halo}px; stroke-linejoin: round; stroke-linecap: round; }}",
        f".uri-label {{ font-family: {mono_font}; font-size: {uri_fs}px; font-weight: 600; fill: {surf.ink}; }}",
        f".rel-label-halo {{ font-family: {mono_font}; font-size: {rel_fs}px; font-weight: 700; fill: none; stroke: {surf.halo}; stroke-width: {rel_halo}px; stroke-linejoin: round; stroke-linecap: round; }}",
        f".rel-label {{ font-family: {mono_font}; font-size: {rel_fs}px; font-weight: 700; }}",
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


def render_zones_layer(layout: ComputedLayout, tokens: Tokens, theme: str) -> str:
    """L0 — Monochrome Honeycomb Zones (optional)."""
    zone_opacities = tokens.surfaces[theme].zone_opacities
    elems: list[str] = []
    for zl in layout.zones:
        shade = int(zl.spec.get("shade", 0)) % len(zone_opacities)
        zop = zone_opacities[shade]
        if zl.shape == "poly":
            pts_str = " ".join(f"{fmt(px)},{fmt(py)}" for px, py in zl.points)
            elems.append(f'<polygon class="zone-box" points="{pts_str}" style="fill-opacity: {zop}"/>')
        elif zl.bounds is not None:
            zx, zy, zw, zh = zl.bounds
            elems.append(
                f'<rect class="zone-box" x="{fmt(zx)}" y="{fmt(zy)}" width="{fmt(zw)}" '
                f'height="{fmt(zh)}" rx="14" style="fill-opacity: {zop}"/>'
            )
        if zl.label is not None:
            elems.append(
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
    return "".join(elems)


def render_tullegrond_layer(layout: ComputedLayout) -> tuple[str, str]:
    """L1 — Ghosted 60-degree tullegrond backdrop mesh and fade mask."""
    return build_backdrop_mesh(
        layout.width, layout.height, layout.origin_x, layout.origin_y, layout.grid_r
    )


def render_threads_layer(layout: ComputedLayout, tokens: Tokens, theme: str) -> str:
    """L2 — Filleted transit threads, directional chevrons, and docking beads."""
    halo_hex = tokens.surfaces[theme].halo
    paths: list[str] = []
    chevrons: list[str] = []
    beads: list[str] = []

    for tl in layout.threads:
        th = tl.thread
        fam_hex = tokens.families[th.family].color_for(theme)
        st_cfg = tokens.styles[th.style]
        sw = st_cfg.stroke_width
        dash = f' stroke-dasharray="{st_cfg.dasharray}"' if st_cfg.dasharray else ""
        op_attr = f' stroke-opacity="{fmt(st_cfg.opacity)}"' if st_cfg.opacity < 0.999 else ""
        fill_op_attr = f' fill-opacity="{fmt(st_cfg.opacity)}"' if st_cfg.opacity < 0.999 else ""

        paths.append(
            f'<path d="{tl.path_d}" fill="none" stroke="{fam_hex}" '
            f'stroke-width="{fmt(sw)}" stroke-linecap="round" stroke-linejoin="round"{dash}{op_attr}/>'
        )
        beads.append(
            f'<circle cx="{fmt(tl.dock_pt[0])}" cy="{fmt(tl.dock_pt[1])}" '
            f'r="{fmt(max(2.1, sw * 0.92))}" fill="{fam_hex}"{fill_op_attr} stroke="{halo_hex}" stroke-width="1.0"/>'
        )
        for ch in tl.chevrons:
            chevrons.append(
                render_chevron(ch.cx, ch.cy, ch.angle_deg, fam_hex, halo_hex, ch.scale, opacity=st_cfg.opacity)
            )

    return "".join(paths) + "".join(chevrons) + "".join(beads)


def render_stations_layer(layout: ComputedLayout) -> str:
    """L3 — Hexagonal station nodes, double-rim hubs, badges, and glyphs."""
    elems: list[str] = []
    for sl in layout.stations.values():
        st = sl.station
        if st.style == "hub":
            outer_verts = pointy_hex_vertices(sl.cx, sl.cy, sl.outer_r)
            elems.append(
                f'<polygon class="hub-ring" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in outer_verts)}"/>'
            )
            for vx, vy in outer_verts:
                elems.append(f'<circle class="hub-pin" cx="{fmt(vx)}" cy="{fmt(vy)}" r="1.45"/>')

        hex_cls = "node-hex-deprecated" if st.style == "deprecated" else "node-hex"
        inner_verts = pointy_hex_vertices(sl.cx, sl.cy, sl.inner_r)
        elems.append(
            f'<polygon class="{hex_cls}" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in inner_verts)}"/>'
        )
        icon_op = ' opacity="0.46"' if st.style == "deprecated" else ""
        elems.append(f'<g transform="translate({fmt(sl.cx)}, {fmt(sl.cy)})"{icon_op}>{ICONS[st.node_type]}</g>')

        if st.badge and sl.badge_rect is not None:
            rx, ry, bw, bh = sl.badge_rect
            bx = rx + 0.5 * bw
            by = ry + 0.5 * bh
            elems.append(
                f'<rect class="node-badge-bg" x="{fmt(rx)}" y="{fmt(ry)}" '
                f'width="{fmt(bw)}" height="{fmt(bh)}" rx="7"/>'
                f'<text class="node-badge-text" x="{fmt(bx)}" y="{fmt(by)}" '
                f'dominant-baseline="central">{html.escape(st.badge)}</text>'
            )
    return "".join(elems)


def render_labels_layer(layout: ComputedLayout, tokens: Tokens, theme: str) -> str:
    """L4 — Two-pass SVG haloed thread and station labels."""
    edge_labels: list[str] = []
    for tl in layout.threads:
        if tl.label is None:
            continue
        fam_hex = tokens.families[tl.thread.family].color_for(theme)
        st_cfg = tokens.styles[tl.thread.style]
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
                opacity=st_cfg.label_opacity,
            )
        )

    node_labels: list[str] = []
    for sl in layout.stations.values():
        if sl.label is None:
            continue
        lbl_op = 0.72 if sl.station.style == "deprecated" else 1.0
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

    return "".join(edge_labels) + "".join(node_labels)


def render_map_svg(
    spec: MapSpec,
    tokens: Tokens,
    theme: str = "light",
    layout: ComputedLayout | None = None,
) -> str:
    """Render a `MapSpec` to a deterministic 5-layer SVG document."""
    computed = layout if layout is not None else compute_layout(spec, tokens)
    css = render_theme_css(tokens, theme, text_scale=computed.text_scale)
    zones_svg = render_zones_layer(computed, tokens, theme)
    mesh_d, mesh_pins = render_tullegrond_layer(computed)
    threads_svg = render_threads_layer(computed, tokens, theme)
    stations_svg = render_stations_layer(computed)
    labels_svg = render_labels_layer(computed, tokens, theme)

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
