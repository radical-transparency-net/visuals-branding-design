import { rtLinkmapDiagram } from "@radical-transparency/rt-plot/mermaid";
import mermaid from "mermaid";

interface DemoCase {
  id: string;
  title: string;
  description: string;
  dark?: boolean;
  source: string;
  _target?: HTMLElement;
}

const DEMOS: DemoCase[] = [
  {
    id: "demo-light-bridge",
    title: "1. Light Theme — Bridge Routes (..), Indicators & Bundles",
    description:
      "Inline rt-linkmap rendered in light polarity using '..' bridge routes, station indicators, and auto-bundled pill labels.",
    source: `rt-linkmap
schema: rt-linkmap/v1
id: mermaid-demo-light
title: "Mermaid Light Demo"
layout:
  spacing: 1.05
  label:
    bundle: auto
nodes:
  hub:
    at: [1, 2]
    type: resource+
    badge: { text: "P01", pos: N }
    indicator: { icon: check, tone: ok, pos: NE }
    label: { text: "<resource>", pos: W }
  prof_a:
    at: [6, 0]
    type: profile
    label: { text: "<profile-a>", pos: E }
  prof_b:
    at: [6, 4]
    type: profile?
    label: { text: "<profile-b>", pos: E }
edges:
  hub->prof_a:
    type: rel/profile
    route: [2E, .., 1E]
  hub->prof_b:
    type: rel/profile?
    route: [2E, .., 1E]
`,
  },
  {
    id: "demo-dark-concurrent",
    title: "2. Dark Theme (Concurrent on Same Page)",
    description:
      "Rendered simultaneously via `rt-linkmap dark` on the same HTML document with independent #svg-id CSS scoping and suffixed mesh-fade-mask IDs.",
    dark: true,
    source: `rt-linkmap dark
schema: rt-linkmap/v1
id: mermaid-demo-dark
title: "Mermaid Dark Demo"
layout:
  spacing: 1.05
  text_scale: 1.05
nodes:
  api:
    at: [1, 2]
    type: api+
    label: { text: "<api-root>", pos: W }
  cat:
    at: [6, 2]
    type: catalog+
    indicator: { icon: lock, tone: discovery, pos: NE }
    label: { text: "<api-catalog>", pos: E }
edges:
  api->cat:
    type: rel/api-catalog
  cat->api:
    type: rel/item
`,
  },
  {
    id: "demo-css-override",
    title: "3. Custom CSS Override (`theme.css`, `class`, `id`)",
    description:
      "Demonstrates entity-level `class`/`id` selectors and `theme.css` overrides scoped automatically to this SVG without affecting the diagrams above.",
    source: `rt-linkmap
schema: rt-linkmap/v1
id: mermaid-demo-css
title: "Mermaid CSS Override Demo"
class: editorial-callout
theme:
  families:
    prov_flow:
      label: "PROV Flow"
      types: ["prov:wasInformedBy"]
      light: "#a62c4b"
      dark: "#f07896"
  css: |
    .highlight-station .node-hex { fill: #fef3c7; stroke: #b45309; stroke-width: 2.8; }
    .bold-edge .thread-path { stroke-width: 3.8; }
    #focus-zone .zone-box { stroke: #0f766e; stroke-opacity: 0.85; stroke-dasharray: none; }
zones:
  z1:
    id: focus-zone
    shape: rect
    cells: [4, 0, 7, 4]
    shade: 1
    label: { text: "Custom Zone", pos: N }
nodes:
  src:
    at: [1, 2]
    type: concept
    class: highlight-station
    badge: { text: "SRC", pos: N }
    label: { text: "Step A", pos: S }
  tgt:
    at: [5, 2]
    type: representation
    label: { text: "Output", pos: E }
edges:
  src->tgt:
    type: prov:wasInformedBy
    class: bold-edge
`,
  },
];

async function init() {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "loose",
  });
  await mermaid.registerExternalDiagrams([rtLinkmapDiagram]);

  const grid = document.getElementById("demo-grid");
  if (!grid) return;

  for (const demo of DEMOS) {
    const card = document.createElement("section");
    card.className = demo.dark ? "card dark-card" : "card";

    const h2 = document.createElement("h2");
    h2.textContent = demo.title;
    const desc = document.createElement("p");
    desc.textContent = demo.description;

    const inner = document.createElement("div");
    inner.className = "diagram-grid";

    const target = document.createElement("div");
    target.className = "mermaid-target";

    const pre = document.createElement("pre");
    pre.textContent = demo.source;

    inner.append(target, pre);
    card.append(h2, desc, inner);
    grid.appendChild(card);
    demo._target = target;
  }

  // Render all 3 concurrently to exercise multi-diagram safety
  await Promise.all(
    DEMOS.map(async (demo) => {
      const { svg } = await mermaid.render(demo.id, demo.source);
      if (demo._target) demo._target.innerHTML = svg;
    }),
  );
}

void init();
