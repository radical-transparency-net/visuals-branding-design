import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_TOKENS,
  computeLayout,
  hexToPx,
  isLatticeAngle,
  parseMapYaml,
  validateMap,
} from "@radical-transparency/rt-plot";
import { decodeMapFromHash, encodeMapToHash } from "../src/core/exportUtils.js";
import {
  axialToOddR,
  computeAutoLatticeRoute,
  formatCompactStep,
  oddRToAxial,
  pxToNearestHex,
  shiftOddRCell,
} from "../src/core/hexMath.js";
import {
  computeBundleLabelGhosts,
  computeEdgeLabelGhosts,
  computeStationLabelGhosts,
  resolveBundleLabelDrag,
  resolveEdgeLabelDrag,
  resolveStationLabelDrag,
} from "../src/core/labelDragMath.js";
import {
  mermaidToYaml,
  yamlToMermaid,
  yamlToMermaidFence,
} from "../src/core/mermaidSync.js";
import {
  addEdge,
  addStation,
  addZone,
  collectZoneContents,
  commitSpec,
  deleteAnchor,
  insertEdgeWaypoint,
  moveStation,
  moveZoneWithContents,
  promoteWaypointToAnchor,
  renameAnchor,
  renameStation,
  updateStation,
  updateZone,
  upsertCustomFamily,
} from "../src/core/mutations.js";
import { computeZoneLabelGhosts, resolveZoneLabelDrag } from "../src/core/zoneLabelMath.js";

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
  label:
    style: pill
    bundle: auto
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
      types: ["prov:wasInformedBy"],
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

  it("computes zone label ghosts, resolves edge/side/offset drag, and persists station infoPill", () => {
    let spec = parseMapYaml(`
schema: rt-linkmap/v1
id: zone-ghost-test
title: Zone Ghost Test
zones:
  z1:
    shape: hex_hull
    nodes: [a, b]
    label: { badge: "RT", text: "Group", style: split_pill, edge: E, side: outside, offset: 16px }
nodes:
  a: { at: [2, 2], type: resource }
  b: { at: [5, 2], type: profile }
edges:
  a->b: rel/profile
`);
    const rep = validateMap(spec, DEFAULT_TOKENS);
    assert.ok(rep.layout);
    const zl = rep.layout.zones[0]!;
    const ghosts = computeZoneLabelGhosts(zl, rep.layout.textScale);
    assert.equal(ghosts.length, 12); // 6 hex edges x 2 sides

    const neOut = ghosts.find((g) => g.key === "NE:outside");
    assert.ok(neOut);
    // Drag outward along NE normal by 28px
    const dragged = resolveZoneLabelDrag(
      [neOut.anchorX + neOut.nx * 28, neOut.anchorY + neOut.ny * 28],
      zl,
      rep.layout.textScale,
    );
    assert.ok(dragged);
    assert.equal(dragged.edge, "NE");
    assert.equal(dragged.side, "outside");
    assert.equal(dragged.offsetPx, 28);
    assert.equal(dragged.patch.label_offset, "28px");

    // Drag inside along W normal
    const wIn = ghosts.find((g) => g.key === "W:inside");
    assert.ok(wIn);
    const draggedIn = resolveZoneLabelDrag(
      [wIn.anchorX - wIn.nx * 24, wIn.anchorY - wIn.ny * 24],
      zl,
      rep.layout.textScale,
    );
    assert.ok(draggedIn);
    assert.equal(draggedIn.edge, "W");
    assert.equal(draggedIn.side, "inside");

    // Station indicator mutation round-trip (plus rect zone 8-way NESW & .. bridge round-trip)
    spec = updateStation(spec, "a", { indicator: { icon: "check", tone: "ok", pos: "SE" } });
    const { spec: committed, yaml } = commitSpec(spec);
    assert.match(yaml, /indicator:/);
    assert.deepEqual(committed.stations.a!.indicator, { icon: "check", tone: "ok", pos: "SE" });

    const rectSpec = parseMapYaml(`
schema: rt-linkmap/v1
id: rect-nesw
title: Rect NESW
zones:
  rz: { shape: rect, cells: [0, 0, 4, 2], label: { text: "Step", pos: NE } }
nodes:
  a: { at: [1, 1], type: resource }
  b: { at: [6, 2], type: profile }
edges:
  a->b: { type: rel/profile, route: [1E, "..", 1W] }
`);
    const rectLay = computeLayout(rectSpec, DEFAULT_TOKENS);
    assert.equal(rectLay.zones[0]!.shape, "rect");
    const rGhosts = computeZoneLabelGhosts(rectLay.zones[0]!, rectLay.textScale);
    assert.equal(rGhosts.length, 16); // 8 NESW x 2 sides
    assert.ok(rGhosts.some((g) => g.key === "N:inside"));
    assert.ok(rGhosts.some((g) => g.key === "SE:outside"));
    assert.ok(rectLay.threads[0]!.spans.length >= 2);
  });

  it("shifts odd-r cells via axial coordinates preserving 60-degree lattice angles", () => {
    const gridR = 26.0;
    for (const [c, r] of [
      [0, 0],
      [3, 1],
      [5, 4],
      [-2, -1],
      [-1, -2],
    ] as const) {
      const [q, ar] = oddRToAxial(c, r);
      assert.deepEqual(axialToOddR(q, ar), [c, r]);
    }

    // Diagonal 60-deg edge from (2, 2) -> (2, 3) shifted by an odd Δrow delta [2, 2] -> [4, 5]
    const pA = shiftOddRCell([2, 2], [2, 2], [4, 5]);
    const pB = shiftOddRCell([2, 3], [2, 2], [4, 5]);
    const [ax, ay] = hexToPx(pA[0], pA[1], gridR);
    const [bx, by] = hexToPx(pB[0], pB[1], gridR);
    assert.equal(isLatticeAngle(bx - ax, by - ay, 0.5), true);
  });

  it("moves a zone along with all enclosed stations, internal anchors, and waypoints", () => {
    const spec = parseMapYaml(`
schema: rt-linkmap/v1
id: zone-move-test
title: Zone Move Test
anchors:
  inner_anc: [5, 3]
zones:
  z1:
    shape: hex_hull
    nodes: [in1, in2]
    pad: 1dx
nodes:
  ext: { at: [1, 2], type: resource }
  in1: { at: [5, 2], type: representation }
  in2: { at: [6, 4], type: representation }
  unlisted_inside: { at: [6, 2], type: metadata }
edges:
  ext->in1: rel/alternate
  in1->in2:
    type: rel/profile
    route: [[5, 3]]
  in1->unlisted_inside:
    type: rel/describedby
    route: ["@inner_anc"]
`);
    const lay = computeLayout(spec, DEFAULT_TOKENS);
    const snap = collectZoneContents(spec, lay, "z1");
    assert.ok(snap.stationIds.includes("in1"));
    assert.ok(snap.stationIds.includes("in2"));
    assert.ok(snap.stationIds.includes("unlisted_inside"));
    assert.ok(!snap.stationIds.includes("ext"));
    assert.deepEqual(snap.anchorIds, ["inner_anc"]);
    assert.equal(snap.waypoints.length, 1);

    const moved = moveZoneWithContents(spec, snap, [5, 2], [7, 5]);
    assert.deepEqual([moved.stations.ext!.col, moved.stations.ext!.row], [1, 2]);
    assert.deepEqual([moved.stations.in1!.col, moved.stations.in1!.row], [7, 5]);

    // Check internal edge in1->in2 and in1->unlisted_inside still stay on 60°/90° lattice
    const movedLay = computeLayout(moved, DEFAULT_TOKENS);
    const [x1, y1] = hexToPx(moved.stations.in1!.col, moved.stations.in1!.row, movedLay.gridR);
    const [x2, y2] = hexToPx(moved.stations.in2!.col, moved.stations.in2!.row, movedLay.gridR);
    const [ax, ay] = hexToPx(moved.anchors.inner_anc!.col, moved.anchors.inner_anc!.row, movedLay.gridR);
    assert.equal(isLatticeAngle(ax - x1, ay - y1, 0.5), true);
    assert.equal(isLatticeAngle(x2 - ax, y2 - ay, 0.5), true);
  });

  it("computes and magnet-snaps ghosts for station, edge, and bundle labels", () => {
    const spec = parseMapYaml(`
schema: rt-linkmap/v1
id: label-ghosts-test
title: Label Ghosts Test
layout:
  label:
    style: pill
    bundle: auto
anchors:
  fan: [4, 2]
nodes:
  hub: { at: [1, 2], type: resource+, label: { text: "hub", pos: W, style: pill } }
  a1: { at: [7, 0], type: profile }
  a2: { at: [7, 4], type: profile }
  solo: { at: [4, 4], type: metadata }
edges:
  hub->a1: { type: rel/profile, route: ["@fan"] }
  hub->a2: { type: rel/profile, route: ["@fan"] }
  hub->solo: { type: rel/describedby, route: ["3E"], label: { bundle: false } }
`);
    const lay = computeLayout(spec, DEFAULT_TOKENS);

    // Station ghosts (8 compass slots) & snap vs nudge
    const hubSl = lay.stations.hub!;
    const stGhosts = computeStationLabelGhosts(hubSl, lay.textScale);
    assert.equal(stGhosts.length, 8);
    const northGhost = stGhosts.find((g) => g.compass === "N")!;
    const snappedSt = resolveStationLabelDrag([northGhost.cx + 3, northGhost.cy - 2], hubSl, lay.textScale);
    assert.equal(snappedSt.patch.labelPos, "N");
    assert.deepEqual(snappedSt.patch.labelNudge, ["0px", "0px"]);

    const nudgedSt = resolveStationLabelDrag([northGhost.cx + 8, northGhost.cy - 22], hubSl, lay.textScale);
    assert.equal(nudgedSt.patch.labelPos, "N");
    assert.deepEqual(nudgedSt.patch.labelNudge, ["8px", "-22px"]);

    // Edge ghosts & magnet-snap
    const soloTl = lay.threads[2]!;
    const edgeGhosts = computeEdgeLabelGhosts(soloTl, lay.textScale);
    assert.ok(edgeGhosts.some((g) => g.key === "0:center"));
    const onTrack = edgeGhosts.find((g) => g.key === "0:center")!;
    const snappedEdge = resolveEdgeLabelDrag([onTrack.cx, onTrack.cy + 2], soloTl, lay.textScale);
    assert.ok(snappedEdge);
    assert.equal(snappedEdge.seg, 0);
    assert.equal(snappedEdge.offset, "0px");
    assert.equal(snappedEdge.at, 0.5);

    // Bundle ghosts & magnet-snap
    assert.equal(lay.bundleLabels.length, 1);
    const bl = lay.bundleLabels[0]!;
    const bGhosts = computeBundleLabelGhosts(bl, lay);
    assert.ok(bGhosts.some((g) => g.key === "at:0.5"));
    const bSnap = resolveBundleLabelDrag([bl.label.x, bl.label.y], bl, lay);
    assert.ok(bSnap);
    assert.equal(bSnap.override.offset, "0px");
  });
});
