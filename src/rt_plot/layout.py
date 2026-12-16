"""Single-source-of-truth geometry, label placement, and auto-margin layout."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from rt_plot.lattice import (
    HEX_NORMALS,
    OrientedBox,
    Point,
    build_filleted_path,
    circle_intersects_obb,
    compute_zone_geometry,
    fmt,
    hex_to_px,
    offset_polyline_endpoints,
    parse_length,
    pointy_hex_vertices,
    trim_polyline_to_hexes,
)
from rt_plot.model import Indicator, MapSpec, Station, Thread, effective_tokens
from rt_plot.tokens import Tokens

COMPASS_VECS: dict[str, tuple[float, float, str]] = {
    "N": (0.0, -1.0, "middle"),
    "S": (0.0, 1.0, "middle"),
    "E": (1.0, 0.0, "start"),
    "W": (-1.0, 0.0, "end"),
    "NE": (0.76, -0.76, "start"),
    "NW": (-0.76, -0.76, "end"),
    "SE": (0.76, 0.76, "start"),
    "SW": (-0.76, 0.76, "end"),
}

_COMPASS_SIGNS: dict[str, tuple[int, int]] = {
    "N": (0, -1),
    "NE": (1, -1),
    "E": (1, 0),
    "SE": (1, 1),
    "S": (0, 1),
    "SW": (-1, 1),
    "W": (-1, 0),
    "NW": (-1, -1),
}


@dataclass(frozen=True)
class LabelLayout:
    """Positioned text label and its oriented bounding box for collision checks."""

    text: str
    x: float
    y: float
    anchor: str
    angle_deg: float
    transform: str
    line_height: float
    obb: OrientedBox
    style: str = "normal"  # "normal" | "pill"
    pill_rect: tuple[float, float, float, float] | None = None
    badge_text: str | None = None
    split_badge_w: float = 0.0
    count_text: str | None = None
    count_cap_w: float = 0.0


@dataclass(frozen=True)
class StationLayout:
    """Canvas-positioned station hex, optional badge, indicator, and label."""

    station: Station
    cx: float
    cy: float
    inner_r: float
    outer_r: float
    badge_rect: tuple[float, float, float, float] | None
    label: LabelLayout | None
    badge_pos: str = "NE"
    missing_badge_center: Point | None = None
    indicator_center: Point | None = None
    indicator_icon: str | None = None
    indicator_tone: str | None = None


@dataclass(frozen=True)
class ChevronLayout:
    """A directional chevron along a straight thread span."""

    cx: float
    cy: float
    angle_deg: float
    scale: float


@dataclass(frozen=True)
class BundleLabelLayout:
    """Bulk predicate pill label bridging multiple threads sharing a corridor."""

    id: str
    thread_indices: tuple[int, ...]
    family: str
    style: str
    state: str
    count: int
    label: LabelLayout
    css_classes: tuple[str, ...] = ()
    html_id: str | None = None


@dataclass(frozen=True)
class ThreadLayout:
    """Canvas-positioned thread path, spans, chevrons, docking bead, and label."""

    thread: Thread
    raw_grid_pts: tuple[Point, ...]
    trimmed_pts: tuple[Point, ...]
    path_d: str
    spans: tuple[tuple[Point, Point], ...]
    chevrons: tuple[ChevronLayout, ...]
    dock_pt: Point
    label: LabelLayout | None
    bundle_id: str | None = None


@dataclass(frozen=True)
class ZoneLayout:
    """Canvas-positioned L0 monochrome or tinted honeycomb/rectangular zone."""

    spec: dict[str, Any]
    shape: str
    points: tuple[Point, ...]
    bounds: tuple[float, float, float, float] | None
    label: LabelLayout | None
    edge_map: dict[str, tuple[Point, Point]] | None = None
    css_classes: tuple[str, ...] = ()
    html_id: str | None = None


@dataclass(frozen=True)
class ComputedLayout:
    """Complete pre-computed layout consumed by both `validate` and `render_svg`."""

    spec: MapSpec
    width: int
    height: int
    origin_x: float
    origin_y: float
    grid_r: float
    text_scale: float
    zones: tuple[ZoneLayout, ...]
    stations: dict[str, StationLayout]
    threads: tuple[ThreadLayout, ...]
    bundle_labels: tuple[BundleLabelLayout, ...] = ()


def _label_normal(tx: float, ty: float, side: str) -> Point:
    nx, ny = -ty, tx
    if side == "top":
        return (-nx, -ny) if ny > 0 else (nx, ny)
    if side == "bottom":
        return (-nx, -ny) if ny < 0 else (nx, ny)
    if side == "left":
        return (-nx, -ny) if nx > 0 else (nx, ny)
    if side == "right":
        return (-nx, -ny) if nx < 0 else (nx, ny)
    return (-nx, -ny) if ny > 0 else (nx, ny)


def _glue_badge(badge: str | None, text: str) -> str:
    if badge and text:
        return f"{badge} \u00b7 {text}"
    if badge:
        return badge
    return text


def _estimate_label_obb(
    text: str,
    x: float,
    y: float,
    anchor: str,
    angle_deg: float,
    char_w: float,
    line_height: float,
    pad_x: float = 2.0,
    pad_y: float = 1.5,
) -> OrientedBox:
    lines = text.split("\n")
    max_chars = max((len(line) for line in lines), default=0)
    w = max_chars * char_w + 2.0 * pad_x
    h = len(lines) * line_height + 2.0 * pad_y

    dx_local = 0.0
    if anchor == "start":
        dx_local = 0.5 * max_chars * char_w
    elif anchor == "end":
        dx_local = -0.5 * max_chars * char_w

    rad = math.radians(angle_deg)
    cx = x + dx_local * math.cos(rad)
    cy = y + dx_local * math.sin(rad)
    return OrientedBox(cx=cx, cy=cy, half_w=0.5 * w, half_h=0.5 * h, angle_deg=angle_deg)


def _shift_obb(obb: OrientedBox, dx: float, dy: float) -> OrientedBox:
    return OrientedBox(
        cx=obb.cx + dx,
        cy=obb.cy + dy,
        half_w=obb.half_w,
        half_h=obb.half_h,
        angle_deg=obb.angle_deg,
    )


def _truncate_label_lines(text: str, max_chars: int | None) -> str:
    if max_chars is None or max_chars <= 0:
        return text
    lines_out: list[str] = []
    for line in text.split("\n"):
        if len(line) > max_chars:
            if max_chars <= 3:
                lines_out.append(line[:max_chars])
            else:
                lines_out.append(line[: max_chars - 3].rstrip() + "...")
        else:
            lines_out.append(line)
    return "\n".join(lines_out)


def _dir_bucket(a: Point, b: Point) -> tuple[int, int]:
    dx = b[0] - a[0]
    dy = b[1] - a[1]
    d = math.hypot(dx, dy) or 1.0
    return (int(round((dx / d) * 100)), int(round((dy / d) * 100)))


def _make_pill_rect(obb: OrientedBox) -> tuple[float, float, float, float]:
    return (obb.cx - obb.half_w, obb.cy - obb.half_h, 2.0 * obb.half_w, 2.0 * obb.half_h)


def _shift_label(lbl: LabelLayout | None, dx: float, dy: float) -> LabelLayout | None:
    if lbl is None:
        return None
    nx, ny = lbl.x + dx, lbl.y + dy
    xf = f"rotate({fmt(lbl.angle_deg)}, {fmt(nx)}, {fmt(ny)})" if abs(lbl.angle_deg) > 0.5 else ""
    shifted_pill = (
        (lbl.pill_rect[0] + dx, lbl.pill_rect[1] + dy, lbl.pill_rect[2], lbl.pill_rect[3])
        if lbl.pill_rect is not None
        else None
    )
    return LabelLayout(
        text=lbl.text,
        x=nx,
        y=ny,
        anchor=lbl.anchor,
        angle_deg=lbl.angle_deg,
        transform=xf,
        line_height=lbl.line_height,
        obb=_shift_obb(lbl.obb, dx, dy),
        style=lbl.style,
        pill_rect=shifted_pill,
        badge_text=lbl.badge_text,
        split_badge_w=lbl.split_badge_w,
        count_text=lbl.count_text,
        count_cap_w=lbl.count_cap_w,
    )


def _upright_angle(tx: float, ty: float) -> float:
    ang = math.degrees(math.atan2(ty, tx))
    if ang > 90.0:
        ang -= 180.0
    elif ang <= -90.0:
        ang += 180.0
    return 0.0 if abs(ang) <= 1.0 else ang


def _badge_rect_for_pos(px: float, py: float, inner_r: float, outer_r: float, text: str, pos: str) -> tuple[float, float, float, float]:
    sx, sy = _COMPASS_SIGNS.get(pos, (1, -1))
    if pos in ("N", "S"):
        bx = px
        by = py + sy * (outer_r + 1.5)
        bw = max(24.0, 6.2 * len(text) + 10.0)
        bh = 15.0
        return (bx - 0.5 * bw, by - 0.5 * bh, bw, bh)
    if pos in ("E", "W"):
        bw = max(16.0, 6.5 * len(text) + 6.0)
        bh = 14.0
        bx = px + sx * (outer_r + 0.5 * bw + 2.0)
        by = py
        return (bx - 0.5 * bw, by - 0.5 * bh, bw, bh)
    bx = px + sx * inner_r * 0.78
    by = py + sy * inner_r * 0.78
    bw = max(16.0, 6.5 * len(text) + 6.0)
    bh = 14.0
    return (bx - 0.5 * bw, by - 0.5 * bh, bw, bh)


def _indicator_center_for_pos(px: float, py: float, inner_r: float, outer_r: float, pos: str) -> Point:
    sx, sy = _COMPASS_SIGNS.get(pos, (1, -1))
    if pos in ("N", "S"):
        return (px, py + sy * (outer_r + 2.0))
    if pos in ("E", "W"):
        return (px + sx * (outer_r + 3.0), py)
    return (px + sx * inner_r * 0.72, py + sy * inner_r * 0.72)


def compute_layout(spec: MapSpec, tokens: Tokens) -> ComputedLayout:
    """Compute all coordinates, paths, chevrons, label OBBs, and canvas dimensions."""
    eff_tokens = effective_tokens(spec, tokens)
    grid_cfg = eff_tokens.grid
    grid_r = grid_cfg.r * spec.layout.spacing
    dx_cell = math.sqrt(3) * grid_r
    text_scale = spec.layout.text_scale

    node_r = grid_cfg.node_r
    hub_r = grid_cfg.hub_r
    hub_outer_r = grid_cfg.hub_outer_r
    lane_step = grid_cfg.lane_step
    fillet_r = grid_cfg.fillet_r
    chevron_step = grid_cfg.chevron_step

    uri_char_w = 7.0 * text_scale
    uri_line_h = 13.5 * text_scale
    rel_char_w = 6.4 * text_scale
    rel_line_h = 12.0 * text_scale
    zone_char_w = 7.0 * text_scale
    zone_line_h = 12.5 * text_scale

    grid_station_pos: dict[str, Point] = {}
    grid_station_outer_r: dict[str, float] = {}
    grid_station_inner_r: dict[str, float] = {}
    grid_badges: dict[str, tuple[float, float, float, float] | None] = {}
    grid_badge_pos: dict[str, str] = {}
    grid_missing_badges: dict[str, Point | None] = {}
    grid_indicators: dict[str, tuple[Point, str, str] | None] = {}
    grid_station_labels: dict[str, LabelLayout | None] = {}

    full_xs: list[float] = []
    full_ys: list[float] = []

    for nid, st in spec.stations.items():
        px, py = hex_to_px(st.col, st.row, grid_r)
        grid_station_pos[nid] = (px, py)
        is_hub = st.style == "hub"
        inner_r = hub_r if is_hub else node_r
        outer_r = hub_outer_r if is_hub else node_r
        grid_station_inner_r[nid] = inner_r
        grid_station_outer_r[nid] = outer_r

        for vx, vy in pointy_hex_vertices(px, py, outer_r):
            full_xs.append(vx)
            full_ys.append(vy)

        ind_occupies_ne = (
            (isinstance(st.indicator, Indicator) and st.indicator.pos == "NE")
            or (st.style == "missing" and st.indicator is None)
        )
        eff_badge_pos = (
            "N" if (ind_occupies_ne and not st.badge_pos_explicit and st.badge_pos == "NE") else st.badge_pos
        )
        grid_badge_pos[nid] = eff_badge_pos

        badge_rect: tuple[float, float, float, float] | None = None
        if st.badge:
            badge_rect = _badge_rect_for_pos(px, py, inner_r, outer_r, st.badge, eff_badge_pos)
            rx, ry, bw, bh = badge_rect
            full_xs.extend((rx, rx + bw))
            full_ys.extend((ry, ry + bh))
        grid_badges[nid] = badge_rect

        missing_c: Point | None = None
        indicator_data: tuple[Point, str, str] | None = None
        if st.indicator is False:
            missing_c = None
        elif isinstance(st.indicator, Indicator):
            mx, my = _indicator_center_for_pos(px, py, inner_r, outer_r, st.indicator.pos)
            tone = st.indicator.tone or ("muted" if st.style == "missing" else "ink")
            indicator_data = ((mx, my), st.indicator.icon, tone)
            full_xs.extend((mx - 6.5, mx + 6.5))
            full_ys.extend((my - 6.5, my + 6.5))
        elif st.style == "missing" and not (st.badge and eff_badge_pos == "NE"):
            mx, my = _indicator_center_for_pos(px, py, inner_r, outer_r, "NE")
            missing_c = (mx, my)
            full_xs.extend((mx - 6.5, mx + 6.5))
            full_ys.extend((my - 6.5, my + 6.5))
        grid_missing_badges[nid] = missing_c
        grid_indicators[nid] = indicator_data

        lbl_layout: LabelLayout | None = None
        if st.label or st.label_badge:
            disp_label = _truncate_label_lines(st.label, st.label_max_chars)
            if st.label_offset_xy is not None:
                ox = parse_length(st.label_offset_xy[0], dx_cell)
                oy = parse_length(st.label_offset_xy[1], dx_cell)
                lx = px + ox
                ly = py + oy
                default_anchor = "start" if ox > 2.0 else ("end" if ox < -2.0 else "middle")
                anchor = st.label_anchor or default_anchor
            elif st.label_pos in COMPASS_VECS:
                vx, vy, default_anchor = COMPASS_VECS[st.label_pos]
                dist = outer_r + 12.0 * text_scale
                ndx = parse_length(st.label_nudge[0], dx_cell)
                ndy = parse_length(st.label_nudge[1], dx_cell)
                lx = px + vx * dist + ndx
                ly = py + vy * dist + ndy
                anchor = st.label_anchor or default_anchor
            else:
                lx, ly, anchor = px, py, st.label_anchor or "middle"

            if st.label_style == "pill":
                pad_x = 7.0 * text_scale
                pad_y = 3.5 * text_scale
                if st.label_badge:
                    bw = len(st.label_badge) * uri_char_w + 10.0 * text_scale
                    lines = disp_label.split("\n") if disp_label else []
                    max_chars = max((len(line) for line in lines), default=0)
                    tw = (max_chars * uri_char_w + 12.0 * text_scale) if disp_label else 0.0
                    w = bw + tw
                    h = max(1, len(lines)) * uri_line_h + 2.0 * pad_y
                    cx = lx + 0.5 * w if anchor == "start" else (lx - 0.5 * w if anchor == "end" else lx)
                    obb = OrientedBox(cx=cx, cy=ly, half_w=0.5 * w, half_h=0.5 * h, angle_deg=0.0)
                    lbl_layout = LabelLayout(
                        text=disp_label,
                        x=cx,
                        y=ly,
                        anchor="middle",
                        angle_deg=0.0,
                        transform="",
                        line_height=uri_line_h,
                        obb=obb,
                        style="pill",
                        pill_rect=_make_pill_rect(obb),
                        badge_text=st.label_badge,
                        split_badge_w=bw,
                    )
                else:
                    obb = _estimate_label_obb(
                        disp_label,
                        lx,
                        ly,
                        anchor,
                        0.0,
                        char_w=uri_char_w,
                        line_height=uri_line_h,
                        pad_x=pad_x,
                        pad_y=pad_y,
                    )
                    lbl_layout = LabelLayout(
                        text=disp_label,
                        x=lx,
                        y=ly,
                        anchor=anchor,
                        angle_deg=0.0,
                        transform="",
                        line_height=uri_line_h,
                        obb=obb,
                        style="pill",
                        pill_rect=_make_pill_rect(obb),
                    )
            else:
                glued_text = _glue_badge(st.label_badge, disp_label)
                obb = _estimate_label_obb(
                    glued_text, lx, ly, anchor, 0.0, char_w=uri_char_w, line_height=uri_line_h
                )
                lbl_layout = LabelLayout(
                    text=glued_text,
                    x=lx,
                    y=ly,
                    anchor=anchor,
                    angle_deg=0.0,
                    transform="",
                    line_height=uri_line_h,
                    obb=obb,
                    style="normal",
                )
            for cx_o, cy_o in lbl_layout.obb.corners():
                full_xs.append(cx_o)
                full_ys.append(cy_o)
        grid_station_labels[nid] = lbl_layout

    # 2. Grid-space zones
    zone_geoms = [compute_zone_geometry(zn.raw, grid_station_pos, grid_r) for zn in spec.zones]
    grid_zone_labels: list[LabelLayout | None] = []
    for zg in zone_geoms:
        for vx, vy in zg["points"]:
            full_xs.append(vx)
            full_ys.append(vy)

        zn = zg["spec"]
        zlabel = str(zn.get("label", ""))
        z_badge = str(zn.get("label_badge", "")) if zn.get("label_badge") else None
        z_lstyle = str(zn.get("label_style", "normal")).strip().lower()
        z_lbl: LabelLayout | None = None
        if zlabel or z_badge:
            if zg["shape"] == "poly":
                ledge = zn.get("label_edge", "NE")
                edge_map = zg["edge_map"]
                if ledge not in edge_map and edge_map:
                    ledge = next(iter(edge_map))
                if ledge in edge_map:
                    p0, p1 = edge_map[ledge]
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
                    default_off = (14.0 if (lside == "outside" and z_lstyle == "pill") else (11.0 if lside == "outside" else 13.0)) * text_scale
                    loff = (
                        parse_length(zn["label_offset"], dx_cell)
                        if "label_offset" in zn
                        else default_off
                    )
                    lx += sign * nx * loff + float(zn.get("label_dx", 0.0))
                    ly += sign * ny * loff + float(zn.get("label_dy", 0.0))
                    anc = str(zn.get("label_anchor", "middle"))
                    z_rot = zn.get("label_rotate", True)
                    ang = _upright_angle(tx, ty) if z_rot else 0.0

                    if z_lstyle == "pill":
                        bw = (len(z_badge) * zone_char_w + 12.0 * text_scale) if z_badge else 0.0
                        tw = (len(zlabel) * zone_char_w + 14.0 * text_scale) if zlabel else 0.0
                        w = bw + tw
                        h = zone_line_h + 7.0 * text_scale
                        dx_loc = 0.5 * w if anc == "start" else (-0.5 * w if anc == "end" else 0.0)
                        rad = math.radians(ang)
                        cx = lx + dx_loc * math.cos(rad)
                        cy = ly + dx_loc * math.sin(rad)
                        obb = OrientedBox(cx=cx, cy=cy, half_w=0.5 * w, half_h=0.5 * h, angle_deg=ang)
                        z_lbl = LabelLayout(
                            text=zlabel,
                            x=cx,
                            y=cy,
                            anchor="middle",
                            angle_deg=ang,
                            transform="",
                            line_height=zone_line_h,
                            obb=obb,
                            style="pill",
                            pill_rect=_make_pill_rect(obb),
                            badge_text=z_badge,
                            split_badge_w=bw,
                        )
                    else:
                        glued_z = _glue_badge(z_badge, zlabel)
                        obb = _estimate_label_obb(
                            glued_z, lx, ly, anc, ang, char_w=zone_char_w, line_height=zone_line_h
                        )
                        z_lbl = LabelLayout(
                            text=glued_z,
                            x=lx,
                            y=ly,
                            anchor=anc,
                            angle_deg=ang,
                            transform="",
                            line_height=zone_line_h,
                            obb=obb,
                            style="normal",
                        )
            else:
                x0, y0, zw, zh = zg["bounds"]
                lpos = str(zn.get("label_pos", "SW")).upper()
                lside = str(zn.get("label_side", "inside"))
                has_custom_rect_offset = ("label_offset" in zn) or (lside == "outside")
                default_rect_off = 12.0 * text_scale
                roff = parse_length(zn["label_offset"], dx_cell) if "label_offset" in zn else default_rect_off

                if lpos in ("N", "S"):
                    lx = x0 + 0.5 * zw
                    default_anc = "middle"
                elif "W" in lpos:
                    lx = (x0 - roff) if (lpos == "W" and lside == "outside") else (x0 + 12.0)
                    default_anc = "end" if (lpos == "W" and lside == "outside") else "start"
                else:
                    lx = (x0 + zw + roff) if (lpos == "E" and lside == "outside") else (x0 + zw - 12.0)
                    default_anc = "start" if (lpos == "E" and lside == "outside") else "end"

                if lpos in ("E", "W"):
                    ly = y0 + 0.5 * zh
                elif "N" in lpos:
                    if has_custom_rect_offset:
                        ly = (y0 - roff) if lside == "outside" else (y0 + roff)
                    else:
                        ly = y0 + 15.0
                else:
                    if has_custom_rect_offset:
                        ly = (y0 + zh + roff) if lside == "outside" else (y0 + zh - roff)
                    else:
                        ly = y0 + zh - 12.0

                anc = str(zn.get("label_anchor", default_anc))
                if z_lstyle == "pill":
                    bw = (len(z_badge) * zone_char_w + 12.0 * text_scale) if z_badge else 0.0
                    tw = (len(zlabel) * zone_char_w + 14.0 * text_scale) if zlabel else 0.0
                    w = bw + tw
                    h = zone_line_h + 7.0 * text_scale
                    cx = lx + 0.5 * w if anc == "start" else (lx - 0.5 * w if anc == "end" else lx)
                    cy = ly
                    obb = OrientedBox(cx=cx, cy=cy, half_w=0.5 * w, half_h=0.5 * h, angle_deg=0.0)
                    z_lbl = LabelLayout(
                        text=zlabel,
                        x=cx,
                        y=cy,
                        anchor="middle",
                        angle_deg=0.0,
                        transform="",
                        line_height=zone_line_h,
                        obb=obb,
                        style="pill",
                        pill_rect=_make_pill_rect(obb),
                        badge_text=z_badge,
                        split_badge_w=bw,
                    )
                else:
                    glued_z = _glue_badge(z_badge, zlabel)
                    obb = _estimate_label_obb(
                        glued_z, lx, ly, anc, 0.0, char_w=zone_char_w, line_height=zone_line_h
                    )
                    z_lbl = LabelLayout(
                        text=glued_z,
                        x=lx,
                        y=ly,
                        anchor=anc,
                        angle_deg=0.0,
                        transform="",
                        line_height=zone_line_h,
                        obb=obb,
                        style="normal",
                    )
        if z_lbl is not None:
            for cx_o, cy_o in z_lbl.obb.corners():
                full_xs.append(cx_o)
                full_ys.append(cy_o)
        grid_zone_labels.append(z_lbl)

    # 3. Grid-space threads (first pass: paths, spans, raw chevrons)
    raw_thread_data: list[dict[str, Any]] = []
    for th in spec.threads:
        if th.src not in grid_station_pos or th.tgt not in grid_station_pos:
            continue
        src_c = grid_station_pos[th.src]
        tgt_c = grid_station_pos[th.tgt]
        raw_pts = [src_c] + [hex_to_px(c, r, grid_r) for c, r in th.route] + [tgt_c]

        shifted, jog_seg_idx = offset_polyline_endpoints(
            raw_pts, th.lane * lane_step, th.resolved_lane_end * lane_step
        )
        src_rim = grid_station_outer_r[th.src] + 1.5
        tgt_rim = grid_station_outer_r[th.tgt] + 2.2
        trimmed = trim_polyline_to_hexes(shifted, src_c, src_rim, tgt_c, tgt_rim)
        for px, py in trimmed:
            full_xs.append(px)
            full_ys.append(py)

        _, spans = build_filleted_path(trimmed, fillet_r)
        st_cfg = eff_tokens.styles.get(th.style, eff_tokens.styles["declared"])

        chevrons: list[ChevronLayout] = []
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
                chevrons.append(
                    ChevronLayout(
                        cx=a[0] + tx * s,
                        cy=a[1] + ty * s,
                        angle_deg=ang_deg,
                        scale=st_cfg.chevron_scale,
                    )
                )

        raw_thread_data.append(
            {
                "thread": th,
                "raw_pts": tuple(raw_pts),
                "trimmed": trimmed,
                "spans": spans,
                "jog_seg_idx": jog_seg_idx,
                "chevrons": chevrons,
                "label": None,
                "bundle_id": None,
            }
        )

    # 3b. Bulk / bundled predicate labels (explicit named + automatic corridor bundles)
    bundled_indices: set[int] = set()
    bundle_defs: list[tuple[str, str, list[dict[str, Any]]]] = []

    named_groups: dict[str, list[dict[str, Any]]] = {}
    for td in raw_thread_data:
        th = td["thread"]
        if (not th.label and not th.label_badge) or not td["spans"]:
            continue
        if th.label_bundle not in (None, "auto"):
            named_groups.setdefault(str(th.label_bundle), []).append(td)
    for bid, members in named_groups.items():
        if len(members) >= 2:
            bundle_defs.append((bid, "explicit", members))
            for td in members:
                bundled_indices.add(td["thread"].index)

    if spec.layout.bundle_labels == "auto":
        depart_groups: dict[tuple[Any, ...], list[dict[str, Any]]] = {}
        for td in raw_thread_data:
            th = td["thread"]
            if th.index in bundled_indices or (not th.label and not th.label_badge) or not td["spans"]:
                continue
            if th.label_bundle != "auto":
                continue
            s0 = td["spans"][0]
            corridor_tok = ("dir", _dir_bucket(s0[0], s0[1]))
            gkey = (th.src, corridor_tok, th.family, th.style, th.label, th.label_badge, th.state)
            depart_groups.setdefault(gkey, []).append(td)

        depart_seq = 0
        for members in depart_groups.values():
            if len(members) < 2:
                continue
            depart_seq += 1
            bid = f"auto-depart-{members[0]['thread'].src}-{depart_seq}"
            bundle_defs.append((bid, "depart", members))
            for td in members:
                bundled_indices.add(td["thread"].index)

        arrive_groups: dict[tuple[Any, ...], list[dict[str, Any]]] = {}
        for td in raw_thread_data:
            th = td["thread"]
            if th.index in bundled_indices or (not th.label and not th.label_badge) or not td["spans"]:
                continue
            if th.label_bundle != "auto":
                continue
            s_last = td["spans"][-1]
            corridor_tok = ("dir", _dir_bucket(s_last[0], s_last[1]))
            gkey = (th.tgt, corridor_tok, th.family, th.style, th.label, th.label_badge, th.state)
            arrive_groups.setdefault(gkey, []).append(td)

        arrive_seq = 0
        for members in arrive_groups.values():
            if len(members) < 2:
                continue
            arrive_seq += 1
            bid = f"auto-arrive-{members[0]['thread'].tgt}-{arrive_seq}"
            bundle_defs.append((bid, "arrive", members))
            for td in members:
                bundled_indices.add(td["thread"].index)

    grid_bundle_labels: list[BundleLabelLayout] = []
    bundle_pill_by_id: dict[str, OrientedBox] = {}
    for bid, seg_kind, members in bundle_defs:
        first_th = members[0]["thread"]
        count = len(members)
        base_text = first_th.label
        b_badge = first_th.label_badge
        count_opt = first_th.label_count
        if count_opt is False:
            count_text: str | None = None
        elif isinstance(count_opt, int) and not isinstance(count_opt, bool):
            count_text = str(count_opt)
        else:
            count_text = str(count)

        b_style = first_th.label_style or "pill"
        b_rotate = first_th.label_rotate
        b_at = first_th.label_at
        b_side = first_th.label_side
        b_off_raw = "0px" if b_style == "pill" and first_th.label_offset == "12.5px" else first_th.label_offset
        b_dx = first_th.label_dx
        b_dy = first_th.label_dy

        anchor_pts: list[Point] = []
        ref_tangent: Point = (1.0, 0.0)
        for m_idx, td in enumerate(members):
            m_spans = td["spans"]
            m_th = td["thread"]
            if seg_kind == "depart":
                s_idx = 0
            elif seg_kind == "arrive":
                s_idx = len(m_spans) - 1
            else:
                s_idx = m_th.label_seg
                if s_idx is not None and td["jog_seg_idx"] is not None and s_idx >= td["jog_seg_idx"]:
                    s_idx += 1
                if s_idx is None:
                    s_idx = max(
                        range(len(m_spans)),
                        key=lambda i: math.hypot(
                            m_spans[i][1][0] - m_spans[i][0][0], m_spans[i][1][1] - m_spans[i][0][1]
                        ),
                    )
            s_idx = max(0, min(s_idx, len(m_spans) - 1))
            sa, sb = m_spans[s_idx]
            anchor_pts.append((sa[0] + (sb[0] - sa[0]) * b_at, sa[1] + (sb[1] - sa[1]) * b_at))
            if m_idx == 0:
                slen = math.hypot(sb[0] - sa[0], sb[1] - sa[1]) or 1.0
                ref_tangent = ((sb[0] - sa[0]) / slen, (sb[1] - sa[1]) / slen)

        bx = sum(p[0] for p in anchor_pts) / len(anchor_pts)
        by = sum(p[1] for p in anchor_pts) / len(anchor_pts)
        loff = parse_length(b_off_raw, dx_cell) * text_scale
        if abs(loff) > 1e-6:
            nx, ny = _label_normal(ref_tangent[0], ref_tangent[1], b_side)
            bx += nx * loff
            by += ny * loff
        bx += b_dx
        by += b_dy

        ang = _upright_angle(ref_tangent[0], ref_tangent[1]) if b_rotate else 0.0

        if b_style == "pill":
            pad_x = 7.0 * text_scale
            pad_y = 3.5 * text_scale
            bw = (len(b_badge) * rel_char_w + 11.0 * text_scale) if b_badge else 0.0
            cap_w = max(18.0 * text_scale, len(count_text) * rel_char_w + 11.0 * text_scale) if count_text is not None else 0.0
            if b_badge or count_text is not None:
                lines = base_text.split("\n") if base_text else []
                max_chars = max((len(line) for line in lines), default=0)
                body_w = (max_chars * rel_char_w + 2.0 * pad_x) if base_text else 0.0
                total_w = bw + body_w + cap_w
                total_h = max(1, len(lines)) * rel_line_h + 2.0 * pad_y
                obb = OrientedBox(cx=bx, cy=by, half_w=0.5 * total_w, half_h=0.5 * total_h, angle_deg=ang)
                lbl = LabelLayout(
                    text=base_text,
                    x=bx,
                    y=by,
                    anchor="middle",
                    angle_deg=ang,
                    transform="",
                    line_height=rel_line_h,
                    obb=obb,
                    style="pill",
                    pill_rect=_make_pill_rect(obb),
                    badge_text=b_badge,
                    split_badge_w=bw,
                    count_text=count_text,
                    count_cap_w=cap_w,
                )
            else:
                obb = _estimate_label_obb(
                    base_text, bx, by, "middle", ang, char_w=rel_char_w, line_height=rel_line_h, pad_x=pad_x, pad_y=pad_y
                )
                lbl = LabelLayout(
                    text=base_text,
                    x=bx,
                    y=by,
                    anchor="middle",
                    angle_deg=ang,
                    transform="",
                    line_height=rel_line_h,
                    obb=obb,
                    style="pill",
                    pill_rect=_make_pill_rect(obb),
                )
            bundle_pill_by_id[bid] = obb
        else:
            glued_b = _glue_badge(b_badge, base_text)
            disp_text = f"{glued_b} ({count_text})" if count_text is not None else glued_b
            obb = _estimate_label_obb(
                disp_text, bx, by, "middle", ang, char_w=rel_char_w, line_height=rel_line_h
            )
            lbl = LabelLayout(
                text=disp_text,
                x=bx,
                y=by,
                anchor="middle",
                angle_deg=ang,
                transform="",
                line_height=rel_line_h,
                obb=obb,
                style="normal",
            )

        for cx_o, cy_o in obb.corners():
            full_xs.append(cx_o)
            full_ys.append(cy_o)

        member_indices = tuple(td["thread"].index for td in members)
        for td in members:
            td["bundle_id"] = bid

        grid_bundle_labels.append(
            BundleLabelLayout(
                id=bid,
                thread_indices=member_indices,
                family=first_th.family,
                style=first_th.style,
                state=first_th.state,
                count=count,
                label=lbl,
                css_classes=first_th.css_classes,
                html_id=None,
            )
        )

    # 3c. Single-thread labels & chevron suppression under pills
    for td in raw_thread_data:
        th = td["thread"]
        spans = td["spans"]
        jog_seg_idx = td["jog_seg_idx"]

        th_lbl: LabelLayout | None = None
        if th.index not in bundled_indices and (th.label or th.label_badge) and spans:
            seg_idx = th.label_seg
            if seg_idx is not None and jog_seg_idx is not None and seg_idx >= jog_seg_idx:
                seg_idx += 1
            if seg_idx is None:
                seg_idx = max(
                    range(len(spans)),
                    key=lambda i: math.hypot(spans[i][1][0] - spans[i][0][0], spans[i][1][1] - spans[i][0][1]),
                )
            seg_idx = min(seg_idx, len(spans) - 1)
            sa, sb = spans[seg_idx]
            slen = math.hypot(sb[0] - sa[0], sb[1] - sa[1]) or 1.0
            tx = (sb[0] - sa[0]) / slen
            ty = (sb[1] - sa[1]) / slen
            lx = sa[0] + (sb[0] - sa[0]) * th.label_at
            ly = sa[1] + (sb[1] - sa[1]) * th.label_at
            nx, ny = _label_normal(tx, ty, th.label_side)
            loff = parse_length(th.label_offset, dx_cell) * text_scale
            lx += nx * loff + th.label_dx
            ly += ny * loff + th.label_dy

            anchor = th.label_anchor or "middle"
            ang = 0.0
            if th.label_rotate:
                ang = _upright_angle(tx, ty)
            elif th.label_anchor is None and abs(loff) > 1e-6:
                if th.label_side == "left":
                    anchor = "end"
                elif th.label_side == "right":
                    anchor = "start"

            if th.label_style == "pill":
                pad_x = 7.0 * text_scale
                pad_y = 3.5 * text_scale
                if th.label_badge:
                    bw = len(th.label_badge) * rel_char_w + 11.0 * text_scale
                    lines = th.label.split("\n") if th.label else []
                    max_chars = max((len(line) for line in lines), default=0)
                    body_w = (max_chars * rel_char_w + 2.0 * pad_x) if th.label else 0.0
                    total_w = bw + body_w
                    total_h = max(1, len(lines)) * rel_line_h + 2.0 * pad_y
                    dx_loc = 0.5 * total_w if anchor == "start" else (-0.5 * total_w if anchor == "end" else 0.0)
                    rad = math.radians(ang)
                    cx = lx + dx_loc * math.cos(rad)
                    cy = ly + dx_loc * math.sin(rad)
                    obb = OrientedBox(cx=cx, cy=cy, half_w=0.5 * total_w, half_h=0.5 * total_h, angle_deg=ang)
                    th_lbl = LabelLayout(
                        text=th.label,
                        x=cx,
                        y=cy,
                        anchor="middle",
                        angle_deg=ang,
                        transform="",
                        line_height=rel_line_h,
                        obb=obb,
                        style="pill",
                        pill_rect=_make_pill_rect(obb),
                        badge_text=th.label_badge,
                        split_badge_w=bw,
                    )
                else:
                    obb = _estimate_label_obb(
                        th.label, lx, ly, anchor, ang, char_w=rel_char_w, line_height=rel_line_h, pad_x=pad_x, pad_y=pad_y
                    )
                    th_lbl = LabelLayout(
                        text=th.label,
                        x=lx,
                        y=ly,
                        anchor=anchor,
                        angle_deg=ang,
                        transform="",
                        line_height=rel_line_h,
                        obb=obb,
                        style="pill",
                        pill_rect=_make_pill_rect(obb),
                    )
            else:
                glued_t = _glue_badge(th.label_badge, th.label)
                obb = _estimate_label_obb(
                    glued_t, lx, ly, anchor, ang, char_w=rel_char_w, line_height=rel_line_h
                )
                th_lbl = LabelLayout(
                    text=glued_t,
                    x=lx,
                    y=ly,
                    anchor=anchor,
                    angle_deg=ang,
                    transform="",
                    line_height=rel_line_h,
                    obb=obb,
                    style="normal",
                )
            for cx_o, cy_o in obb.corners():
                full_xs.append(cx_o)
                full_ys.append(cy_o)

        td["label"] = th_lbl

        pill_obbs: list[OrientedBox] = []
        if th_lbl is not None and th_lbl.style == "pill":
            pill_obbs.append(th_lbl.obb)
        if td["bundle_id"] in bundle_pill_by_id:
            pill_obbs.append(bundle_pill_by_id[td["bundle_id"]])
        if pill_obbs:
            td["chevrons"] = [
                ch
                for ch in td["chevrons"]
                if not any(circle_intersects_obb(ch.cx, ch.cy, 3.5, p_obb, pad=1.5) for p_obb in pill_obbs)
            ]

    # 4. Compute canvas size from full label-aware bounding box + per-side margin
    m_top, m_right, m_bottom, m_left = (parse_length(m, dx_cell) for m in spec.layout.margin)
    min_x, max_x = min(full_xs), max(full_xs)
    min_y, max_y = min(full_ys), max(full_ys)
    width = math.ceil((max_x - min_x) + m_left + m_right)
    height = math.ceil((max_y - min_y) + m_top + m_bottom)
    origin_x = m_left - min_x
    origin_y = m_top - min_y

    def shift_pt(pt: Point) -> Point:
        return (origin_x + pt[0], origin_y + pt[1])

    zones_out: list[ZoneLayout] = []
    for zn_spec, zg, z_lbl in zip(spec.zones, zone_geoms, grid_zone_labels):
        cpts = tuple(shift_pt(p) for p in zg["points"])
        bounds = None
        if zg["shape"] == "rect":
            x0, y0, zw, zh = zg["bounds"]
            sx, sy = shift_pt((x0, y0))
            bounds = (sx, sy, zw, zh)
        edge_map_c: dict[str, tuple[Point, Point]] | None = None
        if zg["shape"] == "poly" and zg.get("edge_map"):
            edge_map_c = {
                k: (shift_pt(p0), shift_pt(p1))
                for k, (p0, p1) in zg["edge_map"].items()
            }
        zones_out.append(
            ZoneLayout(
                spec=zg["spec"],
                shape=zg["shape"],
                points=cpts,
                bounds=bounds,
                label=_shift_label(z_lbl, origin_x, origin_y),
                edge_map=edge_map_c,
                css_classes=zn_spec.css_classes,
                html_id=zn_spec.html_id,
            )
        )

    stations_out: dict[str, StationLayout] = {}
    for nid, st in spec.stations.items():
        cx, cy = shift_pt(grid_station_pos[nid])
        brect = grid_badges[nid]
        shifted_brect = (
            (brect[0] + origin_x, brect[1] + origin_y, brect[2], brect[3]) if brect is not None else None
        )
        mbc = grid_missing_badges[nid]
        shifted_mbc = shift_pt(mbc) if mbc is not None else None
        ind_data = grid_indicators[nid]
        shifted_ipc = shift_pt(ind_data[0]) if ind_data is not None else None
        stations_out[nid] = StationLayout(
            station=st,
            cx=cx,
            cy=cy,
            inner_r=grid_station_inner_r[nid],
            outer_r=grid_station_outer_r[nid],
            badge_rect=shifted_brect,
            label=_shift_label(grid_station_labels[nid], origin_x, origin_y),
            badge_pos=grid_badge_pos[nid],
            missing_badge_center=shifted_mbc,
            indicator_center=shifted_ipc,
            indicator_icon=ind_data[1] if ind_data is not None else None,
            indicator_tone=ind_data[2] if ind_data is not None else None,
        )

    threads_out: list[ThreadLayout] = []
    for td in raw_thread_data:
        trimmed_c = [shift_pt(p) for p in td["trimmed"]]
        path_d, spans_c = build_filleted_path(trimmed_c, fillet_r)
        chevrons_c = tuple(
            ChevronLayout(cx=origin_x + ch.cx, cy=origin_y + ch.cy, angle_deg=ch.angle_deg, scale=ch.scale)
            for ch in td["chevrons"]
        )
        threads_out.append(
            ThreadLayout(
                thread=td["thread"],
                raw_grid_pts=td["raw_pts"],
                trimmed_pts=tuple(trimmed_c),
                path_d=path_d,
                spans=tuple(spans_c),
                chevrons=chevrons_c,
                dock_pt=trimmed_c[-1],
                label=_shift_label(td["label"], origin_x, origin_y),
                bundle_id=td["bundle_id"],
            )
        )

    bundle_labels_out: list[BundleLabelLayout] = []
    for bl in grid_bundle_labels:
        shifted_bl_lbl = _shift_label(bl.label, origin_x, origin_y)
        assert shifted_bl_lbl is not None
        bundle_labels_out.append(
            BundleLabelLayout(
                id=bl.id,
                thread_indices=bl.thread_indices,
                family=bl.family,
                style=bl.style,
                state=bl.state,
                count=bl.count,
                label=shifted_bl_lbl,
                css_classes=bl.css_classes,
                html_id=bl.html_id,
            )
        )

    return ComputedLayout(
        spec=spec,
        width=width,
        height=height,
        origin_x=origin_x,
        origin_y=origin_y,
        grid_r=grid_r,
        text_scale=text_scale,
        zones=tuple(zones_out),
        stations=stations_out,
        threads=tuple(threads_out),
        bundle_labels=tuple(bundle_labels_out),
    )
