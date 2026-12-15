"""Master Cartography Legend sheet renderer (9 semantic families + 13 station types + modifiers)."""

from __future__ import annotations

import html

from rt_plot.icons import ICONS
from rt_plot.lattice import fmt, pointy_hex_vertices
from rt_plot.render_svg import build_backdrop_mesh, render_chevron, render_theme_css
from rt_plot.tokens import Tokens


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


def render_legend_svg(tokens: Tokens, theme: str = "light") -> str:
    """Render the Master Cartography Legend SVG in `light` or `dark` polarity."""
    grid_r = tokens.grid.r
    hub_r = tokens.grid.hub_r
    hub_outer_r = tokens.grid.hub_outer_r
    width, height = 1010, 612

    mesh_d, mesh_pins = build_backdrop_mesh(width, height, 30.0, 30.0, grid_r)

    surf = tokens.surfaces[theme]
    halo_hex = surf.halo
    ink_hex = surf.ink

    fam_elems: list[str] = []
    y_cursor = 70.0
    for fam_key, fam in tokens.families.items():
        fam_hex = fam.color_for(theme)
        st_name = fam_key if fam_key in ("transport", "deprecated") else "declared"
        st = tokens.styles[st_name]
        dash = f' stroke-dasharray="{st.dasharray}"' if st.dasharray else ""
        op_attr = f' stroke-opacity="{fmt(st.opacity)}"' if st.opacity < 0.999 else ""
        fill_op_attr = f' fill-opacity="{fmt(st.opacity)}"' if st.opacity < 0.999 else ""
        x0, x1 = 36.0, 146.0
        fam_elems.append(
            f'<line x1="{fmt(x0)}" y1="{fmt(y_cursor)}" x2="{fmt(x1)}" y2="{fmt(y_cursor)}" '
            f'stroke="{fam_hex}" stroke-width="{fmt(st.stroke_width)}" stroke-linecap="round"{dash}{op_attr}/>'
        )
        fam_elems.append(
            render_chevron(0.5 * (x0 + x1) - 18.0, y_cursor, 0.0, fam_hex, halo_hex, st.chevron_scale, opacity=st.opacity)
        )
        fam_elems.append(
            render_chevron(0.5 * (x0 + x1) + 18.0, y_cursor, 0.0, fam_hex, halo_hex, st.chevron_scale, opacity=st.opacity)
        )
        fam_elems.append(f'<circle cx="{fmt(x1)}" cy="{fmt(y_cursor)}" r="2.5" fill="{fam_hex}"{fill_op_attr}/>')

        rel_lines = _wrap_tokens(", ".join(fam.relations), max_chars=41)
        title_y = y_cursor - (8.0 if len(rel_lines) > 1 else 6.0)
        fam_elems.append(
            f'<text class="legend-text" x="162" y="{fmt(title_y)}" dominant-baseline="central">{html.escape(fam.label)}</text>'
        )
        for li, rline in enumerate(rel_lines):
            ry = y_cursor + (6.0 if len(rel_lines) > 1 else 8.0) + li * 11.5
            fam_elems.append(
                f'<text class="legend-sub" x="162" y="{fmt(ry)}" dominant-baseline="central">{html.escape(rline)}</text>'
            )
        y_cursor += 46.0 if len(rel_lines) > 1 else 41.0

    status_y = 496.0
    fam_elems.append('<text class="legend-title" x="36" y="474">LINE SEMANTICS &amp; ZONES</text>')
    for idx, (st_key, st_label) in enumerate(
        [
            ("declared", "Explicit link (solid)"),
            ("inferred", "Inferred / composed (dashed, muted)"),
            ("transport", "HTTP redirect / crawl (dotted)"),
        ]
    ):
        sy = status_y + idx * 22.0
        st = tokens.styles[st_key]
        dash = f' stroke-dasharray="{st.dasharray}"' if st.dasharray else ""
        op_attr = f' stroke-opacity="{fmt(st.opacity)}"' if st.opacity < 0.999 else ""
        fam_elems.append(
            f'<line x1="36" y1="{fmt(sy)}" x2="110" y2="{fmt(sy)}" stroke="{ink_hex}" '
            f'stroke-width="{fmt(st.stroke_width)}" stroke-linecap="round"{dash}{op_attr}/>'
        )
        fam_elems.append(
            f'<text class="legend-sub" x="122" y="{fmt(sy)}" dominant-baseline="central">{html.escape(st_label)}</text>'
        )

    zy = status_y + 3 * 22.0 + 4.0
    z_op = surf.zone_opacities[0]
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

    icon_elems: list[str] = []
    for idx, (ntype, meta) in enumerate(tokens.node_types.items()):
        col_i = idx // 7
        row_i = idx % 7
        cx = 492.0 + col_i * 258.0
        cy = 84.0 + row_i * 60.0
        verts = pointy_hex_vertices(cx, cy, 16.5)
        icon_elems.append(
            f'<polygon class="node-hex" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in verts)}"/>'
        )
        icon_elems.append(f'<g transform="translate({fmt(cx)}, {fmt(cy)}) scale(0.92)">{ICONS[ntype]}</g>')
        icon_elems.append(
            f'<text class="legend-text" x="{fmt(cx + 26)}" y="{fmt(cy - 6)}" dominant-baseline="central">{html.escape(meta.label)}</text>'
        )
        icon_elems.append(
            f'<text class="legend-sub" x="{fmt(cx + 26)}" y="{fmt(cy + 8)}" dominant-baseline="central">{html.escape(ntype)}</text>'
        )

    # Bottom-right station style modifiers: type+ (Hub), type- (Deprecated), and type? (Missing)
    icon_elems.append('<text class="legend-title" x="476" y="484">STATION MODIFIERS (type+ / type- / type?)</text>')

    hx, hy = 497.0, 520.0
    outer_verts = pointy_hex_vertices(hx, hy, hub_outer_r * 0.85)
    inner_verts = pointy_hex_vertices(hx, hy, hub_r * 0.8)
    icon_elems.append(f'<polygon class="hub-ring" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in outer_verts)}"/>')
    for vx, vy in outer_verts:
        icon_elems.append(f'<circle class="hub-pin" cx="{fmt(vx)}" cy="{fmt(vy)}" r="1.35"/>')
    icon_elems.append(f'<polygon class="node-hex" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in inner_verts)}"/>')
    icon_elems.append(f'<g transform="translate({fmt(hx)}, {fmt(hy)}) scale(0.88)">{ICONS["concept"]}</g>')
    icon_elems.append(
        f'<text class="legend-text" x="{fmt(hx + 30)}" y="{fmt(hy - 6)}" dominant-baseline="central">Interchange Hub (type+)</text>'
    )
    icon_elems.append(
        f'<text class="legend-sub" x="{fmt(hx + 30)}" y="{fmt(hy + 9)}" dominant-baseline="central">Double lace rim (anchor)</text>'
    )

    dx_dep, dy_dep = 750.0, 520.0
    dep_verts = pointy_hex_vertices(dx_dep, dy_dep, 15.5)
    icon_elems.append(
        f'<polygon class="node-hex-deprecated" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in dep_verts)}"/>'
    )
    icon_elems.append(
        f'<g transform="translate({fmt(dx_dep)}, {fmt(dy_dep)}) scale(0.88)" opacity="0.46">{ICONS["representation"]}</g>'
    )
    icon_elems.append(
        f'<text class="legend-text" x="{fmt(dx_dep + 25)}" y="{fmt(dy_dep - 6)}" dominant-baseline="central">Deprecated (type-)</text>'
    )
    icon_elems.append(
        f'<text class="legend-sub" x="{fmt(dx_dep + 25)}" y="{fmt(dy_dep + 9)}" dominant-baseline="central">Dashed crimson + muted</text>'
    )

    mx_pos, my_pos = 497.0, 566.0
    miss_verts = pointy_hex_vertices(mx_pos, my_pos, 15.5)
    icon_elems.append(
        f'<polygon class="node-hex-missing" points="{" ".join(f"{fmt(vx)},{fmt(vy)}" for vx, vy in miss_verts)}"/>'
    )
    icon_elems.append(
        f'<g transform="translate({fmt(mx_pos)}, {fmt(my_pos)}) scale(0.88)" opacity="0.42">{ICONS["pid"]}</g>'
    )
    qx, qy = mx_pos + 11.5, my_pos - 11.5
    icon_elems.append(f'<circle class="missing-q-bg" cx="{fmt(qx)}" cy="{fmt(qy)}" r="5.5"/>')
    icon_elems.append(f'<text class="missing-q-text" x="{fmt(qx)}" y="{fmt(qy)}" dominant-baseline="central">?</text>')
    icon_elems.append(
        f'<text class="legend-text" x="{fmt(mx_pos + 30)}" y="{fmt(my_pos - 6)}" dominant-baseline="central">Missing / Expected (type?)</text>'
    )
    icon_elems.append(
        f'<text class="legend-sub" x="{fmt(mx_pos + 30)}" y="{fmt(my_pos + 9)}" dominant-baseline="central">Dashed muted rim + ? corner badge</text>'
    )

    root_id = f"rt-plot-legend-{theme}"
    css = render_theme_css(tokens, theme, scope_id=root_id)
    vignette_id = f"mesh-vignette-{root_id}"
    mask_id = f"mesh-fade-mask-{root_id}"
    return f'''<svg id="{root_id}" class="rt-plot rt-plot-legend" data-theme="{theme}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}">
  <style>
  {css}
  </style>
  <defs>
    <radialGradient id="{vignette_id}" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#282828"/>
    </radialGradient>
    <mask id="{mask_id}" maskUnits="userSpaceOnUse" x="0" y="0" width="{width}" height="{height}">
      <rect x="0" y="0" width="{width}" height="{height}" fill="url(#{vignette_id})"/>
    </mask>
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="{width}" height="{height}" rx="10"/>
  <g mask="url(#{mask_id})">
    <path class="mesh-line" stroke-width="0.7" d="{mesh_d}"/>
    <g>{mesh_pins}</g>
  </g>
  <rect class="zone-box" x="18" y="18" width="424" height="576" rx="14" style="fill-opacity: 0.025"/>
  <rect class="zone-box" x="458" y="18" width="534" height="576" rx="14" style="fill-opacity: 0.025"/>
  <text class="legend-title" x="36" y="42">SEMANTIC LINK FAMILIES (TRANSIT LINES)</text>
  <text class="legend-title" x="476" y="42">HEXAGONAL STATION SYMBOLOGY (13 RESOURCE TYPES)</text>
  <g>{"".join(fam_elems)}</g>
  <g>{"".join(icon_elems)}</g>
</svg>
'''
