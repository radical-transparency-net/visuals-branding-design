# Radical Transparency — Visuals, Branding & Design

Canonical visual identity assets, procedural generators, design specifications, and reusable agent skills for the **Radical Transparency Network** (`radical-transparency.net`).

---

## Repository Structure

```text
visuals-branding-design/
├── .nojekyll                  # Serve static HTML/SVG/PNG/JSON directly on GitHub Pages
├── index.html                 # Static GitHub Pages landing index linking all asset suites
├── AGENTS.md                  # Authoritative AI agent directives
├── CLAUDE.md                  # Pointer to AGENTS.md for Claude Code
├── GEMINI.md                  # Pointer to AGENTS.md for Gemini CLI
├── lace_core.py               # Shared procedural Bruges lace geometry & ribbon/mesh engine
├── lace_font.py               # Hex-grid fixed-width geometric lace font (A-Z, space, -, .)
├── pyproject.toml             # `rt-plot` Python package & CLI (`rt-plot render`, `rt-plot check`)
├── src/
│   └── rt_plot/               # Modular hex-lace cartography engine, layout & linter
├── tests/                     # Unit & integration tests (`python3 -m unittest`)
├── .agents/
│   ├── rules/                 # Repository-wide branding & verification rules
│   └── skills/                # Reusable skills for procedural SVG & verification
├── logo/
│   ├── DESIGN.md              # Conceptual rationale, geometry, and technical specs
│   ├── generate_logo.py       # Deterministic procedural SVG + PNG/ICO generator
│   ├── preview.html           # Interactive multi-scale & contrast workbench
│   ├── rt-logo.svg            # Master responsive monochrome SVG (#000000 on transparent)
│   ├── rt-logo-inverse.svg    # Master responsive inverse SVG (#ffffff on transparent)
│   ├── favicon.svg            # Auto light/dark SVG favicon (prefers-color-scheme)
│   ├── favicon.ico            # Multi-size ICO (16x16, 32x32, 48x48)
│   ├── apple-touch-icon.png   # 180x180 iOS touch icon on #f8f9ff surface
│   ├── svg/                   # Fixed-LOD static SVGs (xl, m, s, xs + inverse)
│   └── png/                   # Transparent PNG exports matched to each LOD tier
└── slideware/
    ├── DESIGN.md              # Slideware geometry, tiling invariants & asset specs
    ├── generate_slideware.py  # Deterministic slideware SVG + PNG generator
    ├── preview.html           # Interactive slideware, seam-tile & corner-drape workbench
    ├── svg/                   # Monochrome light & -inverse transparent SVGs
    └── png/                   # High-resolution transparent PNG exports
└── cartography/
    ├── DESIGN.md              # 60-degree hex-lace transit cartography spec & boundaries
    ├── SCHEMA.md              # Declarative `rt-linkmap/v1` YAML language reference
    ├── map.schema.json        # JSON Schema (Draft 2020-12) for `*.map.yaml`
    ├── tokens.json            # Shared color, surface, style, and grid tokens
    ├── icons.py               # Compatibility shim re-exporting from `rt_plot.icons`
    ├── icons.json             # Auto-exported JSON icon dictionary
    ├── render_map.py          # Compatibility shim delegating to `rt_plot.cli`
    ├── preview.html           # Interactive light/dark pattern gallery & YAML showcase
    ├── maps/                  # Declarative YAML pattern specifications (*.map.yaml)
    ├── examples/              # Didactic YAML language showcase maps (*.map.yaml)
    ├── svg/                   # Generated light & -inverse vector diagrams
    └── png/                   # Rasterized PNG exports for verification
└── diagrams/
    ├── DESIGN.md              # Grammar B & C UML + 60-deg lattice styling rules
    ├── generate_diagrams.py   # Deterministic UML overview & metamodel SVG/PNG generator
    ├── preview.html           # Interactive light/dark UML diagram preview
    ├── svg/                   # Light & -inverse SVG exports (overview, profile-subjects)
    └── png/                   # Rasterized PNG exports for verification
```

---

## Quick Usage

### Responsive Logo (`<img>` or CSS `background-image`)
Embed `logo/rt-logo.svg` (or `logo/rt-logo-inverse.svg` on dark surfaces) via `<img>`, `<object>`, or CSS `background-image`. Internal `@media (max-width: ...)` rules evaluate against the rendered image dimensions and automatically switch optical detail tiers (`>160px`, `<=160px`, `<=72px`, `<=34px`).

```html
<img src="/logo/rt-logo.svg" alt="Radical Transparency Network" width="128" height="128" />
```

> **Note on inline `<svg>`:** When inlining SVG markup directly into a DOM document, `@media` queries evaluate against the viewport rather than the element box. Use `<img>` or wrap inline SVG in a CSS `@container` context.

### Modern Favicon Stack
```html
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="alternate icon" href="/favicon.ico" sizes="any" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
```

---

## Regenerating Assets

Requirements: Python 3.9+, `PyYAML` (`yaml`), `rsvg-convert` (`librsvg2-bin`), and `Pillow` (`PIL`).

```bash
python3 logo/generate_logo.py
python3 slideware/generate_slideware.py
python3 diagrams/generate_diagrams.py
PYTHONPATH=src python3 -m rt_plot check --strict
PYTHONPATH=src python3 -m rt_plot render
PYTHONPATH=src python3 -m unittest discover -s tests -v
```

(`python3 cartography/render_map.py` remains available as a compatibility entrypoint.)

To regenerate only the SVG masters and static variants without rendering PNG/ICO binaries:

```bash
python3 logo/generate_logo.py --svg-only
python3 slideware/generate_slideware.py --svg-only
python3 diagrams/generate_diagrams.py --svg-only
python3 cartography/render_map.py --svg-only
```
