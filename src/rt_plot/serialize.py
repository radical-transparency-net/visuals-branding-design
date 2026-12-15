"""Deterministic YAML serializer for `rt-linkmap/v1` `MapSpec` objects."""

from __future__ import annotations

from typing import Any

import yaml

from rt_plot.model import Indicator, MapSpec, Station, Thread, Zone

_ANCHOR_TO_ALIGN = {"start": "left", "middle": "center", "end": "right"}


def _num_or_int(val: float) -> int | float:
    return int(round(val)) if abs(val - round(val)) < 1e-9 else val


def _serialize_layout(spec: MapSpec) -> dict[str, Any] | None:
    lay = spec.layout
    out: dict[str, Any] = {}
    if abs(lay.spacing - 1.0) > 1e-9:
        out["spacing"] = lay.spacing
    if abs(lay.text_scale - 1.0) > 1e-9:
        out["text_scale"] = lay.text_scale
    m = lay.margin
    if len(set(m)) == 1:
        if m[0] != "38px":
            out["margin"] = m[0]
    else:
        out["margin"] = {"top": m[0], "right": m[1], "bottom": m[2], "left": m[3]}

    lbl_out: dict[str, Any] = {}
    if lay.label_style != "pill":
        lbl_out["style"] = lay.label_style
    if lay.label_rotate is not True:
        lbl_out["rotate"] = lay.label_rotate
    if lay.bundle_labels != "false":
        lbl_out["bundle"] = lay.bundle_labels
    if lbl_out:
        out["label"] = lbl_out
    return out or None


def _serialize_classes(classes: tuple[str, ...]) -> str | list[str] | None:
    if not classes:
        return None
    if len(classes) == 1:
        return classes[0]
    return list(classes)


def _serialize_station(st: Station) -> dict[str, Any]:
    type_str = st.node_type
    if st.style == "hub":
        type_str += "+"
    elif st.style == "deprecated":
        type_str += "-"
    elif st.style == "missing":
        type_str += "?"

    out: dict[str, Any] = {
        "at": [_num_or_int(st.col), _num_or_int(st.row)],
        "type": type_str,
    }
    if st.html_id:
        out["id"] = st.html_id
    cls_val = _serialize_classes(st.css_classes)
    if cls_val is not None:
        out["class"] = cls_val
    if st.state != "normal":
        out["state"] = st.state
    if st.badge is not None:
        if st.badge_pos == "NE" and not st.badge_pos_explicit:
            out["badge"] = st.badge
        else:
            out["badge"] = {"text": st.badge, "pos": st.badge_pos}
    if st.indicator is False:
        out["indicator"] = False
    elif isinstance(st.indicator, Indicator):
        if st.indicator.tone is None and st.indicator.pos == "NE":
            out["indicator"] = st.indicator.icon
        else:
            ind_d: dict[str, Any] = {"icon": st.indicator.icon}
            if st.indicator.tone is not None:
                ind_d["tone"] = st.indicator.tone
            if st.indicator.pos != "NE":
                ind_d["pos"] = st.indicator.pos
            out["indicator"] = ind_d

    if st.label:
        is_simple = (
            st.label_pos == "N"
            and st.label_offset_xy is None
            and st.label_nudge == ("0px", "0px")
            and st.label_anchor is None
            and st.label_style == "normal"
            and st.label_max_chars is None
        )
        if is_simple:
            out["label"] = st.label
        else:
            lbl: dict[str, Any] = {"text": st.label}
            if st.label_offset_xy is not None:
                lbl["pos"] = list(st.label_offset_xy)
            elif st.label_nudge != ("0px", "0px"):
                lbl["pos"] = [st.label_pos or "N", st.label_nudge[0], st.label_nudge[1]]
            elif st.label_pos and st.label_pos != "N":
                lbl["pos"] = st.label_pos
            if st.label_anchor and st.label_anchor in _ANCHOR_TO_ALIGN:
                lbl["align"] = _ANCHOR_TO_ALIGN[st.label_anchor]
            if st.label_style != "normal":
                lbl["style"] = st.label_style
            if st.label_max_chars is not None:
                lbl["max_chars"] = st.label_max_chars
            out["label"] = lbl
    return out


def _serialize_zone(zn: Zone) -> dict[str, Any]:
    raw = zn.raw
    out: dict[str, Any] = {}
    if zn.html_id:
        out["id"] = zn.html_id
    cls_val = _serialize_classes(zn.css_classes)
    if cls_val is not None:
        out["class"] = cls_val
    for key in ("shape", "nodes", "cells", "center", "radius", "pad", "expand", "shade", "family"):
        if key in raw:
            val = raw[key]
            out[key] = list(val) if isinstance(val, (list, tuple)) else (dict(val) if isinstance(val, dict) else val)
    if "state" in raw and raw["state"] != "normal":
        out["state"] = raw["state"]

    zlabel = raw.get("label", "")
    if zlabel or raw.get("label_badge"):
        lbl: dict[str, Any] = {"text": str(zlabel)}
        if "label_badge" in raw:
            lbl["badge"] = raw["label_badge"]
        if "label_style" in raw:
            lbl["style"] = raw["label_style"]
        if "label_edge" in raw:
            lbl["edge"] = raw["label_edge"]
        if "label_side" in raw:
            lbl["side"] = raw["label_side"]
        if "label_pos" in raw:
            lbl["pos"] = raw["label_pos"]
        if "label_t" in raw:
            lbl["at"] = raw["label_t"]
        if "label_offset" in raw:
            lbl["offset"] = raw["label_offset"]
        if "label_rotate" in raw and raw["label_rotate"] is not True:
            lbl["rotate"] = raw["label_rotate"]
        if "label_anchor" in raw and raw["label_anchor"] in _ANCHOR_TO_ALIGN:
            lbl["align"] = _ANCHOR_TO_ALIGN[raw["label_anchor"]]
        out["label"] = lbl
    return out


def _serialize_thread(th: Thread, layout_label_style: str, layout_label_rotate: bool) -> dict[str, Any]:
    out: dict[str, Any] = {"type": th.raw_type}
    if th.html_id:
        out["id"] = th.html_id
    cls_val = _serialize_classes(th.css_classes)
    if cls_val is not None:
        out["class"] = cls_val
    if th.params is not None:
        out["params"] = th.params
    if th.state != "normal":
        out["state"] = th.state
    if th.raw_route:
        out["route"] = [
            list(step) if isinstance(step, tuple) else step for step in th.raw_route
        ]
    elif th.route:
        out["route"] = [[_num_or_int(c), _num_or_int(r)] for c, r in th.route]

    if abs(th.lane) > 1e-6 or abs(th.resolved_lane_end) > 1e-6:
        if abs(th.lane - th.resolved_lane_end) < 1e-6:
            out["lane"] = th.lane
        else:
            out["lane"] = {"at-start": th.lane, "at-end": th.resolved_lane_end}

    if th.label == "":
        out["label"] = False
    else:
        lbl: dict[str, Any] = {"text": th.label}
        if th.label_seg is not None and "$" not in th.raw_route:
            lbl["seg"] = th.label_seg
        if abs(th.label_at - 0.5) > 1e-6:
            lbl["at"] = th.label_at
        if th.label_side != "top":
            lbl["side"] = th.label_side
        default_off = "0px" if th.label_style == "pill" else "12.5px"
        if th.label_offset != default_off:
            lbl["offset"] = th.label_offset
        if th.label_rotate != layout_label_rotate:
            lbl["rotate"] = th.label_rotate
        if th.label_anchor and th.label_anchor in _ANCHOR_TO_ALIGN:
            lbl["align"] = _ANCHOR_TO_ALIGN[th.label_anchor]
        if abs(th.label_dx) > 1e-6:
            lbl["dx"] = th.label_dx
        if abs(th.label_dy) > 1e-6:
            lbl["dy"] = th.label_dy
        if th.label_style != layout_label_style:
            lbl["style"] = th.label_style
        if th.label_bundle is None:
            lbl["bundle"] = False
        elif th.label_bundle != "auto":
            lbl["bundle"] = th.label_bundle
        if th.label_count is not None:
            lbl["count"] = th.label_count
        out["label"] = lbl
    return out


def _serialize_family(fam_dict: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    if "label" in fam_dict:
        out["label"] = fam_dict["label"]
    types_val = fam_dict.get("types", fam_dict.get("relations"))
    if types_val is not None:
        out["types"] = list(types_val)
    if "light" in fam_dict:
        out["light"] = fam_dict["light"]
    if "dark" in fam_dict:
        out["dark"] = fam_dict["dark"]
    return out


def map_spec_to_dict(spec: MapSpec) -> dict[str, Any]:
    """Convert a `MapSpec` back into a `rt-linkmap/v1` plain dictionary."""
    doc: dict[str, Any] = {
        "schema": spec.schema,
        "id": spec.id,
        "title": spec.title,
    }
    cls_val = _serialize_classes(spec.css_classes)
    if cls_val is not None:
        doc["class"] = cls_val
    lay = _serialize_layout(spec)
    if lay is not None:
        doc["layout"] = lay
    if spec.custom_families or spec.theme_css:
        theme_out: dict[str, Any] = {}
        if spec.custom_families:
            theme_out["families"] = {k: _serialize_family(dict(v)) for k, v in spec.custom_families.items()}
        if spec.theme_css:
            theme_out["css"] = spec.theme_css
        doc["theme"] = theme_out
    if spec.anchors:
        anchors_out: dict[str, Any] = {}
        for aid, anc in spec.anchors.items():
            anchors_out[aid] = anc.raw if anc.raw is not None else [_num_or_int(anc.col), _num_or_int(anc.row)]
        doc["anchors"] = anchors_out
    if spec.bundles:
        bundles_out: dict[str, Any] = {}
        for bid, b in spec.bundles.items():
            bd: dict[str, Any] = {}
            if b.html_id:
                bd["id"] = b.html_id
            b_cls = _serialize_classes(b.css_classes)
            if b_cls is not None:
                bd["class"] = b_cls
            if b.text is not None:
                bd["text"] = b.text
            if b.at is not None:
                bd["at"] = b.at
            if b.side is not None:
                bd["side"] = b.side
            if b.offset is not None:
                bd["offset"] = b.offset
            if b.rotate is not None:
                bd["rotate"] = b.rotate
            if b.style is not None:
                bd["style"] = b.style
            if b.count is not None:
                bd["count"] = b.count
            if abs(b.dx) > 1e-6:
                bd["dx"] = b.dx
            if abs(b.dy) > 1e-6:
                bd["dy"] = b.dy
            bundles_out[bid] = bd
        doc["bundles"] = bundles_out
    if spec.zones:
        doc["zones"] = {zn.id: _serialize_zone(zn) for zn in spec.zones}

    doc["nodes"] = {nid: _serialize_station(st) for nid, st in spec.stations.items()}

    edges_out: dict[str, Any] = {}
    for th in spec.threads:
        key = f"{th.src}->{th.tgt}"
        ed = _serialize_thread(th, spec.layout.label_style, spec.layout.label_rotate)
        if key in edges_out:
            if isinstance(edges_out[key], list):
                edges_out[key].append(ed)
            else:
                edges_out[key] = [edges_out[key], ed]
        else:
            edges_out[key] = ed
    doc["edges"] = edges_out
    return doc


def serialize_map_yaml(spec: MapSpec) -> str:
    """Serialize a `MapSpec` to deterministic YAML text."""
    return yaml.safe_dump(map_spec_to_dict(spec), sort_keys=False, allow_unicode=True, width=120)
