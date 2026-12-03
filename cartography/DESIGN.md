# 60° Hex-Lace Transit Cartography (`cartography/`)

Design specification for the declarative Radical Transparency link-graph cartography system. Combines the Bruges bobbin-lace 60-degree *tullegrond* lattice (`lace_core.py`) with Harry Beck transit-map legibility for both specification diagrams (`RT-P01`–`RT-P09`) and programmatic link-graph viewers (`webmap-ER`, `stitch`).

---

## 1. Visual Stack Architecture (5 Layers)

Every generated diagram composes five deterministic SVG layers from bottom to top:

1. **L0 — Monochrome Honeycomb Zones (Optional):** Lattice-snapped 6-half-plane pointy-top polygons (`shape: hex` or `hex_hull`) with dashed borders and neutral slate opacity steps (`shade: 0, 1, 2` in [`tokens.json`](tokens.json)). Zone walls snap upward to integer multiples of $DX / 2$ along the six pointy-top normals (`E`, `SE`, `SW`, `W`, `NW`, `NE`), keeping all boundary edges coaxial with the *tullegrond* lattice (`90°` and `±30°`). Nested zones (`outermost -> innermost`) produce cumulative progressive shading without encoding color semantics, and zone labels rotate upright along a chosen bounding edge (`label_edge`, `label_side`, `label_t`). Zones are omitted in compact specification diagrams where uncluttered transit tracks read clearest.
2. **L1 — Ghosted *Tullegrond* Backdrop:** Pointy-top 60-degree hex mesh aligned to node centers (`0.7px` hairline + `1.05px` vertex pins) masked by an invariant radial fade (`#ffffff` center to `#282828` edge). Rendered above zones so the zones read as linen panels beneath the lace mesh.
3. **L2 — Transit Threads & Chevrons:** Filleted polylines routed along native lattice bearings (`0°`, `±60°`, `±120°`, `90°`), trimmed flush to source/target hex boundaries (`lace_core.bisect_boundary`), terminated by docking beads, and annotated with haloed chevrons spaced rhythmically along straight spans (`chevron_step: 45px`).
4. **L3 — Hexagonal Station Nodes:** Single-rim hexes (`node_r: 18.5`) for leaf resources and double-rim interchange hexes (`hub: true`, `hub_r: 21.5`, `hub_outer_r: 26.0`) with corner pin-dots for central hubs, housing standardized vector icons (`icons.py` / `icons.json`).
5. **L4 — Haloed Labels:** Literal two-pass SVG haloed labels (`-halo` stroke under foreground text for universal `rsvg-convert` and browser fidelity) rendered in monospace (`rel-label` rotated along span angles; `uri-label` placed on compass offsets).

---

## 2. Coordinate Grid & Lattice Routing

Nodes sit on an odd-r pointy-top hexagonal lattice (`grid.r = 26.0` default):

- Horizontal spacing: $DX = \sqrt{3} \cdot r \approx 45.03\text{ px}$
- Vertical row step: $DY = 1.5 \cdot r = 39.0\text{ px}$
- Odd rows shift right by $+0.5 \cdot DX$: $x = (\text{col} + \text{shift}) \cdot DX$, $y = \text{row} \cdot DY$
- Two rows vertical (`col` constant, parity preserved) yield exact $90^\circ$; steps of `(±1, ±2)` or `(±0.5, ±1)` parity-matched yield exact $\pm 60^\circ / \pm 120^\circ$.
- Bidirectional tracks sharing two endpoints use `lane` offsets (`lane_step = 9.5px`) perpendicular to edge direction and opposite `label_side` placement (`top` vs. `bottom`, or `left` vs. `right`).
- Relation labels rotate upright along their exact span bearing (`(-90°, +90°]`, i.e., `0°`, `±60°`, or `+90°`) by default (`label_rotate: true`).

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

Every pattern and the Master Legend (`rt-cartography-legend`) render in dual polarity (`light` and dark `-inverse`) using surface tokens `#ffffff`/`#0b1c30`. Both variants emit static literal hex colors so `rsvg-convert`, Inkscape, and browsers match without CSS custom-property discrepancies.

---

## 4. Station Symbology (`icons.py` / `icons.json`)

14 normalized geometric icons centered in `[-8.5, +8.5]` represent resource roles:

`resource`, `concept`, `representation`, `pid`, `profile`, `metadata`, `linkset`, `api`, `subset`, `catalog`, `sitemap`, `robots`, `version`, `deprecated`.

Running `cartography/render_map.py` exports `cartography/icons.json` automatically alongside [`tokens.json`](tokens.json) so downstream TypeScript viewers (`webmap-ER`, `stitch`) can share identical colors, dash styles, and station glyphs.

---

## 5. Declarative Map Schema (`maps/*.map.yaml`)

Each map defines:

- `id`, `title`, optional `grid.r`, and `padding: {left, right, top, bottom}`
- `zones` (optional): `[{id, label, shape: hex | hex_hull | rect, center? | nodes? | cells?, radius? | pad?, expand?: {E, SE, SW, W, NW, NE}, shade, label_edge?, label_side?, label_t?}]`
- `nodes`: mapping `node_id -> {col, row, kind, hub?, badge?, label, label_pos, label_dx?, label_dy?}`
- `edges`: `[{from, to, rel, family?, style?, lane?, route?: [[c, r], ...], label_seg?, label_t?, label_side?, label_offset?, label_rotate?}]`

### Intentional Exclusion: `RT-P10`

Pattern `RT-P10` (*Detached Local Storage*) depicts non-addressable local filesystem / cold-storage artifacts outside HTTP link resolution. It is intentionally omitted from the web hex-lace grammar to preserve the conceptual boundary between dereferenceable web graphs and detached storage.

---

## 6. Regeneration & Preview

```bash
python3 cartography/render_map.py
python3 cartography/render_map.py --svg-only
```

Open [`preview.html`](preview.html) in a browser to inspect light/dark polarity switching and side-by-side comparisons against legacy spec diagrams.
