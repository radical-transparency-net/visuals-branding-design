"""Self-contained 60-degree tullegrond lattice, zone, and crossing geometry."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Any, Callable

Point = tuple[float, float]

HEX_DIRS: list[tuple[str, Point]] = [
    ("E", (1.0, 0.0)),
    ("SE", (0.5, math.sqrt(3) / 2.0)),
    ("SW", (-0.5, math.sqrt(3) / 2.0)),
    ("W", (-1.0, 0.0)),
    ("NW", (-0.5, -math.sqrt(3) / 2.0)),
    ("NE", (0.5, -math.sqrt(3) / 2.0)),
]
HEX_NORMALS: dict[str, Point] = dict(HEX_DIRS)
ALLOWED_BEARINGS_DEG: tuple[float, ...] = (-180.0, -120.0, -90.0, -60.0, 0.0, 60.0, 90.0, 120.0, 180.0)


def fmt(v: float) -> str:
    """Format float compactly for SVG attributes without trailing zeros or `-0`."""
    s = f"{v:.2f}"
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return "0" if s == "-0" else s


def sd_segment(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    """Unsigned Euclidean distance from point `(px, py)` to segment `(a, b)`."""
    pax = px - ax
    pay = py - ay
    bax = bx - ax
    bay = by - ay
    denom = bax * bax + bay * bay
    h = max(0.0, min(1.0, (pax * bax + pay * bay) / denom)) if denom > 0 else 0.0
    return math.hypot(pax - bax * h, pay - bay * h)


def point_in_poly(x: float, y: float, poly: list[Point]) -> bool:
    """Ray-casting point-in-polygon predicate."""
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def sd_poly(x: float, y: float, poly: list[Point]) -> float:
    """Signed distance to closed polygon boundary (negative inside, positive outside)."""
    n = len(poly)
    min_d2 = float("inf")
    for i in range(n):
        ax, ay = poly[i]
        bx, by = poly[(i + 1) % n]
        d = sd_segment(x, y, ax, ay, bx, by)
        if d * d < min_d2:
            min_d2 = d * d
    d = math.sqrt(min_d2)
    return -d if point_in_poly(x, y, poly) else d


def bisect_boundary(
    p_in: Point,
    p_out: Point,
    fn: Callable[[float, float], float],
    target: float = 0.0,
    iters: int = 16,
) -> Point:
    """Binary-search segment `(p_in, p_out)` for the zero-crossing of `fn(x, y) - target`."""
    lo_x, lo_y = p_in
    hi_x, hi_y = p_out
    v_lo = fn(lo_x, lo_y) - target
    for _ in range(iters):
        mx, my = 0.5 * (lo_x + hi_x), 0.5 * (lo_y + hi_y)
        v_m = fn(mx, my) - target
        if (v_lo <= 0 and v_m <= 0) or (v_lo >= 0 and v_m >= 0):
            lo_x, lo_y, v_lo = mx, my, v_m
        else:
            hi_x, hi_y = mx, my
    return (0.5 * (lo_x + hi_x), 0.5 * (lo_y + hi_y))


def pointy_hex_vertices(cx: float, cy: float, r: float) -> list[Point]:
    """Return the 6 vertices of a pointy-top hexagon centered at `(cx, cy)`."""
    return [
        (
            cx + r * math.cos(math.radians(30 + 60 * k)),
            cy + r * math.sin(math.radians(30 + 60 * k)),
        )
        for k in range(6)
    ]


def hex_to_px(col: float, row: float, grid_r: float) -> Point:
    """Convert odd-r pointy-top lattice `(col, row)` coordinates to pixels."""
    dx = math.sqrt(3) * grid_r
    dy = 1.5 * grid_r
    r_int = int(round(row))
    if abs(row - r_int) < 1e-6:
        row_shift = 0.5 if (r_int % 2 != 0) else 0.0
    else:
        r0 = math.floor(row)
        t = row - r0
        s0 = 0.5 if (r0 % 2 != 0) else 0.0
        s1 = 0.5 if ((r0 + 1) % 2 != 0) else 0.0
        row_shift = s0 + t * (s1 - s0)
    return ((col + row_shift) * dx, row * dy)


_COMPASS_STEP_RE = re.compile(r"^\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))?\s*(NE|SE|NW|SW|N|S|E|W)\s*$", re.IGNORECASE)
_LANE_FRAC_RE = re.compile(r"^\s*(\d+)\s*/\s*(\d+)\s*$")


def parse_length(val: int | float | str, dx: float) -> float:
    """Parse CSS-like length (`38px`, `1dx`, or bare cell units) into SVG px."""
    if isinstance(val, (int, float)):
        return float(val) * dx
    s = str(val).strip().lower()
    if s.endswith("px"):
        return float(s[:-2].strip())
    if s.endswith("dx"):
        return float(s[:-2].strip()) * dx
    try:
        return float(s) * dx
    except ValueError as exc:
        raise ValueError(f"Invalid length value {val!r}; expected number, '<n>px', or '<n>dx'.") from exc


def slot_offsets(n: int) -> list[float]:
    """Return symmetric lane-step multiples for `n` parallel tracks (`1..n`)."""
    if n <= 1:
        return [0.0]
    step = 1.8 if n == 2 else (0.75 if n == 3 else 0.7)
    mid = (n + 1) / 2.0
    return [round((k - mid) * step, 4) for k in range(1, n + 1)]


def parse_lane_spec(raw: str | int | float) -> float:
    """Parse `k/N` slot notation (1-based) or a numeric lane-step multiple."""
    if isinstance(raw, str):
        m = _LANE_FRAC_RE.match(raw)
        if m:
            k = int(m.group(1))
            n = int(m.group(2))
            if n < 1 or k < 1 or k > n:
                raise ValueError(f"Invalid lane slot {raw!r}; expected 1 <= k <= N.")
            return slot_offsets(n)[k - 1]
    return float(raw)


def parse_lane_endpoints(raw: Any) -> tuple[float, float]:
    """Parse `lane` shorthand or `{at-start, at-end}` dict into `(start, end)` offsets."""
    if raw is None:
        return (0.0, 0.0)
    if isinstance(raw, dict):
        unknown = set(raw.keys()) - {"at-start", "at-end"}
        if unknown:
            raise ValueError(f"Unknown lane key(s) {sorted(unknown)!r}; expected 'at-start' and/or 'at-end'.")
        start = 0.0 if raw.get("at-start") is None else parse_lane_spec(raw["at-start"])
        end = 0.0 if raw.get("at-end") is None else parse_lane_spec(raw["at-end"])
        return (start, end)
    val = parse_lane_spec(raw)
    return (val, val)


def _step_diag_one(col: float, row: float, direction: str) -> tuple[float, float]:
    is_odd = (int(round(row)) % 2) != 0
    if direction == "NE":
        return (col + (1.0 if is_odd else 0.0), row - 1.0)
    if direction == "SE":
        return (col + (1.0 if is_odd else 0.0), row + 1.0)
    if direction == "NW":
        return (col + (0.0 if is_odd else -1.0), row - 1.0)
    if direction == "SW":
        return (col + (0.0 if is_odd else -1.0), row + 1.0)
    raise ValueError(f"Unknown diagonal direction {direction!r}")


_OPPOSITE_DIR = {"N": "S", "S": "N", "E": "W", "W": "E", "NE": "SW", "SW": "NE", "NW": "SE", "SE": "NW"}


def parse_compass_step(token: str) -> tuple[str, float] | None:
    """Parse `'4NE'` or `'E'` into `(direction, count)`, or None if not a compass step."""
    m = _COMPASS_STEP_RE.match(token)
    if not m:
        return None
    count = float(m.group(1)) if m.group(1) is not None else 1.0
    return (m.group(2).upper(), count)


def step_compass(col: float, row: float, direction: str, steps: float) -> tuple[float, float]:
    """Advance `(col, row)` along odd-r lattice compass direction by `steps`."""
    d = direction.upper()
    if steps < 0:
        d = _OPPOSITE_DIR[d]
        steps = -steps
    if d == "E":
        return (col + steps, row)
    if d == "W":
        return (col - steps, row)
    if d == "N":
        return (col, row - 2.0 * steps)
    if d == "S":
        return (col, row + 2.0 * steps)

    whole = int(math.floor(steps + 1e-9))
    frac = max(0.0, steps - whole)
    c, r = col, row
    for _ in range(whole):
        c, r = _step_diag_one(c, r, d)
    if frac > 1e-6:
        nc, nr = _step_diag_one(c, r, d)
        c = c + frac * (nc - c)
        r = r + frac * (nr - r)
    return (c, r)


def _line_intersect(p1: Point, p2: Point, p3: Point, p4: Point) -> Point | None:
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


def offset_polyline_endpoints(
    pts: list[Point], off_start: float, off_end: float
) -> tuple[list[Point], int | None]:
    """Offset a polyline perpendicularly, supporting split `(off_start, off_end)` lanes on the lattice."""
    if len(pts) < 2 or (abs(off_start) < 1e-6 and abs(off_end) < 1e-6):
        return (list(pts), None)

    if abs(off_start - off_end) < 1e-6:
        offset = off_start
        shifted_segs: list[tuple[Point, Point]] = []
        for i in range(len(pts) - 1):
            ax, ay = pts[i]
            bx, by = pts[i + 1]
            dx, dy = bx - ax, by - ay
            seg_len = math.hypot(dx, dy) or 1.0
            nx, ny = -dy / seg_len, dx / seg_len
            shifted_segs.append(((ax + nx * offset, ay + ny * offset), (bx + nx * offset, by + ny * offset)))

        out: list[Point] = [shifted_segs[0][0]]
        for i in range(len(shifted_segs) - 1):
            s1, s2 = shifted_segs[i], shifted_segs[i + 1]
            inter = _line_intersect(s1[0], s1[1], s2[0], s2[1])
            if inter is None or math.hypot(inter[0] - s1[1][0], inter[1] - s1[1][1]) > abs(offset) * 3.0:
                out.append((0.5 * (s1[1][0] + s2[0][0]), 0.5 * (s1[1][1] + s2[0][1])))
            else:
                out.append(inter)
        out.append(shifted_segs[-1][1])
        return (out, None)

    units: list[Point] = []
    for i in range(len(pts) - 1):
        dx = pts[i + 1][0] - pts[i][0]
        dy = pts[i + 1][1] - pts[i][1]
        seg_len = math.hypot(dx, dy) or 1.0
        units.append((dx / seg_len, dy / seg_len))

    non_collinear = [
        i
        for i in range(1, len(pts) - 1)
        if abs(units[i - 1][0] * units[i][1] - units[i - 1][1] * units[i][0]) > 1e-3
    ]

    if non_collinear:
        k_corner = non_collinear[-1] if abs(off_end) <= abs(off_start) else non_collinear[0]
        max_abs = max(abs(off_start), abs(off_end))
        shifted_segs = []
        for j in range(len(pts) - 1):
            ax, ay = pts[j]
            bx, by = pts[j + 1]
            tx, ty = units[j]
            nx, ny = -ty, tx
            off = off_start if j < k_corner else off_end
            shifted_segs.append(((ax + nx * off, ay + ny * off), (bx + nx * off, by + ny * off)))

        out = [shifted_segs[0][0]]
        for i in range(len(shifted_segs) - 1):
            s1, s2 = shifted_segs[i], shifted_segs[i + 1]
            inter = _line_intersect(s1[0], s1[1], s2[0], s2[1])
            if inter is None or math.hypot(inter[0] - s1[1][0], inter[1] - s1[1][1]) > max_abs * 4.0:
                out.append((0.5 * (s1[1][0] + s2[0][0]), 0.5 * (s1[1][1] + s2[0][1])))
            else:
                out.append(inter)
        out.append(shifted_segs[-1][1])
        return (out, None)

    # Collinear or single-segment path: insert a 60°/30° on-lattice jog transitioning off_start -> off_end.
    dx_all = pts[-1][0] - pts[0][0]
    dy_all = pts[-1][1] - pts[0][1]
    all_len = math.hypot(dx_all, dy_all) or 1.0
    tx, ty = dx_all / all_len, dy_all / all_len
    nx, ny = -ty, tx

    delta = off_end - off_start
    ang_mod = abs(math.degrees(math.atan2(ty, tx))) % 180.0
    slope_factor = math.sqrt(3.0) if abs(ang_mod - 90.0) < 5.0 else (1.0 / math.sqrt(3.0))
    run_forward = abs(delta) * slope_factor

    if len(pts) == 2:
        anchor = (0.5 * (pts[0][0] + pts[1][0]), 0.5 * (pts[0][1] + pts[1][1]))
        jog_seg_idx = 1
        half_len = 0.5 * math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])
        min_s, max_s = -0.8 * half_len, 0.8 * half_len
        s_start = -0.5 * run_forward
        s_end = 0.5 * run_forward
    else:
        k_idx = len(pts) - 2 if abs(off_end) <= abs(off_start) else 1
        anchor = pts[k_idx]
        jog_seg_idx = k_idx
        prev_len = math.hypot(pts[k_idx][0] - pts[k_idx - 1][0], pts[k_idx][1] - pts[k_idx - 1][1])
        next_len = math.hypot(pts[k_idx + 1][0] - pts[k_idx][0], pts[k_idx + 1][1] - pts[k_idx][1])
        min_s, max_s = -0.8 * prev_len, 0.8 * next_len
        s_sign = 1.0 if delta > 0 else -1.0
        if abs(off_end) <= abs(off_start):
            s_start = -s_sign * off_start * slope_factor
            s_end = s_start + run_forward
        else:
            s_end = s_sign * off_end * slope_factor
            s_start = s_end - run_forward

    span_max = max_s - min_s
    if run_forward > span_max and span_max > 1e-6:
        mid_s = 0.5 * (s_start + s_end)
        s_start = mid_s - 0.5 * span_max
        s_end = mid_s + 0.5 * span_max
    if s_start < min_s:
        shift = min_s - s_start
        s_start += shift
        s_end = min(max_s, s_end + shift)
    elif s_end > max_s:
        shift = s_end - max_s
        s_end -= shift
        s_start = max(min_s, s_start - shift)

    j1 = (anchor[0] + tx * s_start + nx * off_start, anchor[1] + ty * s_start + ny * off_start)
    j2 = (anchor[0] + tx * s_end + nx * off_end, anchor[1] + ty * s_end + ny * off_end)

    if len(pts) == 2:
        return (
            [
                (pts[0][0] + nx * off_start, pts[0][1] + ny * off_start),
                j1,
                j2,
                (pts[1][0] + nx * off_end, pts[1][1] + ny * off_end),
            ],
            jog_seg_idx,
        )

    out = [(p[0] + nx * off_start, p[1] + ny * off_start) for p in pts[:jog_seg_idx]]
    out.extend([j1, j2])
    out.extend([(p[0] + nx * off_end, p[1] + ny * off_end) for p in pts[jog_seg_idx + 1 :]])
    return (out, jog_seg_idx)


def offset_polyline(pts: list[Point], offset: float) -> list[Point]:
    """Offset a polyline perpendicularly using the right-hand SVG normal `(-ty, tx)`."""
    return offset_polyline_endpoints(pts, offset, offset)[0]


def trim_polyline_to_hexes(
    pts: list[Point],
    src_center: Point,
    src_r: float,
    tgt_center: Point,
    tgt_r: float,
) -> list[Point]:
    """Trim start/end segments of a polyline flush to source/target station hex rims."""
    if len(pts) < 2:
        return pts
    out = list(pts)

    src_poly = pointy_hex_vertices(src_center[0], src_center[1], src_r)
    if sd_poly(out[0][0], out[0][1], src_poly) < 0.0:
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

    cleaned = [out[0]]
    for p in out[1:]:
        if math.hypot(p[0] - cleaned[-1][0], p[1] - cleaned[-1][1]) > 0.8:
            cleaned.append(p)
    return cleaned if len(cleaned) >= 2 else out


def build_filleted_path(
    pts: list[Point],
    fillet_r: float,
) -> tuple[str, list[tuple[Point, Point]]]:
    """Build rounded-corner SVG path and return straight spans for chevrons & labels."""
    if len(pts) < 2:
        return ("", [])
    if len(pts) == 2:
        d = f"M {fmt(pts[0][0])} {fmt(pts[0][1])} L {fmt(pts[1][0])} {fmt(pts[1][1])}"
        return (d, [(pts[0], pts[1])])

    cmds = [f"M {fmt(pts[0][0])} {fmt(pts[0][1])}"]
    spans: list[tuple[Point, Point]] = []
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


def clip_half_planes(
    planes: list[tuple[str, Point, float]],
) -> tuple[list[Point], dict[str, tuple[Point, Point]]]:
    """Intersect 2D half-planes (`nx*x + ny*y <= d`) via Sutherland-Hodgman clipping."""
    big = 1e5
    poly: list[Point] = [(-big, -big), (big, -big), (big, big), (-big, big)]

    for _dname, (nx, ny), d in planes:
        if not poly:
            break
        out: list[Point] = []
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

    cleaned: list[Point] = []
    for p in poly:
        if not cleaned or math.hypot(p[0] - cleaned[-1][0], p[1] - cleaned[-1][1]) > 1e-3:
            cleaned.append(p)
    if len(cleaned) >= 2 and math.hypot(cleaned[0][0] - cleaned[-1][0], cleaned[0][1] - cleaned[-1][1]) <= 1e-3:
        cleaned.pop()

    edge_map: dict[str, tuple[Point, Point]] = {}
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
    node_pos: dict[str, Point],
    grid_r: float,
) -> dict[str, Any]:
    """Compute lattice-snapped honeycomb (`hex` / `hex_hull`) or rectangular zone geometry."""
    dx = math.sqrt(3) * grid_r
    half_dx = 0.5 * dx
    shape = zn.get("shape", "rect")

    if shape == "hex":
        c_col, c_row = zn["center"]
        cx, cy = hex_to_px(c_col, c_row, grid_r)
        radius_dx = parse_length(zn.get("radius", 2.0), dx) / dx
        expand = zn.get("expand", {})
        planes: list[tuple[str, Point, float]] = []
        for dname, (nx, ny) in HEX_DIRS:
            exp_dx = parse_length(expand.get(dname, 0.0), dx) / dx
            raw_d = (nx * cx + ny * cy) + (radius_dx + exp_dx) * dx
            snapped_d = math.ceil((raw_d - 1e-6) / half_dx) * half_dx
            planes.append((dname, (nx, ny), snapped_d))
        pts, edge_map = clip_half_planes(planes)
        return {"shape": "poly", "points": pts, "edge_map": edge_map, "spec": zn}

    if shape == "hex_hull":
        pts_in: list[Point] = [node_pos[nid] for nid in zn.get("nodes", [])]
        for cell in zn.get("cells", []):
            pts_in.append(hex_to_px(cell[0], cell[1], grid_r))
        if not pts_in:
            raise ValueError(f"hex_hull zone {zn.get('id')!r} requires `nodes` or `cells`")
        pad_dx = parse_length(zn.get("pad", 1.0), dx) / dx
        expand = zn.get("expand", {})
        planes = []
        for dname, (nx, ny) in HEX_DIRS:
            base = max(nx * px + ny * py for px, py in pts_in)
            exp_dx = parse_length(expand.get(dname, 0.0), dx) / dx
            raw_d = base + (pad_dx + exp_dx) * dx
            snapped_d = math.ceil((raw_d - 1e-6) / half_dx) * half_dx
            planes.append((dname, (nx, ny), snapped_d))
        pts, edge_map = clip_half_planes(planes)
        return {"shape": "poly", "points": pts, "edge_map": edge_map, "spec": zn}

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
# Validation Primitives (Lattice Bearing, Edge Crossing, Label OBB Collision)
# =============================================================================

@dataclass(frozen=True)
class OrientedBox:
    """2D oriented bounding box centered at `(cx, cy)` rotated by `angle_deg`."""

    cx: float
    cy: float
    half_w: float
    half_h: float
    angle_deg: float = 0.0

    def corners(self) -> list[Point]:
        rad = math.radians(self.angle_deg)
        ca, sa = math.cos(rad), math.sin(rad)
        out: list[Point] = []
        for sx, sy in ((-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)):
            lx, ly = sx * self.half_w, sy * self.half_h
            out.append((self.cx + lx * ca - ly * sa, self.cy + lx * sa + ly * ca))
        return out


def is_lattice_angle(dx: float, dy: float, tol_deg: float = 1.5) -> bool:
    """Return True if `(dx, dy)` aligns with `{0, ±60, ±90, ±120, 180}` degrees."""
    if math.hypot(dx, dy) < 1e-6:
        return True
    ang = math.degrees(math.atan2(dy, dx))
    return min(abs(ang - target) for target in ALLOWED_BEARINGS_DEG) <= tol_deg


def segments_intersect(
    a1: Point,
    a2: Point,
    b1: Point,
    b2: Point,
    endpoint_margin: float = 2.5,
) -> Point | None:
    """Detect interior 2D intersection or collinear overlap between segments `a` and `b`."""
    ax, ay = a2[0] - a1[0], a2[1] - a1[1]
    bx, by = b2[0] - b1[0], b2[1] - b1[1]
    la = math.hypot(ax, ay)
    lb = math.hypot(bx, by)
    if la < 1e-4 or lb < 1e-4:
        return None

    denom = ax * by - ay * bx
    rx, ry = b1[0] - a1[0], b1[1] - a1[1]

    if abs(denom) < 1e-5 * la * lb:
        # Parallel or collinear: check perpendicular separation and 1D overlap
        ux, uy = ax / la, ay / la
        perp = abs(rx * uy - ry * ux)
        if perp > 2.0:
            return None
        proj_b1 = rx * ux + ry * uy
        proj_b2 = (b2[0] - a1[0]) * ux + (b2[1] - a1[1]) * uy
        lo = max(0.0, min(proj_b1, proj_b2))
        hi = min(la, max(proj_b1, proj_b2))
        if hi - lo > endpoint_margin:
            mid = 0.5 * (lo + hi)
            return (a1[0] + ux * mid, a1[1] + uy * mid)
        return None

    t = (rx * by - ry * bx) / denom
    u = (rx * ay - ry * ax) / denom
    mt = min(0.45, endpoint_margin / la)
    mu = min(0.45, endpoint_margin / lb)
    if mt < t < 1.0 - mt and mu < u < 1.0 - mu:
        return (a1[0] + t * ax, a1[1] + t * ay)
    return None


def _to_obb_local(pt: Point, box: OrientedBox) -> Point:
    dx, dy = pt[0] - box.cx, pt[1] - box.cy
    rad = math.radians(-box.angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    return (dx * ca - dy * sa, dx * sa + dy * ca)


def segment_intersects_obb(a: Point, b: Point, box: OrientedBox, pad: float = 0.0) -> bool:
    """Exact Liang-Barsky test between segment `(a, b)` and an oriented bounding box."""
    p0 = _to_obb_local(a, box)
    p1 = _to_obb_local(b, box)
    hw = box.half_w + pad
    hh = box.half_h + pad
    dx = p1[0] - p0[0]
    dy = p1[1] - p0[1]

    t0, t1 = 0.0, 1.0
    for p, q in (
        (-dx, p0[0] + hw),
        (dx, hw - p0[0]),
        (-dy, p0[1] + hh),
        (dy, hh - p0[1]),
    ):
        if abs(p) < 1e-9:
            if q < 0.0:
                return False
        else:
            r = q / p
            if p < 0.0:
                if r > t1:
                    return False
                if r > t0:
                    t0 = r
            else:
                if r < t0:
                    return False
                if r < t1:
                    t1 = r
    return t0 <= t1


def circle_intersects_obb(cx: float, cy: float, r: float, box: OrientedBox, pad: float = 0.0) -> bool:
    """Return True if circle `(cx, cy, r)` overlaps an oriented bounding box."""
    lx, ly = _to_obb_local((cx, cy), box)
    hw = box.half_w + pad
    hh = box.half_h + pad
    qx = max(-hw, min(hw, lx))
    qy = max(-hh, min(hh, ly))
    return math.hypot(lx - qx, ly - qy) <= r


def obbs_intersect(box1: OrientedBox, box2: OrientedBox, pad: float = 0.0) -> bool:
    """Separating Axis Theorem (SAT) overlap test for two oriented bounding boxes."""
    c1 = OrientedBox(box1.cx, box1.cy, box1.half_w + pad, box1.half_h + pad, box1.angle_deg).corners()
    c2 = OrientedBox(box2.cx, box2.cy, box2.half_w + pad, box2.half_h + pad, box2.angle_deg).corners()
    axes: list[Point] = []
    for corners in (c1, c2):
        for i in range(2):
            ex = corners[i + 1][0] - corners[i][0]
            ey = corners[i + 1][1] - corners[i][1]
            elen = math.hypot(ex, ey) or 1.0
            axes.append((ex / elen, ey / elen))

    for ax, ay in axes:
        p1 = [pt[0] * ax + pt[1] * ay for pt in c1]
        p2 = [pt[0] * ax + pt[1] * ay for pt in c2]
        if max(p1) < min(p2) or max(p2) < min(p1):
            return False
    return True
