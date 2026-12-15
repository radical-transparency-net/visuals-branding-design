# Declarative Link-Graph Map Schema (`rt-linkmap/v1`)

Specification for the declarative YAML map language consumed by `rt-plot` (`cartography/maps/*.map.yaml` and `cartography/examples/*.map.yaml`).
The schema separates **domain semantics** (resource types, typed web-link relations, style modifiers) from **layout hints** (odd-r hex-lattice coordinates, relative compass routes, label placement) and **theme/CSS hooks** (`theme.families`, `theme.css`, `class`, `id`), enforcing **unique mapping keys** across `nodes`, `zones`, and `edges`.

Formal machine validation is provided by [`map.schema.json`](map.schema.json) alongside the geometric/collision linter `rt-plot check --strict`. For SVG CSS class styling and multi-diagram isolation, see [`CSS.md`](CSS.md).

---

## 1. Top-Level Structure & Coordinate Lattice

```yaml
schema: rt-linkmap/v1
id: rt-p01-profile-declaration
title: "RT-P01: Profile Declaration"
class: my-diagram-theme          # Optional CSS class string or list on root <svg>

# Optional diagram-level layout settings:
layout:
  spacing: 1.0                   # multiplier on tokens.json base cell radius (r=26px)
  text_scale: 1.0                # independent scale factor for labels
  margin: 38px                   # scalar or { top, right, bottom, left } in px or dx
  label:
    style: pill                  # pill (default) | normal (legacy alias: halo)
    rotate: true                 # true (default) | false — aligns labels with track angle
    bundle: false                # false (default) | auto

# Optional styling & custom family definitions:
theme:
  class: custom-surface          # optional extra CSS class(es) on root <svg>
  families: {}                   # custom link families (mapping family_key -> { label?, types[], light, dark })
  css: ""                        # optional raw CSS rules (automatically scoped to #<svg-id>)

anchors: {}                      # Optional named routing anchor points on the odd-r lattice
bundles: {}                      # Optional overrides for named or auto bulk predicate bundles
zones: {}                        # Optional L0 honeycomb/rectangular zones (mapping)
nodes: {}                        # Required station mapping: station_id -> Station
edges: {}                        # Required link mapping: "from->to" -> Edge | [Edge, ...]
```

### Legacy Aliases (Supported on Parse)
- `layout.label_style` and `layout.bundle_labels` are accepted as legacy flat aliases for `layout.label.style` and `layout.label.bundle`.
- `halo` is accepted as a legacy alias for `normal`.
- Top-level `families:` is accepted as a legacy alias for `theme.families`.
- `families.<key>.relations` is accepted as a legacy alias for `theme.families.<key>.types`.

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
| `type` | string | yes | — | One of the **13 pure resource types** in [`tokens.json`](tokens.json) (or custom registered types), with optional trailing modifier: `+` (`style: hub`, double lace rim), `-` (`style: deprecated`, dashed crimson rim), or `?` (`style: missing`, dashed muted rim + `?` indicator). |
| `style` | enum | no | from `type` suffix | Explicit override: `normal`, `hub`, `deprecated`, or `missing`. |
| `state` | enum | no | `"normal"` | Visual state: `normal`, `dimmed`, or `highlighted`. |
| `id` | string | no | `null` | Optional DOM `id` attribute on the station `<g>` element. |
| `class` | string \| string[] | no | `[]` | Optional custom CSS class(es) on the station `<g>` and its label group. |
| `badge` | string \| object | no | `null` | Short text tag on the hex rim: scalar (`pos: NE`, auto-shifts to `N` when an `indicator` occupies `NE`) or `{ text, pos: N\|NE\|E\|SE\|S\|SW\|W\|NW }`. Legacy `corner`/`top` map to `NE`/`N`. |
| `indicator` | string \| object \| `false` | no | auto (`?` when `missing`) | Compact circular status icon: string (`i`, `?`, `!`, `check`, `x`, `lock`, `clock`, or 1–2 char glyph), `{ icon, tone?, pos? }` (`pos`: `N\|NE\|E\|SE\|S\|SW\|W\|NW`, default `NE`), or `false` to hide default `?` on `missing` stations. Legacy alias: `info_pill`. |
| `label` | string \| object | no | `""` | Shorthand string (defaults to `pos: N`) or `{ text, pos?, align?, style?, max_chars? }`. |

**`badge` vs. `indicator`:**
- **`badge`** renders a rectangular/rounded **text tag** (e.g., `"AGENT"`, `"STEP 1"`, `"P01"`).
- **`indicator`** renders a compact **circular status icon** (`i`, `?`, `!`, `check`, `x`, `lock`, `clock`) with semantic color `tone` (`muted` | `ink` | `ok` | `warn` | `danger` | any link family key).

**Station `label` object options:**
- `text`: label string (`\n` wraps multi-line).
- `pos`:
  - Compass string: `N | NE | E | SE | S | SW | W | NW`.
  - Direct offset from station center: `[x, y]` in `px` or `dx` (e.g., `[-30px, 24px]`).
  - Compass + nudge: `[compass, dx, dy]` (e.g., `[SW, -4px, 6px]`).
- `align`: `left | center | right` (defaults automatically from `pos`).
- `style`: `normal` (default for stations) or `pill` (framed capsule label). Legacy alias: `halo`.
- `max_chars`: optional per-line truncation limit with `...`.

---

## 3. Transit Threads (`edges."<from>-><to>"`)

Edges are declared as a mapping keyed by `"<from>-><to>"`. When multiple directed links share the exact same `(from, to)` pair, provide a **YAML list** under that key (duplicate keys in the mapping are rejected). A single-string value is treated as shorthand for `{ type: "<string>" }`.

### 3.1 Semantic `type` & `style` Modifiers

`type` uses `<category>/<subtype>[?|-]` or a registered CURIE (`<prefix>:<term>`):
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
| `<prefix>:<term>` (CURIE) | from `theme.families` | from family | `<prefix>:<term>` |

Custom link families are configured under `theme.families.<key>`:
```yaml
theme:
  families:
    prov_flow:
      label: "PROV Control Flow"
      types: ["prov:wasInformedBy"]   # matches edge `type` values (legacy alias: `relations`)
      light: "#a62c4b"
      dark: "#f07896"
```

### 3.2 Edge `label`, `route` (Compass Steps, `..`, `@anchor`, `$`), `bundles`, and Lanes

- **`id` & `class`**: optional DOM `id` and CSS class(es) applied to both the edge `<g>` and its label `<g>`.
- **`label`**: omit for automatic default; `false` or `""` to suppress; string for text override; or `{ text?, seg?, at?, side?, offset?, rotate?, align?, style?, bundle?, count?, dx?, dy? }`:
  - `style`: `pill` (default via `layout.label.style`, framed capsule with chevron clearance underneath) or `normal` (two-pass haloed text).
  - `rotate`: boolean (defaults to `layout.label.rotate` = `true`, independent of `style`, aligning labels upright along the segment tangent).
  - `bundle`: `auto` (default when `layout.label.bundle: auto`), `false` (opt-out), or a named bundle ID (`"<group-id>"`).
  - `count`: integer override or `false` to omit the multiplicity count badge on a bundled pill.
- **Route Elements (`route: [...]`)**:
  - **Compass steps**: e.g. `4NE`, `3NW`, `1S` stepping forward from `from`.
  - **`..` (Gap/Bridge marker)**: splits route into prefix steps (resolved forward from `from`) and suffix steps (resolved backward from `to` as the final arrival steps into `to`, e.g., `[1N, .., 1N]` steps `1N` out of `from`, bridges across, and arrives `1N` into `to`). Shared prefix/suffix steps auto-bundle without explicit anchors.
  - **`@<anchor_id>`**: optional named shared lattice junction declared under top-level `anchors.<id>` (`[col, row]`, `{ at: [col, row] }`, or `{ from: <station_id>, step/steps: [...] }`). Useful when multiple edges share an arbitrary multi-branch waypoint that is not directly derived from a simple compass prefix/suffix.
  - **Absolute `[col, row]`** and **inline `$` span marker** (places `label.seg` on the span immediately following `$`).
- **Bulk Corridor Bundling (`layout.label.bundle: auto` & `bundles:`)**:
  - Merges ≥2 edges sharing a departing or arriving corridor (including shared `@anchor` or `..` junctions) with identical `(family, style, label, state)` into one bundled label centered across their parallel lanes.
  - Bundled `pill` labels render with a split negative count chip (`[ label | N ]`); `normal` bundles render `label (N)`.
  - Top-level `bundles.<id>` accepts `{ id?, class?, text?, at?, side?, offset?, rotate?, style?, count?, dx?, dy? }` to override any named or auto-generated bundle ID (e.g., `auto-depart-<src>-1`, `auto-arrive-<tgt>-1`).
- **Automatic Corridor Bundling & `lane: k/N` or `{ at-start, at-end }`**:
  - Opposite pairs (`A->B` and `B->A`) and shared collinear prefix/suffix corridors automatically receive non-crossing symmetric lanes.
  - For automatic fan-out / fan-in corridors, the unshared endpoint automatically centers (`lane_end = 0` for fan-out, `lane = 0` for fan-in) so tracks step out cleanly into station centers.
  - Shorthand `lane: k/N` applies the same slot to both ends; `{ at-start?, at-end? }` overrides each endpoint independently.

**Lane Ordering Convention (`1/N` to `N/N`):**  
Looking along the edge's direction of travel (`from → to`), slots order from **`1/N` (left of travel / negative offset)** to **`N/N` (right of travel / positive offset)**. On a station hex rim, departing lanes (`at-start`) run **clockwise** (`1/N → N/N`), whereas arriving lanes (`at-end`) run **counter-clockwise** so a uniform `lane: k/N` stays on the same side of the track without crossing itself:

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

## 4. Monochrome & Tinted Zones (`zones.<id>`, Optional)

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `id` / `class` | string / string[] | `null` / `[]` | Optional DOM `id` and CSS class(es) on the zone `<g>`. |
| `shape` | enum | `"hex_hull"` | `hex`, `hex_hull`, or `rect`. |
| `nodes` / `cells` | array | `[]` | Station IDs and/or `[col, row]` cells enclosed by `hex_hull` (or `[c0, r0, c1, r1]` for `rect`). |
| `center` / `radius` | `[c, r]` / length | — | Center cell and radius (`dx` or `px`) for `shape: hex`. |
| `pad` / `expand` | length / map | `1dx` | Hull padding (`px` or `dx`) and optional per-normal `{E, SE, SW, W, NW, NE}`. |
| `shade` | integer | `0` | Cumulative opacity tier `0`, `1`, or `2`. |
| `family` | string | `null` | Optional semantic link family tint (`tokens.json` or `theme.families`). |
| `state` | enum | `"normal"` | Visual state: `normal`, `dimmed`, or `highlighted`. |
| `label` | string \| object | `""` | String or `{ text, badge?, style?: text \| split_pill, edge?, side?, pos?, at?, offset?, rotate?, align? }`. For `rect` zones, `pos` uses `N \| NE \| E \| SE \| S \| SW \| W \| NW` (legacy `TL \| TR \| BL \| BR` accepted). On `hex`/`hex_hull` edges, labels rotate upright along the edge tangent by default (`rotate: true`). |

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
