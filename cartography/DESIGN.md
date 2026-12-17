# 60° Hex-Lace Transit Cartography (`cartography/`)

Design specification for the declarative Radical Transparency link-graph cartography system. Combines the Bruges bobbin-lace 60-degree *tullegrond* lattice with Harry Beck transit-map legibility for HTTP link-graph specification diagrams (`RT-P01`–`RT-P09`) and programmatic link-graph viewers (`webmap-ER`, `stitch`).

---

## 0. Scope, Diagram Taxonomy & Semantic Boundaries

**Strict Domain Boundary:** The 60° Hex-Lace Link-Graph Cartography grammar (`rt-linkmap/v1`) models **dereferenceable HTTP/web resources** (hexagonal stations) connected by **RFC 8288 typed web links and HTTP/crawl transitions** (color-coded transit threads).

Applying hexagonal station glyphs or the 7 `rel=` link-family colors to non-resource concepts (such as specification documents, IANA registries, RT pattern cards, or conceptual UML classes) introduces a damaging **category error**: it conflates *architectural "builds upon / extends" dependencies* with *runtime HTTP web linking*, and blurs the distinction between specifications and live web resources.

To keep the Radical Transparency visual identity cohesive without overloading one visual grammar across unrelated domains, `rt-plot` separates diagrams into three distinct visual grammars sharing a common brand DNA (`#0b1c30` ink, light/dark surfaces, typography, and optional ghosted *tullegrond*):

| Grammar | Status | Models | Nodes | Edges |
| :--- | :--- | :--- | :--- | :--- |
| **A. Link-Graph Cartography** (`rt-linkmap/v1`) | **Active (`RT-P01`–`RT-P09`, viewers)** | Addressable web resources & typed HTTP/crawl links | Hexagonal Stations (13 pure resource types + `hub`/`deprecated` modifiers) | 7 semantic `rel=` link-family colors + chevrons + docking beads |
| **B. Architecture / Landscape Map** | **Active (`diagrams/rt-patterns-overview`)** | Standards, registries & RT patterns | Non-hex rounded cards / pills inside neutral UML package frames | Dashed UML dependency arrows (*"builds on / uses"*) — never `rel=` colors or chevrons |
| **C. Domain Metamodel** | **Active (`diagrams/rt-patterns-profile-subjects`)** | Conceptual UML classes (`URI`, `Resource`, `Representation`, `Profile`) | Clean class boxes in RT surfaces & typography | UML-accurate connectors (`«is a»`, composition diamond, blue/red `«conformsTo»`) |

### Intentional Exclusion: `RT-P10`

Pattern `RT-P10` (*Detached Local Storage*) depicts non-addressable local filesystem / cold-storage artifacts outside HTTP link resolution. It is intentionally omitted from the web hex-lace grammar to preserve the conceptual boundary between dereferenceable web graphs and detached storage.

---

## 1. Visual Stack Architecture (5 Layers)

Every generated diagram composes five deterministic SVG layers from bottom to top:

1. **L0 — Honeycomb & Framing Zones (Optional):** Lattice-snapped 6-half-plane pointy-top polygons (`shape: hex` or `hex_hull`) or rectangular frames (`shape: rect`) with dashed borders, monochrome opacity steps (`shade: 0, 1, 2`) or optional semantic `family` tinting, and `normal` or `pill` headers (with optional `badge`).
2. **L1 — Ghosted *Tullegrond* Backdrop:** Pointy-top 60-degree hex mesh aligned to node centers (`0.7px` hairline + `1.05px` vertex pins) masked by an invariant radial fade (`#ffffff` center to `#282828` edge). Rendered above zones so the zones read as linen panels beneath the lace mesh.
3. **L2 — Transit Threads & Chevrons:** Filleted polylines routed along native lattice bearings (`0°`, `±60°`, `±120°`, `90°`), optionally using `..` bridge steps and `$` span markers, trimmed flush to source/target hex boundaries, terminated by docking beads, and annotated with haloed chevrons spaced rhythmically along straight spans (`chevron_step: 45px`, suppressed beneath centered pill labels). `inferred` threads (`type?`) render dashed with translucent opacity (`0.58` stroke, `0.78` label) so explicit `declared` links stay visually foregrounded.
4. **L3 — Hexagonal Station Nodes:** Single-rim hexes (`node_r: 18.5`), double-rim interchange hubs (`type+`, `hub_r: 21.5`, `hub_outer_r: 26.0`), deprecated stations (`type-`, dashed crimson rim), and missing/expected stations (`type?`, dashed muted rim with `?` indicator), with optional `NESW` text `badge` or status `indicator` and 13 standardized vector icons (`rt_plot.icons` / `icons.json`).
5. **L4 — Labels & Split Pills:** Framed horizontal/rotated capsule pills (`pill`, default for edges) or two-pass haloed text (`normal`, default for stations and zones), optional `badge` prefixes (`"{badge} · {text}"` in `normal` or `[ badge | text ]` in `pill`) across stations, zones, and edges, and automatic bulk corridor bundle pills with split-cap negative count chips (`[ label | N ]`).

---

## 2. Coordinate Grid & Lattice Routing

Nodes sit on an odd-r pointy-top hexagonal lattice (`grid.r = 26.0` default):

- Horizontal spacing: $DX = \sqrt{3} \cdot r \approx 45.03\text{ px}$
- Vertical row step: $DY = 1.5 \cdot r = 39.0\text{ px}$
- Odd rows shift right by $+0.5 \cdot DX$: $x = (\text{col} + \text{shift}) \cdot DX$, $y = \text{row} \cdot DY$
- Two rows vertical (`col` constant, parity preserved) yield exact $90^\circ$; steps of `(±1, ±2)` or `(±0.5, ±1)` parity-matched yield exact $\pm 60^\circ / \pm 120^\circ$.
- Bidirectional tracks sharing two endpoints use `lane` offsets (`lane_step = 9.5px`) perpendicular to edge direction and opposite `label_side` placement (`top` vs. `bottom`, or `left` vs. `right`).
- Relation labels rotate upright along their exact span bearing (`(-90°, +90°]`, i.e., `0°`, `±60°`, or `+90°`) by default (`layout.label.rotate: true`, independent of `style`).

---

## 3. Semantic Link Families & Line Styles

Color is strictly reserved for 7 semantic Web-Linking families plus 2 supporting infrastructure/anti-pattern categories defined in [`tokens.json`](tokens.json):

| Family Key | Label | Relations | Line Style |
| :--- | :--- | :--- | :--- |
| `conformity` | Conformity & Typing | `profile`, `schema:hasPart`, `type` | solid (`declared`) |
| `conneg` | Content Negotiation | `alternate` | solid (`declared`) |
| `identity` | Identity & Citation | `cite-as`, `self`, `canonical` | solid (`declared`) |
| `description` | Description & Service | `describedby`, `describes`, `service-desc`, `service-doc`, `service-meta`, `status` | solid / dashed |
| `structure` | Structure & Membership | `collection`, `item` | solid (`declared`) |
| `lifecycle` | Lifecycle & Versioning | `latest-version`, `predecessor-version`, `version-history` | solid (`declared`) |
| `discovery` | Linksets & Discovery | `linkset`, `api-catalog`, `rs:ln` | solid / dashed |
| `transport` | HTTP & Crawl Mechanics | `redirect`, `robots`, `loc` | dotted (`transport`) |
| `deprecated` | Deprecated Anti-pattern | `deprecated` | short-dash (`deprecated`) |

Every pattern and the Master Legend (`rt-cartography-legend`) render in dual polarity (`light` and dark `-inverse`) using surface tokens `#ffffff`/`#0b1c30`. Both variants emit static literal hex colors inside `<style>` rules scoped to each diagram's unique `#<svg-id>` (plus suffixed `<defs>` IDs) so multiple inline SVGs coexist on one page without style or mask collisions, while `rsvg-convert`, Inkscape, and browsers match identically. See [`CSS.md`](CSS.md) for the full CSS class and override reference.

---

## 4. Station Symbology (`rt_plot.icons` / `icons.json`)

13 normalized geometric icons centered in `[-8.5, +8.5]` represent pure resource types:

`resource`, `concept`, `representation`, `pid`, `profile`, `metadata`, `linkset`, `api`, `subset`, `catalog`, `sitemap`, `robots`, `version`.

Station modifiers (`+` / `-` / `?`) alter styling independently of type:
- `type+` (`style: hub`): double lace rim with corner pins.
- `type-` (`style: deprecated`): dashed crimson rim with muted resource icon (`opacity: 0.46`).
- `type?` (`style: missing`): dashed muted rim with `?` corner badge and muted icon (`opacity: 0.42`).

Running `rt-plot render` (or `python3 cartography/render_map.py`) exports `cartography/icons.json` automatically alongside [`tokens.json`](tokens.json) so downstream TypeScript viewers (`webmap-ER`, `stitch`) can share identical colors, dash styles, and station glyphs.

---

## 5. Declarative Map Schema (`maps/*.map.yaml`)

Maps follow the `rt-linkmap/v1` dialect documented in [`SCHEMA.md`](SCHEMA.md) and validated by [`map.schema.json`](map.schema.json):

- `schema`, `id`, `title`, optional `class`, `layout: { spacing, text_scale, margin, label: { style, rotate, bundle } }`, and `theme: { class, families, css }`.
- `zones` (optional mapping): `zone_id -> { id?, class?, shape: hex | hex_hull | rect, center? | nodes? | cells?, radius? | pad?, expand?, shade, family?, state?, label? }`.
- `nodes` (mapping): `station_id -> { id?, class?, at: [col, row], type: "<type>[+|-|?]", style?, state?, badge?, indicator?, label? }`.
- `edges` (mapping): `"from->to" -> "<type>" | { id?, class?, type, params?, family?, style?, state?, label?, route?, lane? } | [...]` (supporting compass steps, `..` bridge markers, `$` label markers, automatic corridor bundling, and `lane: k/N` / `{ at-start, at-end }` overrides).

---

## 6. Package Architecture (`rt-plot`), Linting & Future Interoperability

The cartography engine lives in the self-contained Python package [`src/rt_plot/`](../src/rt_plot):

- `rt_plot.tokens` — loads [`tokens.json`](tokens.json) palettes, styles, and semantic `rel` → `family` lookup.
- `rt_plot.model` — parses `rt-linkmap/v1` YAML with unique-key enforcement, compass routes, `$` markers, and automatic corridor bundling.
- `rt_plot.lattice` — 60° *tullegrond* coordinate math, `px`/`dx` units, `k/N` slot offsets, hex-rim trimming, filleting, honeycomb half-plane clipping, and crossing/OBB geometry primitives.
- `rt_plot.layout` — single source of truth computing station positions, spans, chevrons, label OBBs, `spacing`/`text_scale`, and automatic label-aware margins.
- `rt_plot.validate` — automated linter verifying semantic references, 60°/90° lattice angles, zero edge crossings, and zero label overlaps.
- `rt_plot.render_svg` & `rt_plot.render_legend` — deterministic 5-layer SVG serialization and `rsvg-convert` PNG export.

```bash
PYTHONPATH=src python3 -m rt_plot check --strict
PYTHONPATH=src python3 -m rt_plot render
# Compatibility entrypoint:
python3 cartography/render_map.py [--svg-only] [--map STEM]
```

> **TypeScript Package (`@radical-transparency/rt-plot`):** Located in [`packages/rt-plot/`](../packages/rt-plot), the isomorphic TypeScript implementation bundles `tokens.json` and `icons.json`, implements the full `rt-linkmap/v1` parser/serializer/validator/layout/SVG pipeline (plus `data-*` attributes, render-time `focus` filtering, and a `@radical-transparency/rt-plot/mermaid` external diagram plugin), and is cross-verified by a Python↔TypeScript parity test suite across all maps.

Open [`preview.html`](preview.html) to inspect light/dark polarity switching, didactic YAML language examples, and side-by-side pattern comparisons, or launch the interactive TypeScript editor in [`playground/index.html`](playground/index.html) (`packages/rt-plot-playground/`).
