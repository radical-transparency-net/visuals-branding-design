"""Design token loader and semantic relation lookup for `rt-plot`."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any


def default_tokens_path() -> Path:
    """Return the canonical `cartography/tokens.json` path relative to the repo."""
    return Path(__file__).resolve().parents[2] / "cartography" / "tokens.json"


@dataclass(frozen=True)
class GridSpec:
    """Geometric constants governing the odd-r tullegrond lattice and stations."""

    r: float
    node_r: float
    hub_r: float
    hub_outer_r: float
    lane_step: float
    fillet_r: float
    chevron_step: float


@dataclass(frozen=True)
class SurfacePalette:
    """Static color palette for light or dark polarity SVG exports."""

    bg: str
    card_bg: str
    ink: str
    muted: str
    mesh_stroke: str
    mesh_opacity: float
    mesh_pin_opacity: float
    node_fill: str
    node_rim: str
    zone_fill: str
    zone_opacities: tuple[float, ...]
    zone_border_opacity: float
    halo: str
    pill_bg: str = "#ffffff"
    pill_border_width: float = 1.35
    missing_rim: str = "#7d8b9e"
    dimmed_opacity: float = 0.22
    zone_tint_opacities: tuple[float, ...] = (0.08, 0.14, 0.21)


@dataclass(frozen=True)
class LineStyle:
    """Stroke width, dash pattern, chevron scale, and opacity for a thread style."""

    label: str
    stroke_width: float
    dasharray: str | None
    chevron_scale: float
    opacity: float = 1.0
    label_opacity: float = 1.0


@dataclass(frozen=True)
class LinkFamily:
    """Semantic link-relation family with light and dark polarity hex colors."""

    key: str
    label: str
    relations: tuple[str, ...]
    light: str
    dark: str

    def color_for(self, theme: str) -> str:
        if theme == "light":
            return self.light
        if theme == "dark":
            return self.dark
        raise ValueError(f"Unknown theme {theme!r}; expected 'light' or 'dark'")


@dataclass(frozen=True)
class NodeTypeSpec:
    """Metadata for one of the 13 canonical station resource types."""

    key: str
    label: str
    description: str


@dataclass(frozen=True)
class NodeStyleSpec:
    """Metadata for station style modifiers (`hub` / `deprecated`)."""

    key: str
    label: str
    description: str


@dataclass(frozen=True)
class Tokens:
    """Validated container of all visual tokens from `cartography/tokens.json`."""

    version: str
    grid: GridSpec
    surfaces: dict[str, SurfacePalette]
    styles: dict[str, LineStyle]
    families: dict[str, LinkFamily]
    node_types: dict[str, NodeTypeSpec]
    node_styles: dict[str, NodeStyleSpec]

    def resolve_family(self, rel: str) -> str:
        """Resolve a link relation token (or legacy `rel=...; ...` string) to a family key."""
        clean = rel.split(";")[0].replace("rel=", "").strip()
        for fam_key, fam in self.families.items():
            if clean in fam.relations:
                return fam_key
        if rel in self.families:
            return rel
        raise KeyError(
            f"Cannot resolve link family for rel={rel!r}. "
            "Specify a registered relation from tokens.json or set `family` explicitly."
        )

    def default_style(self, family: str) -> str:
        """Return the default line style key for a resolved link family."""
        if family == "transport":
            return "transport"
        if family == "deprecated":
            return "deprecated"
        return "declared"


def load_tokens(path: Path | None = None) -> Tokens:
    """Load and type-check `cartography/tokens.json`."""
    resolved = path if path is not None else default_tokens_path()
    raw: dict[str, Any] = json.loads(resolved.read_text(encoding="utf-8"))

    g = raw["grid"]
    grid = GridSpec(
        r=float(g["r"]),
        node_r=float(g["node_r"]),
        hub_r=float(g["hub_r"]),
        hub_outer_r=float(g["hub_outer_r"]),
        lane_step=float(g["lane_step"]),
        fillet_r=float(g["fillet_r"]),
        chevron_step=float(g["chevron_step"]),
    )

    surfaces: dict[str, SurfacePalette] = {}
    for theme, surf in raw["surfaces"].items():
        surfaces[theme] = SurfacePalette(
            bg=str(surf["bg"]),
            card_bg=str(surf["card_bg"]),
            ink=str(surf["ink"]),
            muted=str(surf["muted"]),
            mesh_stroke=str(surf["mesh_stroke"]),
            mesh_opacity=float(surf["mesh_opacity"]),
            mesh_pin_opacity=float(surf["mesh_pin_opacity"]),
            node_fill=str(surf["node_fill"]),
            node_rim=str(surf["node_rim"]),
            zone_fill=str(surf["zone_fill"]),
            zone_opacities=tuple(float(v) for v in surf["zone_opacities"]),
            zone_border_opacity=float(surf["zone_border_opacity"]),
            halo=str(surf["halo"]),
            pill_bg=str(surf.get("pill_bg", surf["bg"])),
            pill_border_width=float(surf.get("pill_border_width", 1.35)),
            missing_rim=str(surf.get("missing_rim", "#7d8b9e" if theme == "light" else "#7386a1")),
            dimmed_opacity=float(surf.get("dimmed_opacity", 0.22)),
            zone_tint_opacities=tuple(
                float(v)
                for v in surf.get(
                    "zone_tint_opacities",
                    (0.08, 0.14, 0.21) if theme == "light" else (0.12, 0.19, 0.27),
                )
            ),
        )

    styles: dict[str, LineStyle] = {}
    for st_key, st in raw["styles"].items():
        styles[st_key] = LineStyle(
            label=str(st["label"]),
            stroke_width=float(st["stroke_width"]),
            dasharray=str(st["dasharray"]) if st["dasharray"] is not None else None,
            chevron_scale=float(st["chevron_scale"]),
            opacity=float(st.get("opacity", 1.0)),
            label_opacity=float(st.get("label_opacity", 1.0)),
        )

    families: dict[str, LinkFamily] = {}
    for fam_key, fam in raw["families"].items():
        rels = fam.get("types", fam.get("relations", ()))
        families[fam_key] = LinkFamily(
            key=fam_key,
            label=str(fam["label"]),
            relations=tuple(str(r) for r in rels),
            light=str(fam["light"]),
            dark=str(fam["dark"]),
        )

    raw_types = raw.get("node_types", raw.get("node_kinds", {}))
    node_types: dict[str, NodeTypeSpec] = {}
    for nt_key, nt in raw_types.items():
        node_types[nt_key] = NodeTypeSpec(
            key=nt_key,
            label=str(nt["label"]),
            description=str(nt["description"]),
        )

    node_styles: dict[str, NodeStyleSpec] = {}
    for ns_key, ns in raw.get("node_styles", {}).items():
        node_styles[ns_key] = NodeStyleSpec(
            key=ns_key,
            label=str(ns["label"]),
            description=str(ns["description"]),
        )

    return Tokens(
        version=str(raw["version"]),
        grid=grid,
        surfaces=surfaces,
        styles=styles,
        families=families,
        node_types=node_types,
        node_styles=node_styles,
    )


def merge_tokens(base: Tokens, overrides: dict[str, Any] | None) -> Tokens:
    """Return a new `Tokens` merging optional custom grid/surfaces/styles/families/node_types."""
    if not overrides:
        return base

    g_ov = overrides.get("grid")
    if isinstance(g_ov, dict):
        grid = GridSpec(
            r=float(g_ov.get("r", base.grid.r)),
            node_r=float(g_ov.get("node_r", base.grid.node_r)),
            hub_r=float(g_ov.get("hub_r", base.grid.hub_r)),
            hub_outer_r=float(g_ov.get("hub_outer_r", base.grid.hub_outer_r)),
            lane_step=float(g_ov.get("lane_step", base.grid.lane_step)),
            fillet_r=float(g_ov.get("fillet_r", base.grid.fillet_r)),
            chevron_step=float(g_ov.get("chevron_step", base.grid.chevron_step)),
        )
    else:
        grid = base.grid

    surfaces = dict(base.surfaces)
    for theme, surf_ov in (overrides.get("surfaces") or {}).items():
        if theme in surfaces:
            b = surfaces[theme]
            surfaces[theme] = SurfacePalette(
                bg=str(surf_ov.get("bg", b.bg)),
                card_bg=str(surf_ov.get("card_bg", b.card_bg)),
                ink=str(surf_ov.get("ink", b.ink)),
                muted=str(surf_ov.get("muted", b.muted)),
                mesh_stroke=str(surf_ov.get("mesh_stroke", b.mesh_stroke)),
                mesh_opacity=float(surf_ov.get("mesh_opacity", b.mesh_opacity)),
                mesh_pin_opacity=float(surf_ov.get("mesh_pin_opacity", b.mesh_pin_opacity)),
                node_fill=str(surf_ov.get("node_fill", b.node_fill)),
                node_rim=str(surf_ov.get("node_rim", b.node_rim)),
                zone_fill=str(surf_ov.get("zone_fill", b.zone_fill)),
                zone_opacities=tuple(float(v) for v in surf_ov.get("zone_opacities", b.zone_opacities)),
                zone_border_opacity=float(surf_ov.get("zone_border_opacity", b.zone_border_opacity)),
                halo=str(surf_ov.get("halo", b.halo)),
                pill_bg=str(surf_ov.get("pill_bg", b.pill_bg)),
                pill_border_width=float(surf_ov.get("pill_border_width", b.pill_border_width)),
                missing_rim=str(surf_ov.get("missing_rim", b.missing_rim)),
                dimmed_opacity=float(surf_ov.get("dimmed_opacity", b.dimmed_opacity)),
                zone_tint_opacities=tuple(
                    float(v) for v in surf_ov.get("zone_tint_opacities", b.zone_tint_opacities)
                ),
            )

    styles = dict(base.styles)
    for st_key, st_ov in (overrides.get("styles") or {}).items():
        b_st = styles.get(st_key)
        styles[st_key] = LineStyle(
            label=str(st_ov.get("label", b_st.label if b_st else st_key)),
            stroke_width=float(st_ov.get("stroke_width", b_st.stroke_width if b_st else 2.5)),
            dasharray=st_ov["dasharray"] if "dasharray" in st_ov else (b_st.dasharray if b_st else None),
            chevron_scale=float(st_ov.get("chevron_scale", b_st.chevron_scale if b_st else 1.0)),
            opacity=float(st_ov.get("opacity", b_st.opacity if b_st else 1.0)),
            label_opacity=float(st_ov.get("label_opacity", b_st.label_opacity if b_st else 1.0)),
        )

    families = dict(base.families)
    for fam_key, fam_ov in (overrides.get("families") or {}).items():
        b_fam = families.get(fam_key)
        rels = fam_ov.get("types", fam_ov.get("relations", b_fam.relations if b_fam else ()))
        families[fam_key] = LinkFamily(
            key=fam_key,
            label=str(fam_ov.get("label", b_fam.label if b_fam else fam_key)),
            relations=tuple(str(r) for r in rels),
            light=str(fam_ov.get("light", b_fam.light if b_fam else "#1c4ed8")),
            dark=str(fam_ov.get("dark", b_fam.dark if b_fam else "#729eff")),
        )

    node_types = dict(base.node_types)
    for nt_key, nt_ov in (overrides.get("node_types") or {}).items():
        b_nt = node_types.get(nt_key)
        node_types[nt_key] = NodeTypeSpec(
            key=nt_key,
            label=str(nt_ov.get("label", b_nt.label if b_nt else nt_key)),
            description=str(nt_ov.get("description", b_nt.description if b_nt else "")),
        )

    node_styles = dict(base.node_styles)
    for ns_key, ns_ov in (overrides.get("node_styles") or {}).items():
        b_ns = node_styles.get(ns_key)
        node_styles[ns_key] = NodeStyleSpec(
            key=ns_key,
            label=str(ns_ov.get("label", b_ns.label if b_ns else ns_key)),
            description=str(ns_ov.get("description", b_ns.description if b_ns else "")),
        )

    return Tokens(
        version=str(overrides.get("version", base.version)),
        grid=grid,
        surfaces=surfaces,
        styles=styles,
        families=families,
        node_types=node_types,
        node_styles=node_styles,
    )
