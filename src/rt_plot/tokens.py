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
        families[fam_key] = LinkFamily(
            key=fam_key,
            label=str(fam["label"]),
            relations=tuple(str(r) for r in fam["relations"]),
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
