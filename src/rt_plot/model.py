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
from rt_plot.tokens import Tokens, merge_tokens

_ALIGN_TO_ANCHOR = {"left": "start", "center": "middle", "right": "end"}
_LEGACY_BADGE_POS = {"CORNER": "NE", "TOP": "N"}
_LEGACY_ZONE_POS = {"TL": "NW", "TR": "NE", "BL": "SW", "BR": "SE"}
_OPPOSITE_DIR = {"N": "S", "S": "N", "E": "W", "W": "E", "NE": "SW", "SW": "NE", "NW": "SE", "SE": "NW"}


def normalize_label_style(val: str) -> str:
    """Normalize legacy `'halo'` label style alias to `'normal'`."""
    s = val.strip().lower()
    if s == "halo":
        return "normal"
    return s


def _normalize_compass_pos(raw: Any, legacy_map: dict[str, str] | None = None) -> str:
    s = str(raw).strip().upper()
    if legacy_map and s in legacy_map:
        return legacy_map[s]
    return s


def _parse_css_classes(raw: Any) -> tuple[str, ...]:
    if raw is None:
        return ()
    tokens: list[str] = []
    if isinstance(raw, str):
        tokens.extend(raw.split())
    elif isinstance(raw, (list, tuple)):
        for item in raw:
            if item is not None:
                tokens.extend(str(item).split())
    seen: set[str] = set()
    out: list[str] = []
    for tok in tokens:
        if tok and tok not in seen:
            seen.add(tok)
            out.append(tok)
    return tuple(out)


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
    """Optional diagram-level spacing, text scaling, canvas margin, and label defaults."""

    spacing: float = 1.0
    text_scale: float = 1.0
    margin: tuple[str | float, str | float, str | float, str | float] = (
        "38px",
        "38px",
        "38px",
        "38px",
    )
    label_style: str = "pill"       # "normal" | "pill"
    label_rotate: bool = True
    bundle_labels: str = "false"    # "false" | "auto"


@dataclass(frozen=True)
class Anchor:
    """Named reusable routing anchor point on the odd-r lattice."""

    id: str
    col: float
    row: float
    raw: Any = None


@dataclass(frozen=True)
class BundleOverride:
    """Optional display override for a named bulk edge-label bundle."""

    id: str
    text: str | None = None
    at: float | None = None
    side: str | None = None
    offset: str | float | None = None
    rotate: bool | None = None
    style: str | None = None
    count: int | bool | None = None
    dx: float = 0.0
    dy: float = 0.0
    css_classes: tuple[str, ...] = ()
    html_id: str | None = None


@dataclass(frozen=True)
class Indicator:
    """Compact circular status/info icon indicator on a station hex."""

    icon: str
    tone: str | None = None
    pos: str = "NE"


InfoPill = Indicator


@dataclass(frozen=True)
class Station:
    """A hexagonal resource station anchored on the odd-r tullegrond lattice."""

    id: str
    col: float
    row: float
    node_type: str
    style: str = "normal"  # "normal" | "hub" | "deprecated" | "missing"
    state: str = "normal"  # "normal" | "dimmed" | "highlighted"
    badge: str | None = None
    badge_pos: str = "NE"  # N | NE | E | SE | S | SW | W | NW
    badge_pos_explicit: bool = False
    indicator: Indicator | bool | None = None  # None=auto(? on missing), False=hidden, Indicator=explicit
    label: str = ""
    label_pos: str | None = "N"
    label_offset_xy: tuple[str | float, str | float] | None = None
    label_nudge: tuple[str | float, str | float] = ("0px", "0px")
    label_anchor: str | None = None
    label_style: str = "normal"  # "normal" | "pill"
    label_max_chars: int | None = None
    css_classes: tuple[str, ...] = ()
    html_id: str | None = None

    @property
    def info_pill(self) -> Indicator | bool | None:
        """Legacy alias for `indicator`."""
        return self.indicator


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
    state: str = "normal"
    params: str | None = None
    route: tuple[Point, ...] = ()
    lane: float = 0.0
    lane_end: float | None = None
    label_seg: int | None = None
    label_at: float = 0.5
    label_side: str = "top"
    label_offset: str | float = "0px"
    label_rotate: bool = True
    label_anchor: str | None = None
    label_dx: float = 0.0
    label_dy: float = 0.0
    label_style: str = "pill"
    label_bundle: str | None = "auto"
    label_count: int | bool | None = None
    first_anchor: str | None = None
    last_anchor: str | None = None
    raw_route: tuple[Any, ...] = ()
    css_classes: tuple[str, ...] = ()
    html_id: str | None = None

    @property
    def resolved_lane_end(self) -> float:
        """Target-end lane offset (defaults to `lane` for uniform tracks)."""
        return self.lane if self.lane_end is None else self.lane_end


@dataclass(frozen=True)
class Zone:
    """Optional monochrome or tinted honeycomb/rectangular L0 background panel."""

    id: str
    raw: dict[str, Any]
    css_classes: tuple[str, ...] = ()
    html_id: str | None = None


@dataclass(frozen=True)
class MapSpec:
    """Normalized declarative link-graph map specification."""

    id: str
    title: str
    schema: str = "rt-linkmap/v1"
    layout: LayoutConfig = field(default_factory=LayoutConfig)
    anchors: dict[str, Anchor] = field(default_factory=dict)
    bundles: dict[str, BundleOverride] = field(default_factory=dict)
    custom_families: dict[str, dict[str, Any]] = field(default_factory=dict)
    theme_css: str | None = None
    css_classes: tuple[str, ...] = ()
    zones: tuple[Zone, ...] = ()
    stations: dict[str, Station] = field(default_factory=dict)
    threads: tuple[Thread, ...] = ()


def effective_tokens(spec: MapSpec, base_tokens: Tokens) -> Tokens:
    """Return `base_tokens` merged with any map-level `theme.families` overrides."""
    if not spec.custom_families:
        return base_tokens
    return merge_tokens(base_tokens, {"families": spec.custom_families})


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

    lbl_cfg = lay.get("label") if isinstance(lay.get("label"), dict) else {}
    raw_style = lbl_cfg.get("style", lay.get("label_style", "pill"))
    label_style = normalize_label_style(str(raw_style or "pill"))
    label_rotate = bool(lbl_cfg.get("rotate", True))

    bl_raw = lbl_cfg.get("bundle", lay.get("bundle_labels", "false"))
    if bl_raw is True or str(bl_raw).strip().lower() == "auto":
        bundle_labels = "auto"
    else:
        bundle_labels = "false"

    return LayoutConfig(
        spacing=spacing,
        text_scale=text_scale,
        margin=margin,
        label_style=label_style,
        label_rotate=label_rotate,
        bundle_labels=bundle_labels,
    )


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
    elif raw_type.endswith("?"):
        node_type = raw_type[:-1]
        if "style" not in nd:
            style = "missing"
    else:
        node_type = raw_type

    state = str(nd.get("state", "normal")).strip() or "normal"

    badge_raw = nd.get("badge")
    badge: str | None = None
    badge_pos = "NE"
    badge_pos_explicit = False
    if isinstance(badge_raw, dict):
        b_txt = badge_raw.get("text")
        badge = str(b_txt) if b_txt is not None else None
        if "pos" in badge_raw and badge_raw["pos"] is not None:
            badge_pos = _normalize_compass_pos(badge_raw["pos"], _LEGACY_BADGE_POS) or "NE"
            badge_pos_explicit = True
    elif badge_raw is not None:
        badge = str(badge_raw)

    ind_raw = nd["indicator"] if "indicator" in nd else nd.get("info_pill")
    indicator: Indicator | bool | None = None
    if ind_raw is False:
        indicator = False
    elif isinstance(ind_raw, dict):
        icon_val = str(ind_raw.get("icon", "")).strip()
        tone_raw = ind_raw.get("tone")
        tone_val = str(tone_raw).strip() if tone_raw is not None and str(tone_raw).strip() else None
        ind_pos = _normalize_compass_pos(ind_raw.get("pos", "NE")) if ind_raw.get("pos") is not None else "NE"
        indicator = Indicator(icon=icon_val, tone=tone_val, pos=ind_pos or "NE")
    elif isinstance(ind_raw, str) and ind_raw.strip():
        indicator = Indicator(icon=ind_raw.strip(), tone=None, pos="NE")

    lbl_raw = nd.get("label")
    label = ""
    label_pos: str | None = "N"
    label_offset_xy: tuple[str | float, str | float] | None = None
    label_nudge: tuple[str | float, str | float] = ("0px", "0px")
    label_anchor: str | None = None
    label_style = "normal"
    label_max_chars: int | None = None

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
        if "style" in lbl_raw and lbl_raw["style"] is not None:
            label_style = normalize_label_style(str(lbl_raw["style"]))
        if "max_chars" in lbl_raw and lbl_raw["max_chars"] is not None:
            label_max_chars = int(lbl_raw["max_chars"])

    return Station(
        id=nid,
        col=col,
        row=row,
        node_type=node_type,
        style=style,
        state=state,
        badge=badge,
        badge_pos=badge_pos,
        badge_pos_explicit=badge_pos_explicit,
        indicator=indicator,
        label=label,
        label_pos=label_pos,
        label_offset_xy=label_offset_xy,
        label_nudge=label_nudge,
        label_anchor=label_anchor,
        label_style=label_style,
        label_max_chars=label_max_chars,
        css_classes=_parse_css_classes(nd.get("class")),
        html_id=str(nd["id"]).strip() if nd.get("id") else None,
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
    elif ":" in s and "/" not in s:
        family = explicit_family or tokens.resolve_family(s)
        default_style = tokens.default_style(family)
        default_label = f"{s};\n{params}" if params else s
    else:
        if explicit_family is not None:
            family = explicit_family
        else:
            resolved: str | None = None
            for candidate in (s, sub, cat):
                if not candidate:
                    continue
                try:
                    resolved = tokens.resolve_family(candidate)
                    break
                except KeyError:
                    continue
            if resolved is None:
                raise ValueError(
                    f"Unknown edge type category in {raw_type!r}; expected rel/..., redirect/..., "
                    "robots/..., sitemap/..., rs/ln, or a registered CURIE/custom family."
                )
            family = resolved
        default_style = tokens.default_style(family)
        base_lbl = sub or s
        default_label = f"{base_lbl};\n{params}" if params else base_lbl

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


def _dir_key(u: Point) -> tuple[int, int]:
    return (int(round(u[0] * 100)), int(round(u[1] * 100)))


def _bundle_corridors(
    edge_records: list[dict[str, Any]],
    stations: dict[str, Station],
    eff_grid_r: float,
) -> None:
    """Assign automatic lanes to opposite pairs and shared collinear corridors."""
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

    # Precompute arrival/departure counts so unshared endpoints can center cleanly
    depart_counts: dict[tuple[str, int, int], int] = {}
    arrive_counts: dict[tuple[str, int, int], int] = {}
    for idx, rec in enumerate(edge_records):
        if idx in paired or len(rec["grid_pts"]) < 2:
            continue
        u0 = _unit(rec["grid_pts"][0], rec["grid_pts"][1])
        if u0 is not None:
            dk = (rec["src"], *_dir_key(u0))
            depart_counts[dk] = depart_counts.get(dk, 0) + 1
        u1 = _unit(rec["grid_pts"][-2], rec["grid_pts"][-1])
        if u1 is not None:
            ak = (rec["tgt"], *_dir_key(u1))
            arrive_counts[ak] = arrive_counts.get(ak, 0) + 1

    # 2. Shared-prefix fan-out corridors (same src, same first unit vector)
    prefix_groups: dict[tuple[str, int, int], list[int]] = {}
    for idx, rec in enumerate(edge_records):
        if idx in paired or rec["explicit_lane"] is not None or len(rec["grid_pts"]) < 2:
            continue
        u = _unit(rec["grid_pts"][0], rec["grid_pts"][1])
        if u is None:
            continue
        key = (rec["src"], *_dir_key(u))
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
        lengths: list[tuple[float, float, int]] = []
        for idx in idxs:
            pts = edge_records[idx]["grid_pts"]
            seg_len = math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])
            turn_dot = 0.0
            if len(pts) >= 3:
                v_next = _unit(pts[1], pts[2])
                if v_next is not None:
                    dot = v_next[0] * n[0] + v_next[1] * n[1]
                    turn_dot = dot
                    if abs(dot) > 1e-3:
                        branch_sides.append(dot)
            lengths.append((seg_len, turn_dot, idx))
        if not branch_sides:
            continue
        seg_vals = [item[0] for item in lengths]
        if max(seg_vals) - min(seg_vals) <= 1e-3:
            lengths.sort(key=lambda item: (item[1], item[2]))
        else:
            side_sign = 1.0 if sum(branch_sides) > 0 else -1.0
            lengths.sort(key=lambda item: item[0], reverse=(side_sign > 0))
        slots = slot_offsets(len(lengths))
        for (_, _, idx), slot in zip(lengths, slots):
            rec = edge_records[idx]
            rec["lane"] = slot
            pts = rec["grid_pts"]
            u_end = _unit(pts[-2], pts[-1])
            has_shared_arrival = (
                u_end is not None and arrive_counts.get((rec["tgt"], *_dir_key(u_end)), 0) >= 2
            )
            rec["lane_end"] = slot if has_shared_arrival else 0.0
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
        key = (rec["tgt"], *_dir_key(u))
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
            turn_dot = 0.0
            if len(pts) >= 3:
                v_prev = _unit(pts[-3], pts[-2])
                if v_prev is not None:
                    dot = (-v_prev[0]) * n[0] + (-v_prev[1]) * n[1]
                    turn_dot = dot
                    if abs(dot) > 1e-3:
                        branch_sides.append(dot)
            lengths.append((seg_len, turn_dot, idx))
        if not branch_sides:
            continue
        seg_vals = [item[0] for item in lengths]
        if max(seg_vals) - min(seg_vals) <= 1e-3:
            lengths.sort(key=lambda item: (item[1], item[2]))
        else:
            side_sign = 1.0 if sum(branch_sides) > 0 else -1.0
            lengths.sort(key=lambda item: item[0], reverse=(side_sign > 0))
        slots = slot_offsets(len(lengths))
        for (_, _, idx), slot in zip(lengths, slots):
            rec = edge_records[idx]
            pts = rec["grid_pts"]
            u_start = _unit(pts[0], pts[1])
            has_shared_departure = (
                u_start is not None and depart_counts.get((rec["src"], *_dir_key(u_start)), 0) >= 2
            )
            rec["lane"] = slot if has_shared_departure else 0.0
            rec["lane_end"] = slot


def _parse_anchors(raw_anchors: dict[str, Any], stations: dict[str, Station]) -> dict[str, Anchor]:
    anchors: dict[str, Anchor] = {}
    for aid_raw, aspec in raw_anchors.items():
        aid = str(aid_raw).strip()
        if isinstance(aspec, (list, tuple)) and len(aspec) == 2:
            col, row = float(aspec[0]), float(aspec[1])
        elif isinstance(aspec, dict):
            if "at" in aspec:
                at = aspec["at"]
                col, row = float(at[0]), float(at[1])
            elif "from" in aspec:
                from_id = str(aspec["from"])
                if from_id not in stations:
                    raise ValueError(f"Anchor {aid!r} references unknown station {from_id!r}.")
                cur_c, cur_r = stations[from_id].col, stations[from_id].row
                steps_raw: list[Any] = []
                if "step" in aspec and aspec["step"] is not None:
                    steps_raw.append(aspec["step"])
                if "steps" in aspec and aspec["steps"] is not None:
                    steps_raw.extend(aspec["steps"])
                for step in steps_raw:
                    parsed = parse_compass_step(str(step))
                    if parsed is None:
                        raise ValueError(f"Invalid step {step!r} in anchor {aid!r}.")
                    cur_c, cur_r = step_compass(cur_c, cur_r, parsed[0], parsed[1])
                col, row = cur_c, cur_r
            else:
                raise ValueError(f"Anchor {aid!r} mapping must specify 'at' or 'from'.")
        else:
            raise ValueError(f"Anchor {aid!r} must be [col, row] or a mapping.")
        anchors[aid] = Anchor(id=aid, col=col, row=row, raw=aspec)
    return anchors


def _parse_bundles(raw_bundles: dict[str, Any]) -> dict[str, BundleOverride]:
    bundles: dict[str, BundleOverride] = {}
    for bid_raw, bspec in raw_bundles.items():
        bid = str(bid_raw)
        bd = dict(bspec or {})
        count_val = bd.get("count")
        if count_val is not None and not isinstance(count_val, bool):
            count_val = int(count_val)
        b_style = normalize_label_style(str(bd["style"])) if "style" in bd and bd["style"] is not None else None
        b_rot = bool(bd["rotate"]) if "rotate" in bd and bd["rotate"] is not None else None
        bundles[bid] = BundleOverride(
            id=bid,
            text=str(bd["text"]) if "text" in bd and bd["text"] is not None else None,
            at=float(bd["at"]) if "at" in bd and bd["at"] is not None else None,
            side=str(bd["side"]) if "side" in bd and bd["side"] is not None else None,
            offset=bd["offset"] if "offset" in bd else None,
            rotate=b_rot,
            style=b_style,
            count=count_val,
            dx=float(bd.get("dx", 0.0)),
            dy=float(bd.get("dy", 0.0)),
            css_classes=_parse_css_classes(bd.get("class")),
            html_id=str(bd["id"]).strip() if bd.get("id") else None,
        )
    return bundles


def _resolve_edge_route(
    key: str,
    raw_route_steps: tuple[Any, ...],
    src_st: Station | None,
    tgt_st: Station | None,
    anchors: dict[str, Anchor],
) -> tuple[list[Point], int | None, str | None, str | None]:
    gap_indices = [i for i, st in enumerate(raw_route_steps) if st == ".."]
    if len(gap_indices) > 1:
        raise ValueError(f"Edge {key!r} route may contain at most one '..' bridge marker.")

    if not gap_indices:
        prefix_raw = raw_route_steps
        suffix_raw: tuple[Any, ...] = ()
    else:
        g_idx = gap_indices[0]
        prefix_raw = raw_route_steps[:g_idx]
        suffix_raw = raw_route_steps[g_idx + 1 :]

    prefix_pts: list[Point] = []
    inline_seg: int | None = None
    first_anchor: str | None = None
    last_anchor: str | None = None

    cur_c = src_st.col if src_st else 0.0
    cur_r = src_st.row if src_st else 0.0
    for step in prefix_raw:
        if step == "$":
            inline_seg = len(prefix_pts)
            continue
        if isinstance(step, str) and step.startswith("@"):
            aid = step[1:].strip()
            if aid not in anchors:
                raise ValueError(f"Edge {key!r} references unknown anchor {step!r}.")
            anc = anchors[aid]
            cur_c, cur_r = anc.col, anc.row
            if not prefix_pts:
                first_anchor = aid
            last_anchor = aid
            prefix_pts.append((cur_c, cur_r))
        elif isinstance(step, str):
            parsed = parse_compass_step(step)
            if parsed is None:
                raise ValueError(f"Invalid route step {step!r} on edge {key!r}.")
            cur_c, cur_r = step_compass(cur_c, cur_r, parsed[0], parsed[1])
            prefix_pts.append((cur_c, cur_r))
            last_anchor = None
        elif isinstance(step, (list, tuple)) and len(step) == 2:
            cur_c, cur_r = float(step[0]), float(step[1])
            prefix_pts.append((cur_c, cur_r))
            last_anchor = None
        else:
            raise ValueError(f"Invalid route step {step!r} on edge {key!r}.")

    if not gap_indices:
        return (prefix_pts, inline_seg, first_anchor, last_anchor)

    suffix_concrete: list[Any] = [s for s in suffix_raw if s != "$"]
    suffix_dollar_k: int | None = None
    seen_conc = 0
    for s in suffix_raw:
        if s == "$":
            suffix_dollar_k = seen_conc
        else:
            seen_conc += 1

    suffix_pts_rev: list[Point] = []
    cur_c = tgt_st.col if tgt_st else 0.0
    cur_r = tgt_st.row if tgt_st else 0.0
    for step in reversed(suffix_concrete):
        if isinstance(step, str) and step.startswith("@"):
            aid = step[1:].strip()
            if aid not in anchors:
                raise ValueError(f"Edge {key!r} references unknown anchor {step!r}.")
            anc = anchors[aid]
            cur_c, cur_r = anc.col, anc.row
            suffix_pts_rev.append((cur_c, cur_r))
        elif isinstance(step, str):
            parsed = parse_compass_step(step)
            if parsed is None:
                raise ValueError(f"Invalid route step {step!r} on edge {key!r}.")
            opp_dir = _OPPOSITE_DIR[parsed[0]]
            cur_c, cur_r = step_compass(cur_c, cur_r, opp_dir, parsed[1])
            suffix_pts_rev.append((cur_c, cur_r))
        elif isinstance(step, (list, tuple)) and len(step) == 2:
            cur_c, cur_r = float(step[0]), float(step[1])
            suffix_pts_rev.append((cur_c, cur_r))
        else:
            raise ValueError(f"Invalid route step {step!r} on edge {key!r}.")

    suffix_pts = list(reversed(suffix_pts_rev))
    if suffix_dollar_k is not None:
        inline_seg = len(prefix_pts) + suffix_dollar_k

    route_pts = list(prefix_pts)
    for pt in suffix_pts:
        if route_pts and math.hypot(route_pts[-1][0] - pt[0], route_pts[-1][1] - pt[1]) < 1e-6:
            if inline_seg is not None and inline_seg >= len(route_pts):
                inline_seg = max(0, inline_seg - 1)
            continue
        route_pts.append(pt)

    last_anchor = None
    if suffix_concrete and isinstance(suffix_concrete[-1], str) and suffix_concrete[-1].startswith("@"):
        last_anchor = suffix_concrete[-1][1:].strip()

    return (route_pts, inline_seg, first_anchor, last_anchor)


def parse_map_dict(raw: dict[str, Any], tokens: Tokens) -> MapSpec:
    """Parse and normalize a raw `rt-linkmap/v1` YAML mapping into a `MapSpec`."""
    layout = _parse_layout(raw)

    theme_raw = raw.get("theme") if isinstance(raw.get("theme"), dict) else {}
    custom_families: dict[str, dict[str, Any]] = {}
    for k, v in (raw.get("families") or {}).items():
        custom_families[str(k)] = dict(v)
    for k, v in (theme_raw.get("families") or {}).items():
        custom_families[str(k)] = dict(v)

    theme_css = str(theme_raw["css"]) if theme_raw.get("css") is not None else None
    css_classes = _parse_css_classes(raw.get("class")) + _parse_css_classes(theme_raw.get("class"))
    if len(css_classes) > 1:
        css_classes = tuple(dict.fromkeys(css_classes))

    eff_tokens = merge_tokens(tokens, {"families": custom_families}) if custom_families else tokens
    eff_grid_r = eff_tokens.grid.r * layout.spacing

    stations: dict[str, Station] = {
        str(nid): _parse_station(str(nid), nd) for nid, nd in (raw.get("nodes") or {}).items()
    }
    anchors = _parse_anchors(raw.get("anchors") or {}, stations)
    bundles = _parse_bundles(raw.get("bundles") or {})

    zones: list[Zone] = []
    for zid, zspec in (raw.get("zones") or {}).items():
        zraw = dict(zspec)
        z_html_id = str(zraw.pop("id")).strip() if zraw.get("id") else None
        z_classes = _parse_css_classes(zraw.pop("class", None))
        zraw["id"] = str(zid)
        lbl = zraw.get("label")
        if isinstance(lbl, dict):
            zraw["label"] = str(lbl.get("text", ""))
            if "badge" in lbl and lbl["badge"] is not None:
                zraw["label_badge"] = str(lbl["badge"])
            if "style" in lbl and lbl["style"] is not None:
                zraw["label_style"] = str(lbl["style"])
            if "edge" in lbl:
                zraw["label_edge"] = lbl["edge"]
            if "side" in lbl:
                zraw["label_side"] = lbl["side"]
            if "pos" in lbl and lbl["pos"] is not None:
                zraw["label_pos"] = _normalize_compass_pos(lbl["pos"], _LEGACY_ZONE_POS)
            if "at" in lbl:
                zraw["label_t"] = lbl["at"]
            if "offset" in lbl:
                zraw["label_offset"] = lbl["offset"]
            if "rotate" in lbl and lbl["rotate"] is not None:
                zraw["label_rotate"] = bool(lbl["rotate"])
            if "align" in lbl and lbl["align"] in _ALIGN_TO_ANCHOR:
                zraw["label_anchor"] = _ALIGN_TO_ANCHOR[lbl["align"]]
        elif "label_pos" in zraw and zraw["label_pos"] is not None:
            zraw["label_pos"] = _normalize_compass_pos(zraw["label_pos"], _LEGACY_ZONE_POS)
        zones.append(Zone(id=str(zid), raw=zraw, css_classes=z_classes, html_id=z_html_id))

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
            edge_state = str(ed.get("state", "normal")).strip() or "normal"
            family, style, default_label = _resolve_edge_semantics(
                raw_type, params, explicit_style, explicit_family, eff_tokens
            )

            raw_route_steps = tuple(ed.get("route", []))
            route_pts, inline_seg, first_anchor, last_anchor = _resolve_edge_route(
                str(key), raw_route_steps, stations.get(src), stations.get(tgt), anchors
            )

            lbl_raw = ed.get("label")
            label = default_label
            label_seg = inline_seg
            label_at = 0.5
            explicit_side: str | None = None
            label_style = layout.label_style
            label_rotate = layout.label_rotate
            label_offset: str | float = "0px" if label_style == "pill" else "12.5px"
            explicit_offset = False
            label_anchor: str | None = None
            label_dx = 0.0
            label_dy = 0.0
            label_bundle: str | None = "auto"
            label_count: int | bool | None = None

            if "label" in ed:
                if lbl_raw is False or lbl_raw == "":
                    label = ""
                elif isinstance(lbl_raw, str):
                    label = lbl_raw
                elif isinstance(lbl_raw, dict):
                    if "style" in lbl_raw and lbl_raw["style"] is not None:
                        label_style = normalize_label_style(str(lbl_raw["style"]))
                        if not explicit_offset:
                            label_offset = "0px" if label_style == "pill" else "12.5px"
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
                        explicit_offset = True
                    if "rotate" in lbl_raw and lbl_raw["rotate"] is not None:
                        label_rotate = bool(lbl_raw["rotate"])
                    if "align" in lbl_raw:
                        al = lbl_raw["align"]
                        if al not in _ALIGN_TO_ANCHOR:
                            raise ValueError(f"Edge {key!r} has invalid label.align {al!r}.")
                        label_anchor = _ALIGN_TO_ANCHOR[al]
                    if "bundle" in lbl_raw:
                        bval = lbl_raw["bundle"]
                        if bval is False:
                            label_bundle = None
                        elif bval is True or bval == "auto":
                            label_bundle = "auto"
                        elif bval is not None:
                            label_bundle = str(bval)
                    if "count" in lbl_raw:
                        cval = lbl_raw["count"]
                        if cval is False:
                            label_count = False
                        elif cval is not None:
                            label_count = int(cval)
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
                    "state": edge_state,
                    "label": label,
                    "params": params,
                    "route": tuple(route_pts),
                    "raw_route": raw_route_steps,
                    "first_anchor": first_anchor,
                    "last_anchor": last_anchor,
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
                    "label_style": label_style,
                    "label_bundle": label_bundle,
                    "label_count": label_count,
                    "grid_pts": grid_pts,
                    "css_classes": _parse_css_classes(ed.get("class")),
                    "html_id": str(ed["id"]).strip() if ed.get("id") else None,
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
            state=rec["state"],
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
            label_style=rec["label_style"],
            label_bundle=rec["label_bundle"],
            label_count=rec["label_count"],
            first_anchor=rec["first_anchor"],
            last_anchor=rec["last_anchor"],
            raw_route=rec["raw_route"],
            css_classes=rec["css_classes"],
            html_id=rec["html_id"],
        )
        for idx, rec in enumerate(edge_records)
    )

    return MapSpec(
        id=str(raw["id"]),
        title=str(raw["title"]),
        schema=str(raw.get("schema", "rt-linkmap/v1")),
        layout=layout,
        anchors=anchors,
        bundles=bundles,
        custom_families=custom_families,
        theme_css=theme_css,
        css_classes=css_classes,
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
