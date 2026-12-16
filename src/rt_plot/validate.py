"""Cartographic hygiene validator: semantics, 60-degree lattice, crossings, labels."""

from __future__ import annotations

import math
from dataclasses import dataclass

from rt_plot.icons import ICONS
from rt_plot.lattice import (
    circle_intersects_obb,
    is_lattice_angle,
    obbs_intersect,
    segment_intersects_obb,
    segments_intersect,
)
from rt_plot.layout import COMPASS_VECS, ComputedLayout, LabelLayout, compute_layout
from rt_plot.model import Indicator, MapSpec, effective_tokens
from rt_plot.tokens import Tokens

VALID_NODE_STYLES = ("normal", "hub", "deprecated", "missing")
VALID_STATES = ("normal", "dimmed", "highlighted")
VALID_COMPASS_POS = tuple(COMPASS_VECS.keys())
VALID_BADGE_POS = VALID_COMPASS_POS
VALID_LABEL_STYLES = ("normal", "pill")
VALID_INDICATOR_TONES = frozenset({"muted", "ink", "ok", "warn", "danger"})


@dataclass(frozen=True)
class ValidationIssue:
    """Single validation diagnostic emitted by `validate_map`."""

    severity: str  # "error" | "warning"
    code: str      # "semantic" | "off_lattice" | "crossing" | "label_overlap"
    message: str


@dataclass(frozen=True)
class ValidationReport:
    """Aggregated validation results for a single map."""

    map_id: str
    issues: tuple[ValidationIssue, ...]
    layout: ComputedLayout | None = None

    @property
    def errors(self) -> tuple[ValidationIssue, ...]:
        return tuple(i for i in self.issues if i.severity == "error")

    @property
    def warnings(self) -> tuple[ValidationIssue, ...]:
        return tuple(i for i in self.issues if i.severity == "warning")

    @property
    def ok(self) -> bool:
        return len(self.errors) == 0

    @property
    def strict_ok(self) -> bool:
        return len(self.issues) == 0


def validate_map(
    spec: MapSpec,
    tokens: Tokens,
    icons: dict[str, str] | None = None,
) -> ValidationReport:
    """Run semantic, lattice-bearing, crossing, and label-overlap checks on `spec`."""
    eff_tokens = effective_tokens(spec, tokens)
    eff_icons = ICONS if icons is None else icons
    issues: list[ValidationIssue] = []

    if spec.layout.label_style not in VALID_LABEL_STYLES:
        issues.append(
            ValidationIssue(
                "error",
                "semantic",
                f"Layout has invalid label_style {spec.layout.label_style!r}.",
            )
        )

    for nid, st in spec.stations.items():
        if st.node_type not in eff_icons or st.node_type not in eff_tokens.node_types:
            issues.append(
                ValidationIssue("error", "semantic", f"Station {nid!r} has unknown type {st.node_type!r}.")
            )
        if st.style not in VALID_NODE_STYLES:
            issues.append(
                ValidationIssue("error", "semantic", f"Station {nid!r} has invalid style {st.style!r}.")
            )
        if st.state not in VALID_STATES:
            issues.append(
                ValidationIssue("error", "semantic", f"Station {nid!r} has invalid state {st.state!r}.")
            )
        if st.badge_pos not in VALID_BADGE_POS:
            issues.append(
                ValidationIssue("error", "semantic", f"Station {nid!r} has invalid badge.pos {st.badge_pos!r}.")
            )
        if st.label_style not in VALID_LABEL_STYLES:
            issues.append(
                ValidationIssue("error", "semantic", f"Station {nid!r} has invalid label.style {st.label_style!r}.")
            )
        if st.label_pos is not None and st.label_pos not in COMPASS_VECS:
            issues.append(
                ValidationIssue("error", "semantic", f"Station {nid!r} has invalid label.pos {st.label_pos!r}.")
            )
        if isinstance(st.indicator, Indicator):
            if not st.indicator.icon:
                issues.append(
                    ValidationIssue("error", "semantic", f"Station {nid!r} indicator requires a non-empty icon.")
                )
            if st.indicator.pos not in VALID_COMPASS_POS:
                issues.append(
                    ValidationIssue(
                        "error",
                        "semantic",
                        f"Station {nid!r} has invalid indicator.pos {st.indicator.pos!r}.",
                    )
                )
            if (
                st.indicator.tone is not None
                and st.indicator.tone not in VALID_INDICATOR_TONES
                and st.indicator.tone not in eff_tokens.families
            ):
                issues.append(
                    ValidationIssue(
                        "error",
                        "semantic",
                        f"Station {nid!r} has invalid indicator.tone {st.indicator.tone!r}.",
                    )
                )

    for th in spec.threads:
        if th.src not in spec.stations:
            issues.append(
                ValidationIssue("error", "semantic", f"Edge #{th.index} references unknown source {th.src!r}.")
            )
        if th.tgt not in spec.stations:
            issues.append(
                ValidationIssue("error", "semantic", f"Edge #{th.index} references unknown target {th.tgt!r}.")
            )
        if th.family not in eff_tokens.families:
            issues.append(
                ValidationIssue("error", "semantic", f"Edge #{th.index} has unknown family {th.family!r}.")
            )
        if th.style not in eff_tokens.styles:
            issues.append(
                ValidationIssue("error", "semantic", f"Edge #{th.index} has unknown style {th.style!r}.")
            )
        if th.state not in VALID_STATES:
            issues.append(
                ValidationIssue("error", "semantic", f"Edge #{th.index} has invalid state {th.state!r}.")
            )
        if th.label_style not in VALID_LABEL_STYLES:
            issues.append(
                ValidationIssue("error", "semantic", f"Edge #{th.index} has invalid label.style {th.label_style!r}.")
            )

    max_shade = len(eff_tokens.surfaces["light"].zone_opacities) - 1
    for zn in spec.zones:
        z_lstyle = str(zn.raw.get("label_style", "normal")).strip().lower()
        if z_lstyle not in VALID_LABEL_STYLES:
            issues.append(
                ValidationIssue(
                    "error",
                    "semantic",
                    f"Zone {zn.id!r} has invalid label.style {z_lstyle!r}.",
                )
            )
        z_lpos = zn.raw.get("label_pos")
        if z_lpos is not None and str(z_lpos).upper() not in VALID_COMPASS_POS:
            issues.append(
                ValidationIssue(
                    "error",
                    "semantic",
                    f"Zone {zn.id!r} has invalid label.pos {z_lpos!r}.",
                )
            )
        if "shade" in zn.raw:
            raw_shade = zn.raw["shade"]
            if isinstance(raw_shade, bool) or not isinstance(raw_shade, int) or not (0 <= raw_shade <= max_shade):
                issues.append(
                    ValidationIssue(
                        "error",
                        "semantic",
                        f"Zone {zn.id!r} has invalid shade {raw_shade!r}; expected integer tier 0..{max_shade}.",
                    )
                )
        if "family" in zn.raw and zn.raw["family"] is not None:
            zfam = str(zn.raw["family"])
            if zfam not in eff_tokens.families:
                issues.append(
                    ValidationIssue(
                        "error",
                        "semantic",
                        f"Zone {zn.id!r} references unknown family {zfam!r}.",
                    )
                )
        if "state" in zn.raw and zn.raw["state"] is not None:
            zstate = str(zn.raw["state"])
            if zstate not in VALID_STATES:
                issues.append(
                    ValidationIssue(
                        "error",
                        "semantic",
                        f"Zone {zn.id!r} has invalid state {zstate!r}.",
                    )
                )
        for nid in zn.raw.get("nodes", []):
            if nid not in spec.stations:
                issues.append(
                    ValidationIssue(
                        "error",
                        "semantic",
                        f"Zone {zn.id!r} references unknown station {nid!r}.",
                    )
                )

    if any(i.severity == "error" and i.code == "semantic" for i in issues):
        return ValidationReport(map_id=spec.id, issues=tuple(issues), layout=None)

    layout = compute_layout(spec, eff_tokens)

    for tl in layout.threads:
        pts = tl.raw_grid_pts
        for seg_idx in range(len(pts) - 1):
            dx = pts[seg_idx + 1][0] - pts[seg_idx][0]
            dy = pts[seg_idx + 1][1] - pts[seg_idx][1]
            if not is_lattice_angle(dx, dy, tol_deg=1.5):
                ang = math.degrees(math.atan2(dy, dx))
                issues.append(
                    ValidationIssue(
                        "warning",
                        "off_lattice",
                        f"Edge {tl.thread.src}->{tl.thread.tgt} ({tl.thread.raw_type}) segment {seg_idx} "
                        f"has off-lattice bearing {ang:.1f}°.",
                    )
                )

    threads = layout.threads
    for i in range(len(threads)):
        for j in range(i + 1, len(threads)):
            ti, tj = threads[i], threads[j]
            crossed = False
            for sa, sb in ti.spans:
                for ta, tb in tj.spans:
                    hit = segments_intersect(sa, sb, ta, tb, endpoint_margin=2.5)
                    if hit is not None:
                        issues.append(
                            ValidationIssue(
                                "warning",
                                "crossing",
                                f"Edges {ti.thread.src}->{ti.thread.tgt} ({ti.thread.raw_type}) and "
                                f"{tj.thread.src}->{tj.thread.tgt} ({tj.thread.raw_type}) cross near "
                                f"({hit[0]:.1f}, {hit[1]:.1f}).",
                            )
                        )
                        crossed = True
                        break
                if crossed:
                    break

    label_entries: list[tuple[str, str, LabelLayout, set[int]]] = []
    for nid, sl in layout.stations.items():
        if sl.label is not None:
            label_entries.append(("station", nid, sl.label, set()))
    for tl in threads:
        if tl.label is not None:
            owned = {tl.thread.index} if tl.label.style == "pill" else set()
            label_entries.append(
                ("thread", f"{tl.thread.src}->{tl.thread.tgt}({tl.thread.raw_type})", tl.label, owned)
            )
    for bl in layout.bundle_labels:
        owned = set(bl.thread_indices) if bl.label.style == "pill" else set()
        label_entries.append(("bundle", bl.id, bl.label, owned))
    for zn_l in layout.zones:
        if zn_l.label is not None and zn_l.label.style == "pill":
            label_entries.append(("zone", str(zn_l.spec.get("id", "")), zn_l.label, set()))

    for kind, owner_id, lbl, _owned in label_entries:
        for nid, sl in layout.stations.items():
            if circle_intersects_obb(sl.cx, sl.cy, sl.outer_r + 1.0, lbl.obb, pad=0.0):
                issues.append(
                    ValidationIssue(
                        "warning",
                        "label_overlap",
                        f"{kind.capitalize()} label {owner_id!r} ({lbl.text!r}) overlaps station hex {nid!r}.",
                    )
                )

    for kind, owner_id, lbl, owned in label_entries:
        for tl in threads:
            if tl.thread.index in owned:
                continue
            for sa, sb in tl.spans:
                if segment_intersects_obb(sa, sb, lbl.obb, pad=1.0):
                    issues.append(
                        ValidationIssue(
                            "warning",
                            "label_overlap",
                            f"{kind.capitalize()} label {owner_id!r} ({lbl.text!r}) overlaps thread "
                            f"{tl.thread.src}->{tl.thread.tgt} ({tl.thread.raw_type}).",
                        )
                    )
                    break

    for i in range(len(label_entries)):
        for j in range(i + 1, len(label_entries)):
            k1, id1, l1, _ = label_entries[i]
            k2, id2, l2, _ = label_entries[j]
            if obbs_intersect(l1.obb, l2.obb, pad=0.5):
                issues.append(
                    ValidationIssue(
                        "warning",
                        "label_overlap",
                        f"Labels {k1}:{id1} ({l1.text!r}) and {k2}:{id2} ({l2.text!r}) overlap.",
                    )
                )

    return ValidationReport(map_id=spec.id, issues=tuple(issues), layout=layout)
