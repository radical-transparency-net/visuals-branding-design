import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_TOKENS,
  hexToPx,
  parseMapYaml,
  validateMap,
} from "@radical-transparency/rt-plot";
import { decodeMapFromHash, encodeMapToHash } from "../src/core/exportUtils.js";
import {
  computeAutoLatticeRoute,
  formatCompactStep,
  pxToNearestHex,
} from "../src/core/hexMath.js";
import {
  mermaidToYaml,
  yamlToMermaid,
  yamlToMermaidFence,
} from "../src/core/mermaidSync.js";
import {
  addEdge,
  addStation,
  addZone,
  commitSpec,
  deleteAnchor,
  insertEdgeWaypoint,
  moveStation,
  promoteWaypointToAnchor,
  renameAnchor,
  renameStation,
  updateZone,
  upsertCustomFamily,
} from "../src/core/mutations.js";

describe("playground core hexMath, mutations, mermaidSync & exportUtils", () => {
  it("snaps pixel coordinates back to the exact odd-r hex cell", () => {
    const gridR = 26.0;
    for (const [c, r] of [
      [0, 0],
      [3, 1],
      [5, 4],
      [-2, 3],
      [7, -1],
    ] as const) {
      const [px, py] = hexToPx(c, r, gridR);
      assert.deepEqual(pxToNearestHex(px + 2.5, py - 1.5, gridR), [c, r]);
    }
    assert.equal(formatCompactStep([0, 4], [2, 0], gridR), "4NE");
    assert.equal(formatCompactStep([2, 2], [5, 2], gridR), "3E");
  });

  it("computes auto lattice routes that always pass off_lattice validation", () => {
    const gridR = 26.0;
    const baseSpec = parseMapYaml(`
schema: rt-linkmap/v1
id: auto-route-test
title: Auto Route Test
nodes:
  a: { at: [1, 1], type: resource }
  b: { at: [6, 4], type: profile }
  c: { at: [2, 6], type: metadata }
edges: {}
`);
    const routeAB = computeAutoLatticeRoute([1, 1], [6, 4], gridR);
    assert.ok(routeAB.length >= 1);
    const { spec: withAB } = addEdge(baseSpec, "a", "b", { route: routeAB, gridR });
    const { spec: withAC } = addEdge(withAB, "a", "c", { gridR });
    const { spec: committed } = commitSpec(withAC);
    const rep = validateMap(committed, DEFAULT_TOKENS);
    const offLattice = rep.issues.filter((i) => i.code === "off_lattice");
    assert.equal(offLattice.length, 0, JSON.stringify(offLattice));
  });

  it("supports station/edge/waypoint/anchor/zone/family mutations and round-trips", () => {
    let spec = parseMapYaml(`
schema: rt-linkmap/v1
id: mut-test
title: Mutation Test
layout:
  label_style: pill
  bundle_labels: auto
nodes:
  hub: { at: [2, 2], type: resource+ }
  leaf: { at: [6, 2], type: profile }
edges:
  hub->leaf: rel/profile
`);

    const addedSt = addStation(spec, 6, 4, { id: "meta_1", nodeType: "metadata" });
    spec = addedSt.spec;
    spec = moveStation(spec, "meta_1", 7, 5);
    spec = renameStation(spec, "meta_1", "meta_doc");
    assert.ok(spec.stations.meta_doc);
    assert.equal(spec.stations.meta_doc.col, 7);

    const addedEdge = addEdge(spec, "hub", "meta_doc", { rawType: "rel/describedby" });
    spec = addedEdge.spec;
    spec = insertEdgeWaypoint(spec, addedEdge.edgeIndex, 0, 5, 2);

    const { spec: committed1 } = commitSpec(spec);
    const promoted = promoteWaypointToAnchor(committed1, addedEdge.edgeIndex, 0, "east_hub");
    spec = promoted.spec;
    spec = renameAnchor(spec, "east_hub", "east_bus");
    assert.ok(spec.anchors.east_bus);
    assert.ok(spec.threads[addedEdge.edgeIndex]!.rawRoute.includes("@east_bus"));

    const zoned = addZone(spec, { shape: "hex_hull", nodes: ["leaf", "meta_doc"] });
    spec = updateZone(zoned.spec, zoned.zoneId, { family: "description", label_badge: "META", label: "Docs" });
    spec = upsertCustomFamily(spec, "prov_flow", {
      label: "PROV Flow",
      relations: ["prov:wasInformedBy"],
      light: "#a62c4b",
      dark: "#f07896",
    });

    const { spec: finalSpec, yaml } = commitSpec(spec);
    assert.match(yaml, /east_bus/);
    assert.match(yaml, /prov_flow/);
    assert.equal(finalSpec.zones.length, 1);

    // Deleting anchor inlines its coordinates into edges safely
    const { spec: afterDelAnc } = commitSpec(deleteAnchor(finalSpec, "east_bus"));
    assert.equal(Object.keys(afterDelAnc.anchors).length, 0);
    assert.ok(afterDelAnc.threads[addedEdge.edgeIndex]!.route.length >= 1);
  });

  it("round-trips Mermaid header/YAML and shareable URL hash with Unicode", () => {
    const sampleYaml = "schema: rt-linkmap/v1\nid: x\ntitle: \"X ×4\"\nnodes:\n  a: { at: [0, 0], type: resource }\nedges: {}\n";
    const mmd = yamlToMermaid(sampleYaml, "dark");
    assert.match(mmd, /^rt-linkmap dark\n/);
    const fence = yamlToMermaidFence(sampleYaml, "light");
    assert.match(fence, /^```mermaid\nrt-linkmap\n/);
    const extracted = mermaidToYaml(mmd);
    assert.equal(extracted.theme, "dark");
    assert.equal(extracted.yamlText.trim(), sampleYaml.trim());

    const hash = encodeMapToHash(sampleYaml, "dark");
    const decoded = decodeMapFromHash(hash);
    assert.ok(decoded);
    assert.equal(decoded.theme, "dark");
    assert.equal(decoded.yamlText, sampleYaml);
  });
});
