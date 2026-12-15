# Declarative Link-Graph Map Schema (`rt-linkmap/v1`)

Specification for the declarative YAML map language consumed by `rt-plot` (`cartography/maps/*.map.yaml` and `cartography/examples/*.map.yaml`).
The schema separates **domain semantics** (resource types, typed web-link relations, style modifiers) from **layout hints** (odd-r hex-lattice coordinates, relative compass routes, label placement), and enforces **unique mapping keys** across `nodes`, `zones`, and `edges`.

Formal machine validation is provided by [`map.schema.json`](map.schema.json) alongside the geometric/collision linter `rt-plot check --strict`.

---

## 1. Top-Level Structure & Coordinate Lattice

```yaml
schema: rt-linkmap/v1
id: rt-p01-profile-declaration
title: "RT-P01: Profile Declaration"

# Optional diagram-level layout settings:
layout:
  spacing: 1.0        # multiplier on tokens.json base cell radius (r=26px)
  text_scale: 1.0     # independent scale factor for labels
  margin: 38px        # scalar or { top, right, bottom, left } in px or dx
  label_style: halo   # halo (default) | pill
  bundle_labels: false # false (default) | auto

families: {}          # Optional custom link family overrides (e.g. PROV CURIEs)
anchors: {}           # Optional named routing anchor points on the odd-r lattice
bundles: {}           # Optional overrides for named bulk predicate bundles
zones: {}             # Optional L0 honeycomb/rectangular zones (mapping)
nodes: {}             # Required station mapping: station_id -> Station
edges: {}             # Required link mapping: "from->to" -> Edge | [Edge, ...]
```

### Odd-R Pointy-Top Lattice (`at: [col, row]`)

Stations sit on an **odd-r** pointy-top hexagonal lattice (`col` horizontal X, `row` vertical Y):
- Horizontal column spacing: `DX = sqrt(3) * r` (`~45.03px` at `spacing: 1.0`).
- Vertical row step: `DY = 1.5 * r` (`39.0px` at `spacing: 1.0`).
- **Odd-row half-cell shift:** odd rows (`row % 2 != 0`) shift **right by `+0.5 * DX`** relative to even rows.

### CSS-Like Length Units (`px` and `dx`)

Dimension fields (`layout.margin`, `zones.*.pad`, `zones.*.radius`, `zones.*.expand`, `label.offset`, `label.pos` coordinates/nudges) accept explicit units:
- **`<n>px`**: exact SVG user-space units (`38px`, `-4px`).
- **`<n>dx`** (or bare number): multiples of cell width `DX` (`1dx`, `0.85`).

---

## 2. Stations (`nodes.<id>`)

| Field | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `at` | `[col, row]` | yes | — | Lattice coordinates (`col` horizontal, `row` vertical). |
| `type` | string | yes | — | One of the **13 pure resource types** in [`tokens.json`](tokens.json) (or custom registered types), with optional trailing modifier: `+` (`style: hub`, double lace rim), `-` (`style: deprecated`, dashed crimson rim), or `?` (`style: missing`, dashed muted rim + `?` badge). |
| `style` | enum | no | from `type` suffix | Explicit override: `normal`, `hub`, `deprecated`, or `missing`. |
| `state` | enum | no | `"normal"` | Visual state: `normal`, `dimmed`, or `highlighted`. |
| `badge` | string \| object | no | `null` | Compact pill badge: string (corner) or `{ text, pos: corner \| top }`. |
| `info_pill` | string \| object \| `false` | no | auto (`?` when `missing`) | Top-right circular icon pill: string (`i`, `?`, `!`, `check`, `x`, `lock`, `clock`, or custom 1–2 char glyph), `{ icon, tone? }`, or `false` to hide default `?` on `missing` stations. |
| `label` | string \| object | no | `""` | Shorthand string (defaults to `pos: N`) or `{ text, pos?, align?, style?, max_chars? }`. |

**Station `info_pill` options:**
- Shorthand string or `icon`: preset (`i`/`info`, `?`/`question`, `!`/`warn`, `check`/`✓`, `x`/`×`, `lock`, `clock`) or custom 1–2 character symbol.
- `tone` (optional): `muted` | `ink` | `ok` | `warn` | `danger` | any link family key (e.g. `conformity`, `conneg`, `identity`, `description`, `structure`, `lifecycle`, `discovery`). Defaults to `muted` on `missing` stations and `ink` otherwise.
- `false`: suppresses the automatic `?` pill on `missing` (`type?`) stations.

**Station `label` object options:**
- `text`: label string (`\n` wraps multi-line).
- `pos`:
  - Compass string: `N | NE | E | SE | S | SW | W | NW`.
  - Direct offset from station center: `[x, y]` in `px` or `dx` (e.g., `[-30px, 24px]`).
  - Compass + nudge: `[compass, dx, dy]` (e.g., `[SW, -4px, 6px]`).
- `align`: `left | center | right` (defaults automatically from `pos`).
- `style`: `halo` (default) or `pill` (framed capsule label).
- `max_chars`: optional per-line truncation limit with `...`.

---

## 3. Transit Threads (`edges."<from>-><to>"`)

Edges are declared as a mapping keyed by `"<from>-><to>"`. When multiple directed links share the exact same `(from, to)` pair, provide a **YAML list** under that key (duplicate keys in the mapping are rejected). A single-string value is treated as shorthand for `{ type: "<string>" }`.

### 3.1 Semantic `type` & `style` Modifiers

`type` uses `<category>/<subtype>[?|-]`:
- Optional trailing `?` sets `style: inferred` (dashed + muted opacity); trailing `-` sets `style: deprecated` (crimson short-dash).

| `type` Syntax | Resolved Family | Default Style | Default Label |
| :--- | :--- | :--- | :--- |
| `rel/<relation>` | from `tokens.json` | `declared` (solid) | `rel=<relation>` (or `rel=<relation>;\n<params>`) |
| `rel/<relation>?` | from `tokens.json` | `inferred` (dashed, muted) | `rel=<relation>` |
| `redirect[/<code>]` | `transport` | `transport` (dotted) | `HTTP <code> Location: ...` or `HTTP Location: ...` |
| `redirect-` | `deprecated` | `deprecated` | Override via `label` (e.g. `"«no more»"`) |
| `robots/derived` | `transport` | `transport` | `"derived /robots.txt"` |
| `robots/sitemap` | `transport` | `transport` | `"Sitemap:"` |
| `robots` | `transport` | `transport` | `""` (unlabelled crawl edge) |
| `sitemap/loc` | `transport` | `transport` | `"<loc>"` |
| `rs/ln` | `discovery` | `declared` | `'rs:ln rel="*"'` |
| `<prefix>:<term>` (CURIE) | from `families` | from family | `<prefix>:<term>` |

### 3.2 Edge `label`, `route` (Compass Steps, `@anchor`, `$`), and Lanes

- **`label`**: omit for automatic default; `false` or `""` to suppress; string for text override; or `{ text?, seg?, at?, side?, offset?, rotate?, align?, style?, bundle?, count?, dx?, dy? }`:
  - `style`: `halo` (inherits `layout.label_style`, default `halo`) or `pill` (horizontal capsule centered on the track with automatic chevron clearance underneath).
  - `bundle`: `auto` (default when `layout.bundle_labels: auto`), `false` (opt-out), or a named bundle ID (`"<group-id>"`).
  - `count`: integer override or `false` to omit the `×N` suffix on a bundled pill.
- **`anchors` & `route`**:
  - Top-level `anchors.<id>` accepts `[col, row]`, `{ at: [col, row] }`, or `{ from: <station_id>, step/steps: [...] }`.
  - `route` elements support relative compass steps (`4NE`), `@<anchor_id>` references, absolute `[col, row]`, and inline `$` span marker.
- **Bulk corridor bundling (`layout.bundle_labels: auto`)**:
  - Merges ≥2 edges sharing a departing or arriving corridor (including shared `@anchor` junctions) with identical `(family, style, label, state)` into one `<label> ×N` pill centered across their parallel lanes.
  - Top-level `bundles.<id>` accepts `{ text?, at?, side?, offset?, style?, count?, dx?, dy? }` to tune named or auto bundles.
- **Automatic corridor bundling & `lane: k/N` or `{ at-start, at-end }`**:
  - Opposite pairs (`A->B` and `B->A`) and shared collinear prefix/suffix corridors automatically receive non-crossing symmetric lanes.
  - Shorthand `lane: k/N` (e.g., `1/2`, `2/3`, or `1/1` centered) applies the same slot to both ends of the edge.
  - To fan out cleanly into centered station arrivals (or merge into a corridor from centered departures), pass a mapping `lane: { at-start?, at-end? }`; any omitted or `null` endpoint defaults to centered (`1/1` / `0`).

**Lane Ordering Convention (`1/N` to `N/N`):**  
Looking along the edge's direction of travel (`from → to`), slots always order from **`1/N` (left of travel / negative offset)** to **`N/N` (right of travel / positive offset)**. On a station hex rim, departing lanes (`at-start`) run **clockwise** (`1/N → N/N`), whereas arriving lanes (`at-end`) run **counter-clockwise** so a uniform `lane: k/N` stays on the same side of the track without crossing itself:

| Travel Bearing | `1/N` (Left of Travel) | `N/N` (Right of Travel) |
| :--- | :--- | :--- |
| `E` (→) | Top (`N`) | Bottom (`S`) |
| `SE` (↘) | Upper-right (`NE`) | Lower-left (`SW`) |
| `S` (↓) | Right (`E`) | Left (`W`) |
| `SW` (↙) | Lower-right (`SE`) | Upper-left (`NW`) |
| `W` (←) | Bottom (`S`) | Top (`N`) |
| `NW` (↖) | Lower-left (`SW`) | Upper-right (`NE`) |
| `N` (↑) | Left (`W`) | Right (`E`) |
| `NE` (↗) | Upper-left (`NW`) | Lower-right (`SE`) |

---

## 4. Monochrome Honeycomb Zones (`zones.<id>`, Optional)

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `shape` | enum | `"hex_hull"` | `hex`, `hex_hull`, or legacy `rect`. |
| `nodes` / `cells` | array | `[]` | Station IDs and/or `[col, row]` cells enclosed by `hex_hull`. |
| `center` / `radius` | `[c, r]` / length | — | Center cell and radius (`dx` or `px`) for `shape: hex`. |
| `pad` / `expand` | length / map | `1dx` | Hull padding (`px` or `dx`) and optional per-normal `{E, SE, SW, W, NW, NE}`. |
| `shade` | integer | `0` | Cumulative opacity tier `0`, `1`, or `2`. |
| `family` | string | `null` | Optional semantic link family tint (`tokens.json` or map `families`). |
| `state` | enum | `"normal"` | Visual state: `normal`, `dimmed`, or `highlighted`. |
| `label` | string \| object | `""` | String or `{ text, badge?, style?: text \| split_pill, edge?, side?, pos?, at?, offset?, align? }` (`pos: TL \| TR \| BL \| BR` for `rect` zones). |

---

## 5. 60° *Tullegrond* Odd-R Step Reference

| Bearing | Direction | Compass Step | Same-parity `Δrow = ±2` | `Δrow = ±1` (even row) | `Δrow = ±1` (odd row) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `0°` / `180°` | E / W | `1E` / `1W` | — (`Δrow = 0`, `(±1, 0)`) | — | — |
| `+90°` / `-90°` | S / N | `1S` / `1N` | `(0, +2)` / `(0, -2)` | *not lattice* | *not lattice* |
| `-60°` (NE) | up-right | `2NE` (`1NE` = 1 row) | `(+1, -2)` | `(0, -1)` | `(+1, -1)` |
| `+60°` (SE) | down-right | `2SE` (`1SE` = 1 row) | `(+1, +2)` | `(0, +1)` | `(+1, +1)` |
| `-120°` (NW) | up-left | `2NW` (`1NW` = 1 row) | `(-1, -2)` | `(-1, -1)` | `(0, -1)` |
| `+120°` (SW) | down-left | `2SW` (`1SW` = 1 row) | `(-1, +2)` | `(-1, +1)` | `(0, +1)` |

Any segment deviating from `{0°, ±60°, ±90°, ±120°, 180°}` is flagged by `rt-plot check --strict`.
