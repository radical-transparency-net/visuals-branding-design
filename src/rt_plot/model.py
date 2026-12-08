"""Typed map model (`rt-linkmap/v1`) and strict YAML parser with semantic defaults."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

from rt_plot.lattice import (
    Point,
    hex_to_px,
    parse_compass_step,
    parse_lane_endpoints,
    slot_offsets,
    step_compass,
)
from rt_plot.tokens import Tokens

_ALIGN_TO_ANCHOR = {"left": "start", "center": "middle", "right": "end"}


class _UniqueKeyLoader(yaml.SafeLoader):
    """YAML SafeLoader that rejects duplicate keys in any mapping."""


def _construct_unique_mapping(
    loader: _UniqueKeyLoader, node: yaml.MappingNode, deep: bool = False
) -> dict[Any, Any]:
    loader.flatten_mapping(node)
    mapping: dict[Any, Any] = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if key in mapping:
            line = key_node.start_mark.line + 1
            raise ValueError(f"Duplicate YAML key {key!r} at line {line}.")
        mapping[key] = loader.construct_object(value_node, deep=deep)
    return mapping


_UniqueKeyLoader.add_constructor(
    yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _construct_unique_mapping
)


@dataclass(frozen=True)
class LayoutConfig:
    """Optional diagram-level spacing, text scaling, and canvas margin."""

    spacing: float = 1.0
    text_scale: float = 1.0
    margin: tuple[str | float, str | float, str | float, str | float] = (
        "38px",
        "38px",
        "38px",
        "38px",
    )


@dataclass(frozen=True)
class Station:
    """A hexagonal resource station anchored on the odd-r tullegrond lattice."""

    id: str
    col: float
    row: float
    node_type: str
    style: str = "normal"  # "normal" | "hub" | "deprecated"
    badge: str | None = None
    label: str = ""
    label_pos: str | None = "N"
    label_offset_xy: tuple[str | float, str | float] | None = None
    label_nudge: tuple[str | float, str | float] = ("0px", "0px")
    label_anchor: str | None = None


@dataclass(frozen=True)
class Thread:
    """A directed transit thread connecting two stations."""

    index: int
    src: str
    tgt: str
    raw_type: str
    family: str
    style: str
    label: str
    params: str | None = None
    route: tuple[Point, ...] = ()
    lane: float = 0.0
    lane_end: float | None = None
    label_seg: int | None = None

    @property
    def resolved_lane_end(self) -> float:
        """Target-end lane offset (defaults to `lane` for uniform tracks)."""
        return self.lane if self.lane_end is None else self.lane_end
    label_at: float = 0.5
    label_side: str = "top"
    label_offset: str | float = "12.5px"
    label_rotate: bool = True
    label_anchor: str | None = None
    label_dx: float = 0.0
    label_dy: float = 0.0


@dataclass(frozen=True)
class Zone:
    """Optional monochrome honeycomb or rectangular L0 background panel."""

    id: str
    raw: dict[str, Any]


@dataclass(frozen=True)
class MapSpec:
    """Normalized declarative link-graph map specification."""

    id: str
    title: str
    schema: str = "rt-linkmap/v1"
    layout: LayoutConfig = field(default_factory=LayoutConfig)
    zones: tuple[Zone, ...] = ()
    stations: dict[str, Station] = field(default_factory=dict)
    threads: tuple[Thread, ...] = ()


def _parse_layout(raw: dict[str, Any]) -> LayoutConfig:
    lay = raw.get("layout") or {}
    spacing = float(lay.get("spacing", 1.0))
    text_scale = float(lay.get("text_scale", 1.0))
    m_raw = lay.get("margin", "38px")
    if isinstance(m_raw, dict):
        margin = (
            m_raw.get("top", "38px"),
            m_raw.get("right", "38px"),
            m_raw.get("bottom", "38px"),
            m_raw.get("left", "38px"),
        )
    else:
        margin = (m_raw, m_raw, m_raw, m_raw)
    return LayoutConfig(spacing=spacing, text_scale=text_scale, margin=margin)


def _parse_station(nid: str, nd: dict[str, Any]) -> Station:
    at = nd["at"]
    col, row = float(at[0]), float(at[1])

    raw_type = str(nd["type"]).strip()
    style = str(nd.get("style", "")).strip() or "normal"
    if raw_type.endswith("+"):
        node_type = raw_type[:-1]
        if "style" not in nd:
            style = "hub"
    elif raw_type.endswith("-"):
        node_type = raw_type[:-1]
        if "style" not in nd:
            style = "deprecated"
    else:
        node_type = raw_type

    badge_raw = nd.get("badge")
    badge = str(badge_raw) if badge_raw is not None else None

    lbl_raw = nd.get("label")
    label = ""
    label_pos: str | None = "N"
    label_offset_xy: tuple[str | float, str | float] | None = None
    label_nudge: tuple[str | float, str | float] = ("0px", "0px")
    label_anchor: str | None = None

    if isinstance(lbl_raw, str):
        label = lbl_raw
    elif isinstance(lbl_raw, dict):
        label = str(lbl_raw.get("text", ""))
        pos = lbl_raw.get("pos", "N")
        if isinstance(pos, str):
            label_pos = pos
        elif isinstance(pos, (list, tuple)):
            if len(pos) == 2:
                label_pos = None
                label_offset_xy = (pos[0], pos[1])
            elif len(pos) == 3:
                label_pos = str(pos[0])
                label_nudge = (pos[1], pos[2])
            else:
                raise ValueError(f"Station {nid!r} label.pos list must have 2 or 3 items, got {pos!r}.")
        align = lbl_raw.get("align")
        if align is not None:
            if align not in _ALIGN_TO_ANCHOR:
                raise ValueError(f"Station {nid!r} has invalid align {align!r}.")
            label_anchor = _ALIGN_TO_ANCHOR[align]

    return Station(
        id=nid,
        col=col,
        row=row,
        node_type=node_type,
        style=style,
        badge=badge,
        label=label,
        label_pos=label_pos,
        label_offset_xy=label_offset_xy,
        label_nudge=label_nudge,
        label_anchor=label_anchor,
    )


def _resolve_edge_semantics(
    raw_type: str, params: str | None, explicit_style: str | None, explicit_family: str | None, tokens: Tokens
) -> tuple[str, str, str]:
    """Return `(family, style, default_label)` for an edge `type` string."""
    s = raw_type.strip()
    suffix_style: str | None = None
    if s.endswith("?"):
        suffix_style = "inferred"
        s = s[:-1].strip()
    elif s.endswith("-"):
        suffix_style = "deprecated"
        s = s[:-1].strip()

    if "/" in s:
        cat, sub = s.split("/", 1)
    else:
        cat, sub = s, ""

    if cat == "rel":
        norm_rel = "".join(sub.split())
        family = explicit_family or tokens.resolve_family(norm_rel)
        default_style = tokens.default_style(family)
        default_label = f"rel={sub};\n{params}" if params else f"rel={sub}"
    elif cat == "redirect":
        family = explicit_family or "transport"
        default_style = "transport"
        default_label = f"HTTP {sub} Location: ..." if sub else "HTTP Location: ..."
    elif cat == "robots":
        family = explicit_family or "transport"
        default_style = "transport"
        if sub == "derived":
            default_label = "derived /robots.txt"
        elif sub == "sitemap":
            default_label = "Sitemap:"
        else:
            default_label = ""
    elif cat == "sitemap":
        family = explicit_family or "transport"
        default_style = "transport"
        default_label = "<loc>" if sub == "loc" else sub
    elif cat == "rs":
        family = explicit_family or "discovery"
        default_style = "declared"
        default_label = 'rs:ln rel="*"' if sub == "ln" else f"rs:{sub}"
    else:
        raise ValueError(f"Unknown edge type category in {raw_type!r}; expected rel/..., redirect/..., robots/..., sitemap/..., or rs/ln.")

    style = explicit_style or suffix_style or default_style
    if style == "deprecated" and explicit_family is None:
        family = "deprecated"
    return (family, style, default_label)


def _auto_pair_side(sa: Point, sb: Point) -> str:
    dx = sb[0] - sa[0]
    dy = sb[1] - sa[1]
    if abs(dx) >= abs(dy):
        return "top" if dx >= 0 else "bottom"
    return "right" if dy >= 0 else "left"


def _unit(a: Point, b: Point) -> Point | None:
    dx, dy = b[0] - a[0], b[1] - a[1]
    d = math.hypot(dx, dy)
    return (dx / d, dy / d) if d > 1e-6 else None


def _bundle_corridors(
    edge_records: list[dict[str, Any]],
    stations: dict[str, Station],
    eff_grid_r: float,
) -> None:
    """Assign automatic lanes to opposite pairs and shared collinear corridors."""
    # 1. Opposite bidirectional pairs (A->B and B->A with matching reversed route)
    paired: set[int] = set()
    for i, r_i in enumerate(edge_records):
        if i in paired or r_i["explicit_lane"] is not None:
            continue
        for j in range(i + 1, len(edge_records)):
            r_j = edge_records[j]
            if j in paired or r_j["explicit_lane"] is not None:
                continue
            if (
                r_i["src"] == r_j["tgt"]
                and r_i["tgt"] == r_j["src"]
                and r_i["route"] == tuple(reversed(r_j["route"]))
            ):
                paired.add(i)
                paired.add(j)
                r_i["lane"] = -0.9
                r_i["lane_end"] = -0.9
                r_j["lane"] = -0.9
                r_j["lane_end"] = -0.9
                for rec in (r_i, r_j):
                    if rec["explicit_side"] is None:
                        pts = rec["grid_pts"]
                        seg_i = rec["label_seg"] if rec["label_seg"] is not None else 0
                        seg_i = min(seg_i, len(pts) - 2)
                        rec["label_side"] = _auto_pair_side(pts[seg_i], pts[seg_i + 1])
                break

    # 2. Shared-prefix fan-out corridors (same src, same first unit vector)
    prefix_groups: dict[tuple[str, int, int], list[int]] = {}
    for idx, rec in enumerate(edge_records):
        if idx in paired or rec["explicit_lane"] is not None or len(rec["grid_pts"]) < 2:
            continue
        u = _unit(rec["grid_pts"][0], rec["grid_pts"][1])
        if u is None:
            continue
        key = (rec["src"], int(round(u[0] * 100)), int(round(u[1] * 100)))
        prefix_groups.setdefault(key, []).append(idx)

    bundled: set[int] = set()
    for idxs in prefix_groups.values():
        if len(idxs) < 2:
            continue
        pts0 = edge_records[idxs[0]]["grid_pts"]
        u = _unit(pts0[0], pts0[1])
        assert u is not None
        n = (-u[1], u[0])
        branch_sides: list[float] = []
        lengths: list[tuple[float, int]] = []
        for idx in idxs:
            pts = edge_records[idx]["grid_pts"]
            seg_len = math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])
            lengths.append((seg_len, idx))
            if len(pts) >= 3:
                v_next = _unit(pts[1], pts[2])
                if v_next is not None:
                    dot = v_next[0] * n[0] + v_next[1] * n[1]
                    if abs(dot) > 1e-3:
                        branch_sides.append(dot)
        if not branch_sides:
            continue
        side_sign = 1.0 if sum(branch_sides) > 0 else -1.0
        lengths.sort(key=lambda item: item[0], reverse=(side_sign > 0))
        slots = slot_offsets(len(lengths))
        for (_, idx), slot in zip(lengths, slots):
            edge_records[idx]["lane"] = slot
            edge_records[idx]["lane_end"] = slot
            bundled.add(idx)

    # 3. Shared-suffix merge corridors (same tgt, same final unit vector)
    suffix_groups: dict[tuple[str, int, int], list[int]] = {}
    for idx, rec in enumerate(edge_records):
        if idx in paired or idx in bundled or rec["explicit_lane"] is not None or len(rec["grid_pts"]) < 2:
            continue
        pts = rec["grid_pts"]
        u = _unit(pts[-2], pts[-1])
        if u is None:
            continue
        key = (rec["tgt"], int(round(u[0] * 100)), int(round(u[1] * 100)))
        suffix_groups.setdefault(key, []).append(idx)

    for idxs in suffix_groups.values():
        if len(idxs) < 2:
            continue
        pts0 = edge_records[idxs[0]]["grid_pts"]
        u = _unit(pts0[-2], pts0[-1])
        assert u is not None
        n = (-u[1], u[0])
        branch_sides = []
        lengths = []
        for idx in idxs:
            pts = edge_records[idx]["grid_pts"]
            seg_len = math.hypot(pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1])
            lengths.append((seg_len, idx))
            if len(pts) >= 3:
                v_prev = _unit(pts[-3], pts[-2])
                if v_prev is not None:
                    dot = (-v_prev[0]) * n[0] + (-v_prev[1]) * n[1]
                    if abs(dot) > 1e-3:
                        branch_sides.append(dot)
        if not branch_sides:
            continue
        side_sign = 1.0 if sum(branch_sides) > 0 else -1.0
        lengths.sort(key=lambda item: item[0], reverse=(side_sign > 0))
        slots = slot_offsets(len(lengths))
        for (_, idx), slot in zip(lengths, slots):
            edge_records[idx]["lane"] = slot
            edge_records[idx]["lane_end"] = slot


def parse_map_dict(raw: dict[str, Any], tokens: Tokens) -> MapSpec:
    """Parse and normalize a raw `rt-linkmap/v1` YAML mapping into a `MapSpec`."""
    layout = _parse_layout(raw)
    eff_grid_r = tokens.grid.r * layout.spacing

    stations: dict[str, Station] = {
        str(nid): _parse_station(str(nid), nd) for nid, nd in (raw.get("nodes") or {}).items()
    }

    zones: list[Zone] = []
    for zid, zspec in (raw.get("zones") or {}).items():
        zraw = dict(zspec)
        zraw["id"] = str(zid)
        lbl = zraw.get("label")
        if isinstance(lbl, dict):
            zraw["label"] = str(lbl.get("text", ""))
            if "edge" in lbl:
                zraw["label_edge"] = lbl["edge"]
            if "side" in lbl:
                zraw["label_side"] = lbl["side"]
            if "at" in lbl:
                zraw["label_t"] = lbl["at"]
            if "offset" in lbl:
                zraw["label_offset"] = lbl["offset"]
            if "align" in lbl and lbl["align"] in _ALIGN_TO_ANCHOR:
                zraw["label_anchor"] = _ALIGN_TO_ANCHOR[lbl["align"]]
        zones.append(Zone(id=str(zid), raw=zraw))

    edge_records: list[dict[str, Any]] = []
    for key, val in (raw.get("edges") or {}).items():
        if "->" not in str(key):
            raise ValueError(f"Edge key {key!r} must have form '<from>-><to>'.")
        src, tgt = [part.strip() for part in str(key).split("->", 1)]
        items = val if isinstance(val, list) else [val]

        for item in items:
            ed: dict[str, Any] = {"type": item} if isinstance(item, str) else dict(item)
            raw_type = str(ed["type"])
            params = str(ed["params"]) if ed.get("params") is not None else None
            explicit_style = str(ed["style"]) if "style" in ed else None
            explicit_family = str(ed["family"]) if "family" in ed else None
            family, style, default_label = _resolve_edge_semantics(
                raw_type, params, explicit_style, explicit_family, tokens
            )

            # Resolve route steps (compass steps, [col, row], inline '$')
            route_pts: list[Point] = []
            inline_seg: int | None = None
            if src in stations:
                cur_c, cur_r = stations[src].col, stations[src].row
            else:
                cur_c, cur_r = 0.0, 0.0

            for step in ed.get("route", []):
                if step == "$":
                    inline_seg = len(route_pts)
                    continue
                if isinstance(step, str):
                    parsed = parse_compass_step(step)
                    if parsed is None:
                        raise ValueError(f"Invalid route step {step!r} on edge {key!r}.")
                    cur_c, cur_r = step_compass(cur_c, cur_r, parsed[0], parsed[1])
                    route_pts.append((cur_c, cur_r))
                elif isinstance(step, (list, tuple)) and len(step) == 2:
                    cur_c, cur_r = float(step[0]), float(step[1])
                    route_pts.append((cur_c, cur_r))
                else:
                    raise ValueError(f"Invalid route step {step!r} on edge {key!r}.")

            # Parse label (absent -> default; ""/false -> empty; str -> text; dict -> struct)
            lbl_raw = ed.get("label")
            label = default_label
            label_seg = inline_seg
            label_at = 0.5
            explicit_side: str | None = None
            label_offset: str | float = "12.5px"
            label_rotate = True
            label_anchor: str | None = None
            label_dx = 0.0
            label_dy = 0.0

            if "label" in ed:
                if lbl_raw is False or lbl_raw == "":
                    label = ""
                elif isinstance(lbl_raw, str):
                    label = lbl_raw
                elif isinstance(lbl_raw, dict):
                    if "text" in lbl_raw:
                        label = "" if lbl_raw["text"] is False else str(lbl_raw["text"])
                    if "seg" in lbl_raw:
                        label_seg = int(lbl_raw["seg"])
                    if "at" in lbl_raw:
                        label_at = float(lbl_raw["at"])
                    if "side" in lbl_raw:
                        explicit_side = str(lbl_raw["side"])
                    if "offset" in lbl_raw:
                        label_offset = lbl_raw["offset"]
                    if "rotate" in lbl_raw:
                        label_rotate = bool(lbl_raw["rotate"])
                    if "align" in lbl_raw:
                        al = lbl_raw["align"]
                        if al not in _ALIGN_TO_ANCHOR:
                            raise ValueError(f"Edge {key!r} has invalid label.align {al!r}.")
                        label_anchor = _ALIGN_TO_ANCHOR[al]
                    label_dx = float(lbl_raw.get("dx", 0.0))
                    label_dy = float(lbl_raw.get("dy", 0.0))

            if "lane" in ed and ed["lane"] is not None:
                lane_start, lane_end = parse_lane_endpoints(ed["lane"])
                explicit_lane: tuple[float, float] | None = (lane_start, lane_end)
            else:
                explicit_lane = None
                lane_start = 0.0
                lane_end = 0.0

            if src in stations and tgt in stations:
                grid_pts = [
                    hex_to_px(stations[src].col, stations[src].row, eff_grid_r),
                    *[hex_to_px(c, r, eff_grid_r) for c, r in route_pts],
                    hex_to_px(stations[tgt].col, stations[tgt].row, eff_grid_r),
                ]
            else:
                grid_pts = []

            edge_records.append(
                {
                    "src": src,
                    "tgt": tgt,
                    "raw_type": raw_type,
                    "family": family,
                    "style": style,
                    "label": label,
                    "params": params,
                    "route": tuple(route_pts),
                    "explicit_lane": explicit_lane,
                    "lane": lane_start,
                    "lane_end": lane_end,
                    "label_seg": label_seg,
                    "label_at": label_at,
                    "explicit_side": explicit_side,
                    "label_side": explicit_side or "top",
                    "label_offset": label_offset,
                    "label_rotate": label_rotate,
                    "label_anchor": label_anchor,
                    "label_dx": label_dx,
                    "label_dy": label_dy,
                    "grid_pts": grid_pts,
                }
            )

    _bundle_corridors(edge_records, stations, eff_grid_r)

    threads = tuple(
        Thread(
            index=idx,
            src=rec["src"],
            tgt=rec["tgt"],
            raw_type=rec["raw_type"],
            family=rec["family"],
            style=rec["style"],
            label=rec["label"],
            params=rec["params"],
            route=rec["route"],
            lane=rec["lane"],
            lane_end=rec["lane_end"],
            label_seg=rec["label_seg"],
            label_at=rec["label_at"],
            label_side=rec["label_side"],
            label_offset=rec["label_offset"],
            label_rotate=rec["label_rotate"],
            label_anchor=rec["label_anchor"],
            label_dx=rec["label_dx"],
            label_dy=rec["label_dy"],
        )
        for idx, rec in enumerate(edge_records)
    )

    return MapSpec(
        id=str(raw["id"]),
        title=str(raw["title"]),
        schema=str(raw.get("schema", "rt-linkmap/v1")),
        layout=layout,
        zones=tuple(zones),
        stations=stations,
        threads=threads,
    )


def load_map(yaml_path: Path, tokens: Tokens) -> MapSpec:
    """Load and normalize a `*.map.yaml` file into a `MapSpec` using strict unique-key parsing."""
    raw = yaml.load(yaml_path.read_text(encoding="utf-8"), Loader=_UniqueKeyLoader)
    if not isinstance(raw, dict):
        raise ValueError(f"Expected mapping at root of {yaml_path}")
    return parse_map_dict(raw, tokens)
