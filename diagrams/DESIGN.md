# Minimalist Architecture & Domain Diagrams (`diagrams/`)

Deterministic UML diagram generators for architectural overview and conceptual domain modeling diagrams supporting the Radical Transparency specifications without overloading the Web Link-Graph hex-lace grammar ([`cartography/DESIGN.md`](../cartography/DESIGN.md)).

---

## 1. Design Philosophy: Brand Coherence Without Reinventing UML

Rather than converting UML class models or standards landscapes into hexagonal stations and RFC 8288 link-relation threads, these diagrams preserve **canonical UML semantics** while adopting four quiet visual elements from the Radical Transparency design system:

1. **Dual-Polarity Surfaces:** `#ffffff` (light) and `#0b1c30` (`-inverse`) canvas backgrounds with matching haloed labels, generated with static literal colors for consistent `rsvg-convert` and browser rendering.
2. **Ghosted 60° *Tullegrond*:** Subtle radial-faded hexagonal mesh backdrop (`build_backdrop_mesh` from `rt_plot`) tying the diagrams visually to `logo/`, `slideware/`, and `cartography/`.
3. **Typography:** `Plus Jakarta Sans` for headings and UML package tabs; `JetBrains Mono` for class names, pattern cards, stereotypes (`«identifies»`, `«is a»`, `«conformsTo»`), and cardinalities.
4. **60° Lattice Routing (`{0°, ±60°, ±90°, ±120°, 180°}`):** Every connector bends cleanly along *tullegrond* bearings using `build_filleted_path`, verified automatically via `is_lattice_angle`.

---

## 2. Included Grammars

### `rt-patterns-overview` (Grammar B — UML Package / Dependency Map)
- **Domain:** Foundational IANA/IETF/sitemaps/ResourceSync/Signposting specifications and their dependency relationships with `RT-P01`–`RT-P10`.
- **Palette Discipline:** All five external standards packages use **neutral monochrome slate/linen** frames (no rainbow package hues competing with `cartography/` link-family colors). One calm **RT Brand Accent** (`#0051d5` light / `#6ea8ff` dark) identifies the `RADICAL TRANSPARENCY PATTERN SUITE (RT-P01 – RT-P10)` container and its 10 pattern cards.
- **Edges:** Dashed UML dependency arrows (`----▶`) routed through clean inter-column alleys and horizontal bus lanes with halo underlays where tracks cross.

### `rt-patterns-profile-subjects` (Grammar C — UML Class Diagram)
- **Domain:** Conceptual metamodel distinguishing resource-level vs. representation-level profile conformity (`URI`, `Resource`, `Profile`, `Representation`).
- **UML Notation:** Sharp rectangular classes, hollow generalization triangles (`«is a»`), solid navigation arrows (`«identifies»`), and filled composition diamonds (`1..*`).
- **Prose-Matched Conformities:** Keeps the explicit **blue** (`Resource —«conformsTo»→ Profile`) and **red/crimson** (`Representation —«conformsTo»→ Profile`) arrows referenced directly in `rt-patterns-overview.md`, mirrored in the dual-tone accent bar atop `Profile`.

---

## 3. Regeneration & Verification

```bash
python3 diagrams/generate_diagrams.py             # light & -inverse SVGs + PNGs
python3 diagrams/generate_diagrams.py --svg-only  # SVGs only
PYTHONPATH=src python3 -m unittest discover -s tests -v
```
