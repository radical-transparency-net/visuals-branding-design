import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_ICONS,
  DEFAULT_TOKENS,
  computeLayout,
  extendIcons,
  hexToPx,
  isLatticeAngle,
  mergeTokens,
  parseMapObject,
  parseMapYaml,
  parseTokens,
  renderLegendSvg,
  renderMapSvg,
  resolveFamily,
  serializeMapYaml,
  stepCompass,
  validateMap,
} from "../src/index.js";
import { createRtLinkmapMermaidPlugin, extractRtLinkmapSource } from "../src/mermaid.js";

describe("rt-plot TypeScript unit tests", () => {
  it("rejects duplicate keys in YAML mappings", () => {
    const dupYaml = `
schema: rt-linkmap/v1
id: dup
title: Dup
nodes:
  a: { at: [0, 0], type: resource }
edges:
  a->a: rel/self
  a->a: rel/profile
`;
    assert.throws(() => parseMapYaml(dupYaml), /duplicate|unique/i);
  });

  it("maintains odd-r lattice angles and compass steps", () => {
    const r = 26.0;
    const [x0, y0] = hexToPx(0, 4, r);
    const [nc, nr] = stepCompass(0, 4, "NE", 4);
    assert.deepEqual([nc, nr], [2, 0]);
    const [x1, y1] = hexToPx(nc, nr, r);
    assert.equal(isLatticeAngle(x1 - x0, y1 - y0), true);
  });

  it("supports pill labels, bulk bundles, member overrides, missing nodes, and chevron suppression", () => {
    const yaml = `
schema: rt-linkmap/v1
id: ts-pill-bundle
title: TS Pill & Bundle
layout:
  label:
    style: pill
    bundle: auto
nodes:
  hub:
    at: [5, 6]
    type: resource+
    label: { text: "weblink", pos: W, style: pill }
  ls1: { at: [0, 3], type: linkset }
  ls2: { at: [2, 0], type: linkset }
  ls3: { at: [4, 1], type: linkset }
  alt1: { at: [12, 4], type: representation }
  alt2: { at: [12, 8], type: representation }
  solo: { at: [5, 10], type: pid? }
edges:
  hub->ls1: { type: rel/linkset, route: ["3NW"] }
  hub->ls2: { type: rel/linkset, route: ["3NW"] }
  hub->ls3: { type: rel/linkset, route: ["3NW"] }
  hub->alt1: { type: rel/alternate, route: ["6E"], label: { bundle: named_grp, seg: 0, badge: ALT, count: 2 } }
  hub->alt2: { type: rel/alternate, route: ["6E"], label: { bundle: named_grp, seg: 0 } }
  hub->solo: { type: rel/canonical?, label: { bundle: false } }
`;
    const spec = parseMapYaml(yaml);
    assert.equal(spec.stations.solo!.style, "missing");
    const report = validateMap(spec);
    assert.equal(report.strictOk, true, JSON.stringify(report.issues));
    assert.ok(report.layout);
    const pairs = report.layout.bundleLabels
      .map((bl) => [bl.label.text, bl.label.badgeText ?? null, bl.label.countText ?? null])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    assert.deepEqual(pairs, [
      ["rel=alternate", "ALT", "2"],
      ["rel=linkset", null, "3"],
    ]);

    const svg = renderMapSvg(spec, { theme: "light", layout: report.layout });
    assert.match(svg, /bundle-label-pill/);
    assert.match(svg, /pill-count-cap/);
    assert.match(svg, /pill-badge-cap/);
    assert.match(svg, /node-hex-missing/);
    assert.match(svg, /station-label-pill/);
    assert.match(svg, /id="rt-plot-ts-pill-bundle-light"/);
  });

  it("supports custom tokens/icons, focus dimming, data-* attributes, and YAML round-trip", () => {
    const customIcons = extendIcons({
      agent: '<circle class="icon-fill" cx="0" cy="0" r="4"/>',
    });
    const customTokens = mergeTokens(DEFAULT_TOKENS, {
      nodeTypes: {
        agent: { label: "Agent", description: "Execution agent" },
      },
    });

    const spec = parseMapObject(
      {
        id: "prov-ts",
        title: "PROV TS",
        layout: { label: { style: "pill" } },
        theme: {
          families: {
            prov_flow: {
              label: "PROV Flow",
              types: ["prov:wasInformedBy"],
              light: "#a62c4b",
              dark: "#f07896",
            },
          },
        },
        zones: {
          z1: {
            shape: "hex_hull",
            nodes: ["a1", "a2"],
            family: "prov_flow",
            label: { badge: "STEP", text: "Flow", style: "pill", edge: "NE", side: "outside" },
          },
        },
        nodes: {
          ag: {
            at: [0, 2],
            type: "agent",
            badge: { text: "AGENT", pos: "N" },
            label: { text: "wrx-long-name", pos: "W", max_chars: 8 },
          },
          a1: { at: [4, 2], type: "concept" },
          a2: { at: [9, 2], type: "concept", state: "dimmed" },
        },
        edges: {
          "a1->ag": { type: "prov:wasInformedBy" },
          "a2->a1": { type: "prov:wasInformedBy", state: "dimmed" },
        },
      },
      customTokens,
    );

    const report = validateMap(spec, customTokens, customIcons);
    assert.equal(report.strictOk, true, JSON.stringify(report.issues));
    assert.ok(report.layout);
    assert.equal(report.layout.stations.ag!.label?.text, "wrx-l...");

    const svgFocused = renderMapSvg(spec, {
      theme: "dark",
      tokens: customTokens,
      icons: customIcons,
      layout: report.layout,
      focus: { stations: ["ag"] },
    });
    assert.match(svgFocused, /data-station-id="ag"/);
    assert.match(svgFocused, /data-zone-id="z1"/);
    assert.match(svgFocused, /zone-pill/);
    assert.match(svgFocused, /zone-pill-badge-bg/);
    assert.match(svgFocused, /opacity="0\.22"/);

    const yamlRoundTrip = serializeMapYaml(spec);
    const reparsed = parseMapYaml(yamlRoundTrip, customTokens);
    const layout2 = computeLayout(reparsed, customTokens);
    assert.equal(layout2.width, report.layout.width);
    assert.equal(layout2.height, report.layout.height);
    assert.deepEqual(
      layout2.threads.map((t) => t.pathD),
      report.layout.threads.map((t) => t.pathD),
    );
  });

  it("renders valid legend SVG in light and dark modes", () => {
    for (const theme of ["light", "dark"] as const) {
      const svg = renderLegendSvg(DEFAULT_TOKENS, theme, DEFAULT_ICONS);
      assert.match(svg, /^<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      assert.match(svg, /Missing \/ Expected \(type\?\)/);
    }
  });

  it("provides a working Mermaid external diagram plugin", async () => {
    const plugin = createRtLinkmapMermaidPlugin();
    const sample = `rt-linkmap dark
schema: rt-linkmap/v1
id: mermaid-demo
title: Mermaid Demo
nodes:
  a: { at: [0, 0], type: resource }
  b: { at: [4, 0], type: profile }
edges:
  a->b: rel/profile
`;
    assert.equal(plugin.detector(sample), true);
    assert.equal(plugin.detector("flowchart LR\n A-->B"), false);
    const extracted = extractRtLinkmapSource(sample);
    assert.equal(extracted.theme, "dark");

    const loaded = await plugin.loader();
    loaded.diagram.db.clear();
    loaded.diagram.parser.parse(sample);
    const parsed = loaded.diagram.db.getDiagram();
    assert.ok(parsed);
    assert.equal(parsed.spec.id, "mermaid-demo");
    assert.equal(parsed.theme, "dark");
  });

  it("supports station indicator, unified normal/pill badges, 8-way NESW, and legacy rejection", () => {
    const yamlText = `
schema: rt-linkmap/v1
id: indicator-ts
title: Indicator TS
zones:
  zpoly:
    shape: hex_hull
    nodes: [s_info, s_check]
    label: { badge: "Z1", text: "Zone", style: pill, edge: E, side: outside }
  zrect:
    shape: rect
    cells: [0, 0, 8, 4]
    label: { badge: "R0", text: "Rect", style: normal, pos: N, side: inside }
nodes:
  s_info: { at: [1, 1], type: resource, indicator: i, label: { badge: "S1", text: "Info", pos: W } }
  s_check: { at: [5, 1], type: profile, indicator: { icon: check, tone: ok, pos: SW }, badge: { text: "OK", pos: SE }, label: { badge: "S2", text: "Check", style: pill, pos: N } }
  s_hide: { at: [8, 1], type: pid?, indicator: false }
  s_x: { at: [1, 3], type: api, indicator: { icon: x, tone: danger, pos: NW } }
edges:
  s_info->s_check: { type: rel/profile, label: { badge: "P", text: "conforms", style: normal } }
`;
    const spec = parseMapYaml(yamlText);
    const report = validateMap(spec);
    assert.equal(report.strictOk, true, JSON.stringify(report.issues));
    assert.ok(report.layout);

    assert.ok(report.layout.zones[0]!.edgeMap);
    assert.ok("E" in report.layout.zones[0]!.edgeMap!);
    assert.equal(report.layout.zones[1]!.label?.text, "R0 · Rect");
    assert.equal(report.layout.stations.s_info!.label?.text, "S1 · Info");
    assert.equal(report.layout.stations.s_check!.label?.badgeText, "S2");
    assert.ok((report.layout.stations.s_check!.label?.splitBadgeW ?? 0) > 0);
    assert.equal(report.layout.threads[0]!.label?.text, "P · conforms");

    assert.ok(report.layout.stations.s_info!.indicatorCenter);
    assert.equal(report.layout.stations.s_check!.indicatorTone, "ok");
    assert.equal(spec.stations.s_check!.indicator && spec.stations.s_check!.indicator.pos, "SW");
    assert.equal(spec.stations.s_check!.badgePos, "SE");
    assert.equal(spec.stations.s_x!.indicator && spec.stations.s_x!.indicator.pos, "NW");
    assert.equal(report.layout.stations.s_hide!.indicatorCenter, null);
    assert.equal(report.layout.stations.s_hide!.missingBadgeCenter, null);

    const svg = renderMapSvg(spec, { theme: "dark", layout: report.layout });
    assert.match(svg, /data-icon="i"/);
    assert.match(svg, /data-icon="check"/);
    assert.match(svg, /data-icon="x"/);
    assert.match(svg, /station-pill-badge-bg/);
    assert.doesNotMatch(svg, /class="missing-q-bg"/);

    const serialized = serializeMapYaml(spec);
    assert.match(serialized, /indicator:/);
    assert.match(serialized, /badge: R0/);
    assert.match(serialized, /badge: S1/);
    const roundTrip = parseMapYaml(serialized);
    assert.equal(roundTrip.stations.s_hide!.indicator, false);
    assert.deepEqual(roundTrip.stations.s_check!.indicator, { icon: "check", tone: "ok", pos: "SW" });
    assert.equal(roundTrip.stations.s_info!.labelBadge, "S1");

    const bad = parseMapObject({
      id: "bad-tone",
      title: "Bad Tone",
      nodes: { a: { at: [0, 0], type: "resource", indicator: { icon: "i", tone: "invalid_tone" } } },
      edges: {},
    });
    const badRep = validateMap(bad);
    assert.equal(badRep.ok, false);

    for (const badStyle of ["halo", "split_pill"] as const) {
      const legacySpec = parseMapObject({
        id: `legacy-${badStyle}`,
        title: "Legacy Rejected",
        zones: { z: { shape: "rect", cells: [0, 0, 2, 2], label: { text: "Z", style: badStyle } } },
        nodes: { a: { at: [0, 0], type: "resource", badge: { text: "B", pos: "top" }, label: { text: "A", style: badStyle } } },
        edges: {},
      });
      const legacyRep = validateMap(legacySpec);
      assert.equal(legacyRep.ok, false);
    }

    // Legacy token keys (`relations`, `node_kinds`) and `rel=` stripping are not accepted
    const parsedLegacyTokens = parseTokens({
      version: "0.0.0",
      grid: { r: 26, node_r: 18.5, hub_r: 21.5, hub_outer_r: 26, lane_step: 9.5, fillet_r: 14, chevron_step: 45 },
      surfaces: {
        light: {
          bg: "#ffffff",
          card_bg: "#ffffff",
          ink: "#000000",
          muted: "#555555",
          mesh_stroke: "#000000",
          mesh_opacity: 0.1,
          mesh_pin_opacity: 0.1,
          node_fill: "#ffffff",
          node_rim: "#000000",
          zone_fill: "#000000",
          zone_opacities: [0.05],
          zone_border_opacity: 0.2,
          halo: "#ffffff",
        },
      },
      styles: { declared: { label: "Declared", stroke_width: 2.5, dasharray: null, chevron_scale: 1 } },
      families: { legacy_fam: { label: "Legacy", relations: ["profile"], light: "#111111", dark: "#eeeeee" } },
      node_kinds: { resource: { label: "Resource", description: "Res" } },
    });
    assert.deepEqual(parsedLegacyTokens.families.legacy_fam!.types, []);
    assert.deepEqual(parsedLegacyTokens.nodeTypes, {});
    assert.throws(() => resolveFamily(DEFAULT_TOKENS, "rel=profile"), /Cannot resolve link family/);
    assert.equal(resolveFamily(DEFAULT_TOKENS, "profile"), "conformity");
  });

  it("supports .. bridge routes, nested layout.label, theme.css, class/id, and multi-SVG isolation", async () => {
    const yaml = `
schema: rt-linkmap/v1
id: custom-css-map
class: [map-hero, highlighted]
title: Custom CSS & Bridge
layout:
  label: { style: pill, rotate: true, bundle: auto }
theme:
  css: |
    .featured-node .node-hex { stroke-width: 4px; }
  families:
    prov_flow:
      label: "PROV Flow"
      types: ["prov:wasInformedBy"]
      light: "#a62c4b"
      dark: "#f07896"
zones:
  z1:
    shape: hex_hull
    nodes: [a, b]
    class: "stage-zone"
    id: "zone-stage-1"
nodes:
  a: { at: [0, 0], type: resource+, class: [featured-node], label: { pos: W } }
  b: { at: [6, 4], type: profile, label: { style: normal, pos: E } }
edges:
  a->b: { type: "prov:wasInformedBy", route: [3E, "..", 1E], class: primary-link }
`;
    const spec = parseMapYaml(yaml);
    assert.equal(spec.layout.labelStyle, "pill");
    assert.equal(spec.layout.labelRotate, true);
    assert.equal(spec.layout.bundleLabels, "auto");
    assert.deepEqual(spec.cssClasses, ["map-hero", "highlighted"]);

    const rep = validateMap(spec);
    assert.equal(rep.strictOk, true, JSON.stringify(rep.issues));
    assert.ok(rep.layout);
    // .. bridge connects forward step (1,0) from a and backward step 1W from b (3,2)
    assert.equal(rep.layout.threads[0]!.rawGridPts.length, 4);

    // Multi-SVG isolation: same spec rendered with two distinct svgId options
    const svgA = renderMapSvg(spec, { theme: "light", svgId: "diag-one", layout: rep.layout });
    const svgB = renderMapSvg(spec, { theme: "dark", svgId: "diag-two", layout: rep.layout });
    assert.match(svgA, /<svg[^>]*id="diag-one"/);
    assert.match(svgA, /#diag-one \.featured-node \.node-hex/);
    assert.match(svgA, /#diag-one \.family-prov_flow/);
    assert.match(svgA, /id="layer-tullegrond-diag-one"/);
    assert.match(svgA, /id="zone-stage-1"/);
    assert.match(svgA, /class="station-node[^"]*featured-node"/);
    assert.match(svgB, /<svg[^>]*id="diag-two"/);
    assert.match(svgB, /id="layer-tullegrond-diag-two"/);
    assert.doesNotMatch(svgB, /id="layer-tullegrond-diag-one"/);

    // Concurrent Mermaid plugin draw() calls keep distinct diagrams isolated
    const plugin = createRtLinkmapMermaidPlugin();
    const loaded = await plugin.loader();
    const calls: Array<{ id: string; text: string }> = [
      {
        id: "mmd-1",
        text: "rt-linkmap\nschema: rt-linkmap/v1\nid: m1\ntitle: One\nnodes:\n  a: { at: [0, 0], type: resource }\n  b: { at: [3, 0], type: profile }\nedges:\n  a->b: rel/profile\n",
      },
      {
        id: "mmd-2",
        text: "rt-linkmap dark\nschema: rt-linkmap/v1\nid: m2\ntitle: Two\nnodes:\n  x: { at: [0, 0], type: linkset }\n  y: { at: [3, 0], type: api }\nedges:\n  x->y: rel/describedby\n",
      },
    ];
    for (const c of calls) {
      loaded.diagram.parser.parse(c.text);
    }
    const renderedHtml: Record<string, string> = {};
    const makeContainer = (id: string) => ({
      set innerHTML(val: string) {
        renderedHtml[id] = val;
      },
      querySelector: () => null,
    });
    const prevDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      getElementById: (id: string) => makeContainer(id),
      querySelector: (sel: string) => {
        const m = /id="([^"]+)"/.exec(sel);
        return m ? makeContainer(m[1]!) : null;
      },
    };
    try {
      await loaded.diagram.renderer.draw(calls[0]!.text, calls[0]!.id, "11.0");
      await loaded.diagram.renderer.draw(calls[1]!.text, calls[1]!.id, "11.0");
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
    assert.match(renderedHtml["mmd-1"] ?? "", /mmd-1-svg/);
    assert.match(renderedHtml["mmd-1"] ?? "", /data-station-id="a"/);
    assert.doesNotMatch(renderedHtml["mmd-1"] ?? "", /data-station-id="x"/);
    assert.match(renderedHtml["mmd-2"] ?? "", /mmd-2-svg/);
    assert.match(renderedHtml["mmd-2"] ?? "", /data-station-id="x"/);
    assert.doesNotMatch(renderedHtml["mmd-2"] ?? "", /data-station-id="a"/);
  });
});
