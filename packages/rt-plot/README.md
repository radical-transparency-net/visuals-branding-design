# `@radical-transparency/rt-plot`

Isomorphic TypeScript implementation of the **Radical Transparency 60° Hex-Lace Transit Cartography** (`rt-linkmap/v1`) engine. Shares canonical visual tokens (`cartography/tokens.json`), station icons (`cartography/icons.json`), and geometric/validation parity with the Python `rt-plot` reference package.

## Installation

```bash
npm install @radical-transparency/rt-plot
```

## Quick Start (Browser & Node)

```ts
import {
  parseMapYaml,
  validateMap,
  computeLayout,
  renderMapSvg,
  serializeMapYaml,
} from "@radical-transparency/rt-plot";

const spec = parseMapYaml(yamlText);
const report = validateMap(spec);
if (!report.ok) {
  throw new Error(report.errors.map((e) => e.message).join("\n"));
}

const svgLight = renderMapSvg(spec, { theme: "light", layout: report.layout ?? undefined });
const svgDark = renderMapSvg(spec, { theme: "dark", layout: report.layout ?? undefined });

// Re-export normalized YAML from programmatic MapSpec objects:
const yamlOut = serializeMapYaml(spec);
```

## Interactive Filtering & `data-*` Hooks

Rendered SVG elements carry semantic `data-*` attributes (`data-station-id`, `data-node-type`, `data-style`, `data-state`, `data-edge-index`, `data-src`, `data-tgt`, `data-family`, `data-bundle-id`, `data-zone-id`). Pass `focus` to dim non-matching elements at render time without mutating `MapSpec`:

```ts
const focusedSvg = renderMapSvg(spec, {
  theme: "dark",
  focus: {
    stations: ["weblink"],
    zones: ["conneg_zone"],
  },
});
```

## Custom Tokens & Icons (e.g. PROV Workflows)

```ts
import { DEFAULT_TOKENS, mergeTokens, extendIcons, parseMapYaml, renderMapSvg } from "@radical-transparency/rt-plot";

const tokens = mergeTokens(DEFAULT_TOKENS, {
  families: {
    prov_flow: {
      label: "PROV Control Flow",
      types: ["prov:wasInformedBy"],
      light: "#a62c4b",
      dark: "#f07896",
    },
  },
  nodeTypes: {
    agent: { label: "Software Agent", description: "Execution agent" },
  },
});

const icons = extendIcons({
  agent: '<circle class="icon-fill" cx="0" cy="0" r="4.5"/>',
});
```

## Mermaid External Diagram Plugin

```ts
import mermaid from "mermaid";
import { rtLinkmapDiagram } from "@radical-transparency/rt-plot/mermaid";

await mermaid.registerExternalDiagrams([rtLinkmapDiagram]);
```

Then in Markdown:

````markdown
```rt-linkmap
schema: rt-linkmap/v1
id: example
title: "Example"
layout:
  label:
    style: pill
    bundle: auto
nodes: ...
edges: ...
```
````

Every rendered SVG receives an isolated `#<svg-id>` scope and suffixed `<defs>` IDs so multiple `rt-linkmap` Mermaid diagrams (light, dark, custom `theme.css`) render side-by-side without collisions. See [`cartography/CSS.md`](../../cartography/CSS.md) for the CSS class reference.
