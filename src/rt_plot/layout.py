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
    compute_zone_geometry,
    fmt,
    hex_to_px,
    offset_polyline_endpoints,
    parse_length,
    pointy_hex_vertices,
    trim_polyline_to_hexes,
)
from rt_plot.model import MapSpec, Station, Thread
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


@dataclass(frozen=True)
class StationLayout:
    """Canvas-positioned station hex, optional badge, and label."""

    station: Station
    cx: float
    cy: float
    inner_r: float
    outer_r: float
    badge_rect: tuple[float, float, float, float] | None
    label: LabelLayout | None


@dataclass(frozen=True)
class ChevronLayout:
    """A directional chevron along a straight thread span."""

    cx: float
    cy: float
    angle_deg: float
    scale: float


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


@dataclass(frozen=True)
class ZoneLayout:
    """Canvas-positioned L0 monochrome honeycomb or rectangular zone."""

    spec: dict[str, Any]
    shape: str
    points: tuple[Point, ...]
    bounds: tuple[float, float, float, float] | None
    label: LabelLayout | None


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


def _shift_label(lbl: LabelLayout | None, dx: float, dy: float) -> LabelLayout | None:
    if lbl is None:
        return None
    nx, ny = lbl.x + dx, lbl.y + dy
    xf = f"rotate({fmt(lbl.angle_deg)}, {fmt(nx)}, {fmt(ny)})" if abs(lbl.angle_deg) > 0.5 else ""
    return LabelLayout(
        text=lbl.text,
        x=nx,
        y=ny,
        anchor=lbl.anchor,
        angle_deg=lbl.angle_deg,
        transform=xf,
        line_height=lbl.line_height,
        obb=_shift_obb(lbl.obb, dx, dy),
    )


def compute_layout(spec: MapSpec, tokens: Tokens) -> ComputedLayout:
    """Compute all coordinates, paths, chevrons, label OBBs, and canvas dimensions."""
    grid_cfg = tokens.grid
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

        badge_rect: tuple[float, float, float, float] | None = None
        if st.badge:
            bx = px + inner_r * 0.78
            by = py - inner_r * 0.78
            bw = max(16.0, 6.5 * len(st.badge) + 6.0)
            badge_rect = (bx - 0.5 * bw, by - 7.0, bw, 14.0)
            full_xs.extend((bx - 0.5 * bw, bx + 0.5 * bw))
            full_ys.extend((by - 7.0, by + 7.0))
        grid_badges[nid] = badge_rect

        lbl_layout: LabelLayout | None = None
        if st.label:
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

            obb = _estimate_label_obb(
                st.label, lx, ly, anchor, 0.0, char_w=uri_char_w, line_height=uri_line_h
            )
            lbl_layout = LabelLayout(
                text=st.label,
                x=lx,
                y=ly,
                anchor=anchor,
                angle_deg=0.0,
                transform="",
                line_height=uri_line_h,
                obb=obb,
            )
            for cx_o, cy_o in obb.corners():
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
        z_lbl: LabelLayout | None = None
        if zlabel:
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
                    default_off = (11.0 if lside == "outside" else 13.0) * text_scale
                    loff = (
                        parse_length(zn["label_offset"], dx_cell)
                        if "label_offset" in zn
                        else default_off
                    )
                    lx += sign * nx * loff + float(zn.get("label_dx", 0.0))
                    ly += sign * ny * loff + float(zn.get("label_dy", 0.0))
                    ang = math.degrees(math.atan2(ty, tx))
                    if ang > 90.0:
                        ang -= 180.0
                    elif ang <= -90.0:
                        ang += 180.0
                    anc = str(zn.get("label_anchor", "middle"))
                    obb = _estimate_label_obb(
                        zlabel, lx, ly, anc, ang, char_w=zone_char_w, line_height=zone_line_h
                    )
                    z_lbl = LabelLayout(
                        text=zlabel,
                        x=lx,
                        y=ly,
                        anchor=anc,
                        angle_deg=ang if abs(ang) > 0.5 else 0.0,
                        transform="",
                        line_height=zone_line_h,
                        obb=obb,
                    )
            else:
                x0, y0, zw, zh = zg["bounds"]
                lpos = zn.get("label_pos", "BL")
                lx = x0 + 12.0 if "L" in lpos else x0 + zw - 12.0
                ly = y0 + 15.0 if "T" in lpos else y0 + zh - 12.0
                anc = "start" if "L" in lpos else "end"
                obb = _estimate_label_obb(
                    zlabel, lx, ly, anc, 0.0, char_w=zone_char_w, line_height=zone_line_h
                )
                z_lbl = LabelLayout(
                    text=zlabel,
                    x=lx,
                    y=ly,
                    anchor=anc,
                    angle_deg=0.0,
                    transform="",
                    line_height=zone_line_h,
                    obb=obb,
                )
        if z_lbl is not None:
            for cx_o, cy_o in z_lbl.obb.corners():
                full_xs.append(cx_o)
                full_ys.append(cy_o)
        grid_zone_labels.append(z_lbl)

    # 3. Grid-space threads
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
        st_cfg = tokens.styles.get(th.style, tokens.styles["declared"])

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

        th_lbl: LabelLayout | None = None
        if th.label and spans:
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
                ang = math.degrees(math.atan2(ty, tx))
                if ang > 90.0:
                    ang -= 180.0
                elif ang <= -90.0:
                    ang += 180.0
                if abs(ang) <= 1.0:
                    ang = 0.0
            elif th.label_anchor is None:
                if th.label_side == "left":
                    anchor = "end"
                elif th.label_side == "right":
                    anchor = "start"

            obb = _estimate_label_obb(
                th.label, lx, ly, anchor, ang, char_w=rel_char_w, line_height=rel_line_h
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
            )
            for cx_o, cy_o in obb.corners():
                full_xs.append(cx_o)
                full_ys.append(cy_o)

        raw_thread_data.append(
            {
                "thread": th,
                "raw_pts": tuple(raw_pts),
                "trimmed": trimmed,
                "spans": spans,
                "chevrons": chevrons,
                "label": th_lbl,
            }
        )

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
    for zg, z_lbl in zip(zone_geoms, grid_zone_labels):
        cpts = tuple(shift_pt(p) for p in zg["points"])
        bounds = None
        if zg["shape"] == "rect":
            x0, y0, zw, zh = zg["bounds"]
            sx, sy = shift_pt((x0, y0))
            bounds = (sx, sy, zw, zh)
        zones_out.append(
            ZoneLayout(
                spec=zg["spec"],
                shape=zg["shape"],
                points=cpts,
                bounds=bounds,
                label=_shift_label(z_lbl, origin_x, origin_y),
            )
        )

    stations_out: dict[str, StationLayout] = {}
    for nid, st in spec.stations.items():
        cx, cy = shift_pt(grid_station_pos[nid])
        brect = grid_badges[nid]
        shifted_brect = (
            (brect[0] + origin_x, brect[1] + origin_y, brect[2], brect[3]) if brect is not None else None
        )
        stations_out[nid] = StationLayout(
            station=st,
            cx=cx,
            cy=cy,
            inner_r=grid_station_inner_r[nid],
            outer_r=grid_station_outer_r[nid],
            badge_rect=shifted_brect,
            label=_shift_label(grid_station_labels[nid], origin_x, origin_y),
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
    )
