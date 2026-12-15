import {
  DEFAULT_TOKENS,
  hexToPx,
  parseMapYaml,
  pointInPoly,
  serializeMapYaml,
  type Anchor,
  type BadgePos,
  type BundleOverride,
  type CompassPos,
  type ComputedLayout,
  type CustomFamilyInput,
  type Indicator,
  type InfoPill,
  type LabelStyle,
  type LayoutConfig,
  type LengthValue,
  type MapSpec,
  type Point,
  type Station,
  type StationStyle,
  type TextAnchor,
  type Thread,
  type Tokens,
  type VisualState,
  type Zone,
} from "@radical-transparency/rt-plot";
import { computeAutoLatticeRoute, formatCompactStep, shiftOddRCell } from "./hexMath.js";

export function commitSpec(
  spec: MapSpec,
  baseTokens: Tokens = DEFAULT_TOKENS,
): { spec: MapSpec; yaml: string } {
  const yaml = serializeMapYaml(spec);
  const normalized = parseMapYaml(yaml, baseTokens);
  return { spec: normalized, yaml };
}

function uniqueId(prefix: string, existing: Set<string>): string {
  let i = 1;
  while (existing.has(`${prefix}_${i}`)) i++;
  return `${prefix}_${i}`;
}

function getWaypointRawIndices(rawRoute: unknown[]): number[] {
  const indices: number[] = [];
  for (let i = 0; i < rawRoute.length; i++) {
    if (rawRoute[i] !== "$" && rawRoute[i] !== "..") indices.push(i);
  }
  return indices;
}

function materializeNonAnchorRoute(th: Thread): unknown[] {
  const raw = th.rawRoute.length > 0 ? [...th.rawRoute] : th.route.map(([c, r]) => [c, r]);
  let wpIdx = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "$" || raw[i] === "..") continue;
    const item = raw[i];
    if (typeof item === "string" && item.startsWith("@")) {
      wpIdx++;
      continue;
    }
    const pt = th.route[wpIdx];
    if (pt) raw[i] = [pt[0], pt[1]];
    wpIdx++;
  }
  return raw;
}

export function updateDiagramMeta(
  spec: MapSpec,
  patch: { id?: string; title?: string; cssClasses?: string[]; themeCss?: string | null },
): MapSpec {
  return {
    ...spec,
    id: patch.id !== undefined ? patch.id : spec.id,
    title: patch.title !== undefined ? patch.title : spec.title,
    cssClasses: patch.cssClasses !== undefined ? patch.cssClasses : spec.cssClasses,
    themeCss: patch.themeCss !== undefined ? patch.themeCss : spec.themeCss,
  };
}

export function updateLayout(spec: MapSpec, patch: Partial<LayoutConfig>): MapSpec {
  const prevStyle = spec.layout.labelStyle;
  const nextStyle = patch.labelStyle ?? prevStyle;
  const prevRotate = spec.layout.labelRotate;
  const nextRotate = patch.labelRotate ?? prevRotate;
  let threads = spec.threads;
  if (nextStyle !== prevStyle || nextRotate !== prevRotate) {
    threads = spec.threads.map((th) => {
      let next = th;
      if (nextStyle !== prevStyle && th.labelStyle === prevStyle) {
        const wasDefaultOff = th.labelOffset === (prevStyle === "pill" ? "0px" : "12.5px");
        next = {
          ...next,
          labelStyle: nextStyle,
          labelOffset: wasDefaultOff ? (nextStyle === "pill" ? "0px" : "12.5px") : th.labelOffset,
        };
      }
      if (nextRotate !== prevRotate && th.labelRotate === prevRotate) {
        next = { ...next, labelRotate: nextRotate };
      }
      return next;
    });
  }
  return {
    ...spec,
    layout: { ...spec.layout, ...patch },
    threads,
  };
}

export function upsertCustomFamily(
  spec: MapSpec,
  key: string,
  family: CustomFamilyInput,
): MapSpec {
  return {
    ...spec,
    customFamilies: { ...spec.customFamilies, [key]: family },
  };
}

export function deleteCustomFamily(spec: MapSpec, key: string): MapSpec {
  const next = { ...spec.customFamilies };
  delete next[key];
  return { ...spec, customFamilies: next };
}

export function upsertBundleOverride(
  spec: MapSpec,
  id: string,
  override: Partial<Omit<BundleOverride, "id">>,
): MapSpec {
  const existing = spec.bundles[id] ?? { id, dx: 0, dy: 0, cssClasses: [], htmlId: null };
  return {
    ...spec,
    bundles: {
      ...spec.bundles,
      [id]: { ...existing, ...override, id },
    },
  };
}

export function deleteBundleOverride(spec: MapSpec, id: string): MapSpec {
  const next = { ...spec.bundles };
  delete next[id];
  return { ...spec, bundles: next };
}

export function addStation(
  spec: MapSpec,
  col: number,
  row: number,
  opts: { id?: string; nodeType?: string; style?: StationStyle; label?: string } = {},
): { spec: MapSpec; stationId: string } {
  const id = opts.id && !(opts.id in spec.stations)
    ? opts.id
    : uniqueId(opts.nodeType ?? "resource", new Set(Object.keys(spec.stations)));
  const station: Station = {
    id,
    col,
    row,
    nodeType: opts.nodeType ?? "resource",
    style: opts.style ?? "normal",
    state: "normal",
    badge: null,
    badgePos: "NE",
    badgePosExplicit: false,
    indicator: null,
    label: opts.label ?? `<${id}>`,
    labelPos: "N",
    labelOffsetXY: null,
    labelNudge: ["0px", "0px"],
    labelAnchor: null,
    labelStyle: "normal",
    labelMaxChars: null,
    cssClasses: [],
    htmlId: null,
  };
  return {
    stationId: id,
    spec: {
      ...spec,
      stations: { ...spec.stations, [id]: station },
    },
  };
}

export function moveStation(spec: MapSpec, id: string, col: number, row: number): MapSpec {
  const st = spec.stations[id];
  if (!st) return spec;
  return {
    ...spec,
    stations: {
      ...spec.stations,
      [id]: { ...st, col, row },
    },
  };
}

export function updateStation(
  spec: MapSpec,
  id: string,
  patch: Partial<
    Pick<
      Station,
      | "nodeType"
      | "style"
      | "state"
      | "badge"
      | "badgePos"
      | "badgePosExplicit"
      | "indicator"
      | "label"
      | "labelPos"
      | "labelOffsetXY"
      | "labelNudge"
      | "labelAnchor"
      | "labelStyle"
      | "labelMaxChars"
      | "col"
      | "row"
      | "cssClasses"
      | "htmlId"
    >
  >,
): MapSpec {
  const st = spec.stations[id];
  if (!st) return spec;
  return {
    ...spec,
    stations: {
      ...spec.stations,
      [id]: { ...st, ...patch },
    },
  };
}

export function renameStation(spec: MapSpec, oldId: string, rawNewId: string): MapSpec {
  const newId = rawNewId.trim();
  if (!newId || newId === oldId || newId in spec.stations || !(oldId in spec.stations)) {
    return spec;
  }

  const nextStations: Record<string, Station> = {};
  for (const [k, st] of Object.entries(spec.stations)) {
    if (k === oldId) {
      nextStations[newId] = { ...st, id: newId };
    } else {
      nextStations[k] = st;
    }
  }

  const nextThreads = spec.threads.map((th) => ({
    ...th,
    src: th.src === oldId ? newId : th.src,
    tgt: th.tgt === oldId ? newId : th.tgt,
  }));

  const nextZones = spec.zones.map((zn) => {
    const nodes = zn.raw.nodes as string[] | undefined;
    if (!Array.isArray(nodes)) return zn;
    return {
      ...zn,
      raw: {
        ...zn.raw,
        nodes: nodes.map((nid) => (nid === oldId ? newId : nid)),
      },
    };
  });

  const nextAnchors: Record<string, Anchor> = {};
  for (const [aid, anc] of Object.entries(spec.anchors)) {
    if (
      typeof anc.raw === "object" &&
      anc.raw !== null &&
      !Array.isArray(anc.raw) &&
      (anc.raw as Record<string, unknown>).from === oldId
    ) {
      nextAnchors[aid] = {
        ...anc,
        raw: { ...(anc.raw as Record<string, unknown>), from: newId },
      };
    } else {
      nextAnchors[aid] = anc;
    }
  }

  return {
    ...spec,
    stations: nextStations,
    threads: nextThreads,
    zones: nextZones,
    anchors: nextAnchors,
  };
}

export function deleteStation(spec: MapSpec, id: string): MapSpec {
  if (!(id in spec.stations)) return spec;
  const nextStations = { ...spec.stations };
  delete nextStations[id];

  const nextThreads = spec.threads
    .filter((th) => th.src !== id && th.tgt !== id)
    .map((th, index) => ({ ...th, index }));

  const nextZones: Zone[] = [];
  for (const zn of spec.zones) {
    const nodes = zn.raw.nodes as string[] | undefined;
    if (Array.isArray(nodes)) {
      const filtered = nodes.filter((nid) => nid !== id);
      const cells = zn.raw.cells as unknown[] | undefined;
      if (zn.raw.shape === "hex_hull" && filtered.length === 0 && (!cells || cells.length === 0)) {
        continue;
      }
      nextZones.push({ ...zn, raw: { ...zn.raw, nodes: filtered } });
    } else {
      nextZones.push(zn);
    }
  }

  const nextAnchors: Record<string, Anchor> = {};
  for (const [aid, anc] of Object.entries(spec.anchors)) {
    if (
      typeof anc.raw === "object" &&
      anc.raw !== null &&
      !Array.isArray(anc.raw) &&
      (anc.raw as Record<string, unknown>).from === id
    ) {
      nextAnchors[aid] = { ...anc, raw: [anc.col, anc.row] };
    } else {
      nextAnchors[aid] = anc;
    }
  }

  return {
    ...spec,
    stations: nextStations,
    threads: nextThreads,
    zones: nextZones,
    anchors: nextAnchors,
  };
}

export function addEdge(
  spec: MapSpec,
  src: string,
  tgt: string,
  opts: {
    rawType?: string;
    route?: unknown[];
    gridR?: number;
  } = {},
): { spec: MapSpec; edgeIndex: number } {
  const srcSt = spec.stations[src];
  const tgtSt = spec.stations[tgt];
  const gridR = opts.gridR ?? DEFAULT_TOKENS.grid.r * spec.layout.spacing;

  let rawRoute: unknown[] = opts.route ? [...opts.route] : [];
  if (!opts.route && srcSt && tgtSt) {
    const occupied = new Set(
      Object.values(spec.stations).map((s) => `${Math.round(s.col)},${Math.round(s.row)}`),
    );
    rawRoute = computeAutoLatticeRoute([srcSt.col, srcSt.row], [tgtSt.col, tgtSt.row], gridR, occupied);
  }

  const rawType = opts.rawType ?? "rel/related";
  const edgeIndex = spec.threads.length;
  const labelStyle = spec.layout.labelStyle;
  const newThread: Thread = {
    index: edgeIndex,
    src,
    tgt,
    rawType,
    family: "conformity",
    style: "declared",
    label: rawType.startsWith("rel/") ? `rel=${rawType.slice(4)}` : rawType,
    state: "normal",
    params: null,
    route: [],
    lane: 0,
    laneEnd: null,
    labelSeg: null,
    labelAt: 0.5,
    labelSide: "top",
    labelOffset: labelStyle === "pill" ? "0px" : "12.5px",
    labelRotate: spec.layout.labelRotate,
    labelAnchor: null,
    labelDx: 0,
    labelDy: 0,
    labelStyle,
    labelBundle: "auto",
    labelCount: null,
    firstAnchor: null,
    lastAnchor: null,
    rawRoute,
    cssClasses: [],
    htmlId: null,
  };

  // Use rawType `rel/profile` by default so tokens.json resolves cleanly
  if (!opts.rawType) {
    newThread.rawType = "rel/profile";
    newThread.label = "rel=profile";
  }

  return {
    edgeIndex,
    spec: {
      ...spec,
      threads: [...spec.threads, newThread],
    },
  };
}

export function updateEdge(
  spec: MapSpec,
  edgeIndex: number,
  patch: Partial<
    Pick<
      Thread,
      | "src"
      | "tgt"
      | "rawType"
      | "params"
      | "family"
      | "style"
      | "state"
      | "label"
      | "lane"
      | "laneEnd"
      | "labelSeg"
      | "labelAt"
      | "labelSide"
      | "labelOffset"
      | "labelRotate"
      | "labelAnchor"
      | "labelDx"
      | "labelDy"
      | "labelStyle"
      | "labelBundle"
      | "labelCount"
      | "rawRoute"
      | "cssClasses"
      | "htmlId"
    >
  >,
): MapSpec {
  const threads = spec.threads.map((th) => {
    if (th.index !== edgeIndex) return th;
    const next: Thread = { ...th, ...patch };
    if (patch.labelStyle !== undefined && patch.labelStyle !== th.labelStyle) {
      if (patch.labelOffset === undefined) {
        next.labelOffset = patch.labelStyle === "pill" ? "0px" : "12.5px";
      }
    }
    return next;
  });
  return { ...spec, threads };
}

export function deleteEdge(spec: MapSpec, edgeIndex: number): MapSpec {
  const threads = spec.threads
    .filter((th) => th.index !== edgeIndex)
    .map((th, index) => ({ ...th, index }));
  return { ...spec, threads };
}

export function moveEdgeWaypoint(
  spec: MapSpec,
  edgeIndex: number,
  wpIndex: number,
  col: number,
  row: number,
  options: { moveAnchor?: boolean } = {},
): MapSpec {
  const th = spec.threads[edgeIndex];
  if (!th) return spec;
  const raw = materializeNonAnchorRoute(th);
  const wpRawIndices = getWaypointRawIndices(raw);
  const rawIdx = wpRawIndices[wpIndex];
  if (rawIdx === undefined) return spec;

  const step = raw[rawIdx];
  if (typeof step === "string" && step.startsWith("@") && options.moveAnchor !== false) {
    const aid = step.slice(1).trim();
    return moveAnchor(spec, aid, col, row);
  }

  raw[rawIdx] = [col, row];
  return updateEdge(spec, edgeIndex, { rawRoute: raw });
}

export function insertEdgeWaypoint(
  spec: MapSpec,
  edgeIndex: number,
  spanIndex: number,
  col: number,
  row: number,
): MapSpec {
  const th = spec.threads[edgeIndex];
  if (!th) return spec;
  const raw = materializeNonAnchorRoute(th);
  const wpRawIndices = getWaypointRawIndices(raw);
  const insertAt = spanIndex < wpRawIndices.length ? wpRawIndices[spanIndex]! : raw.length;
  raw.splice(insertAt, 0, [col, row]);
  return updateEdge(spec, edgeIndex, { rawRoute: raw });
}

export function deleteEdgeWaypoint(spec: MapSpec, edgeIndex: number, wpIndex: number): MapSpec {
  const th = spec.threads[edgeIndex];
  if (!th) return spec;
  const raw = materializeNonAnchorRoute(th);
  const wpRawIndices = getWaypointRawIndices(raw);
  const rawIdx = wpRawIndices[wpIndex];
  if (rawIdx === undefined) return spec;
  raw.splice(rawIdx, 1);
  return updateEdge(spec, edgeIndex, { rawRoute: raw });
}

export function promoteWaypointToAnchor(
  spec: MapSpec,
  edgeIndex: number,
  wpIndex: number,
  anchorId?: string,
): { spec: MapSpec; anchorId: string } {
  const th = spec.threads[edgeIndex];
  if (!th) throw new Error(`Edge #${edgeIndex} not found.`);
  const pt = th.route[wpIndex];
  if (!pt) throw new Error(`Waypoint #${wpIndex} not found on edge #${edgeIndex}.`);

  const aid = anchorId && !(anchorId in spec.anchors)
    ? anchorId
    : uniqueId("anchor", new Set(Object.keys(spec.anchors)));

  const withAnchor = addAnchor(spec, aid, pt[0], pt[1]);
  const raw = materializeNonAnchorRoute(th);
  const wpRawIndices = getWaypointRawIndices(raw);
  const rawIdx = wpRawIndices[wpIndex];
  if (rawIdx !== undefined) {
    raw[rawIdx] = `@${aid}`;
  }
  return {
    anchorId: aid,
    spec: updateEdge(withAnchor, edgeIndex, { rawRoute: raw }),
  };
}

export function setEdgeDollarSpan(
  spec: MapSpec,
  edgeIndex: number,
  spanIndex: number | null,
): MapSpec {
  const th = spec.threads[edgeIndex];
  if (!th) return spec;
  const raw = (th.rawRoute.length > 0 ? th.rawRoute : th.route.map(([c, r]) => [c, r])).filter(
    (s) => s !== "$",
  );
  if (spanIndex !== null) {
    const wpRawIndices = getWaypointRawIndices(raw);
    const insertAt = spanIndex <= wpRawIndices.length ? spanIndex : raw.length;
    raw.splice(insertAt, 0, "$");
  }
  return updateEdge(spec, edgeIndex, { rawRoute: raw, labelSeg: spanIndex });
}

export function addAnchor(spec: MapSpec, id: string, col: number, row: number): MapSpec {
  return {
    ...spec,
    anchors: {
      ...spec.anchors,
      [id]: { id, col, row, raw: [col, row] },
    },
  };
}

export function moveAnchor(spec: MapSpec, id: string, col: number, row: number): MapSpec {
  const anc = spec.anchors[id];
  if (!anc) return spec;
  return {
    ...spec,
    anchors: {
      ...spec.anchors,
      [id]: { id, col, row, raw: [col, row] },
    },
  };
}

export function updateAnchorRaw(spec: MapSpec, id: string, raw: unknown): MapSpec {
  const anc = spec.anchors[id];
  if (!anc) return spec;
  return {
    ...spec,
    anchors: {
      ...spec.anchors,
      [id]: { ...anc, raw },
    },
  };
}

export function renameAnchor(spec: MapSpec, oldId: string, rawNewId: string): MapSpec {
  const newId = rawNewId.trim();
  if (!newId || newId === oldId || newId in spec.anchors || !(oldId in spec.anchors)) {
    return spec;
  }
  const nextAnchors: Record<string, Anchor> = {};
  for (const [k, anc] of Object.entries(spec.anchors)) {
    if (k === oldId) nextAnchors[newId] = { ...anc, id: newId };
    else nextAnchors[k] = anc;
  }
  const nextThreads = spec.threads.map((th) => ({
    ...th,
    rawRoute: th.rawRoute.map((step) => (step === `@${oldId}` ? `@${newId}` : step)),
  }));
  return {
    ...spec,
    anchors: nextAnchors,
    threads: nextThreads,
  };
}

export function deleteAnchor(spec: MapSpec, id: string): MapSpec {
  const anc = spec.anchors[id];
  if (!anc) return spec;
  const nextAnchors = { ...spec.anchors };
  delete nextAnchors[id];
  const nextThreads = spec.threads.map((th) => ({
    ...th,
    rawRoute: th.rawRoute.map((step) => (step === `@${id}` ? [anc.col, anc.row] : step)),
  }));
  return {
    ...spec,
    anchors: nextAnchors,
    threads: nextThreads,
  };
}

export function addZone(
  spec: MapSpec,
  opts: {
    id?: string;
    shape: "hex_hull" | "hex" | "rect";
    nodes?: string[];
    center?: Point;
    radius?: LengthValue;
    cells?: [number, number, number, number] | Point[];
    pad?: LengthValue;
    shade?: number;
    family?: string | null;
    label?: string;
  },
): { spec: MapSpec; zoneId: string } {
  const id = opts.id && !spec.zones.some((z) => z.id === opts.id)
    ? opts.id
    : uniqueId("zone", new Set(spec.zones.map((z) => z.id)));
  const raw: Record<string, unknown> = {
    id,
    shape: opts.shape,
    shade: opts.shade ?? 0,
  };
  if (opts.shape === "hex_hull") {
    raw.nodes = opts.nodes ?? [];
    if (opts.cells) raw.cells = opts.cells;
    raw.pad = opts.pad ?? "0.9dx";
  } else if (opts.shape === "hex") {
    raw.center = opts.center ?? [0, 0];
    raw.radius = opts.radius ?? "2dx";
  } else {
    raw.cells = opts.cells ?? [0, 0, 4, 4];
  }
  if (opts.family) raw.family = opts.family;
  if (opts.label) raw.label = opts.label;

  return {
    zoneId: id,
    spec: {
      ...spec,
      zones: [...spec.zones, { id, raw, cssClasses: [], htmlId: null }],
    },
  };
}

export function updateZone(
  spec: MapSpec,
  id: string,
  patch: Record<string, unknown>,
  metaPatch?: { cssClasses?: string[]; htmlId?: string | null },
): MapSpec {
  return {
    ...spec,
    zones: spec.zones.map((zn) => {
      if (zn.id !== id) return zn;
      const nextRaw: Record<string, unknown> = { ...zn.raw, ...patch, id };
      for (const [k, v] of Object.entries(nextRaw)) {
        if (v === undefined) delete nextRaw[k];
      }
      return {
        id,
        raw: nextRaw,
        cssClasses: metaPatch?.cssClasses !== undefined ? metaPatch.cssClasses : zn.cssClasses,
        htmlId: metaPatch?.htmlId !== undefined ? metaPatch.htmlId : zn.htmlId,
      };
    }),
  };
}

export function renameZone(spec: MapSpec, oldId: string, rawNewId: string): MapSpec {
  const newId = rawNewId.trim();
  if (!newId || newId === oldId || spec.zones.some((z) => z.id === newId)) return spec;
  return {
    ...spec,
    zones: spec.zones.map((zn) =>
      zn.id === oldId ? { ...zn, id: newId, raw: { ...zn.raw, id: newId } } : zn,
    ),
  };
}

export function deleteZone(spec: MapSpec, id: string): MapSpec {
  return {
    ...spec,
    zones: spec.zones.filter((zn) => zn.id !== id),
  };
}

export interface ZoneMoveSnapshot {
  zoneId: string;
  stationIds: string[];
  anchorIds: string[];
  waypoints: Array<{ edgeIndex: number; wpIndex: number }>;
}

export function collectZoneContents(
  spec: MapSpec,
  layout: ComputedLayout,
  zoneId: string,
): ZoneMoveSnapshot {
  const zn = spec.zones.find((z) => z.id === zoneId);
  const zl = layout.zones.find((z) => String(z.spec.id ?? "") === zoneId);
  const poly = zl?.points ?? [];

  const stationSet = new Set<string>(
    Array.isArray(zn?.raw.nodes) ? (zn!.raw.nodes as string[]).map(String) : [],
  );
  if (poly.length >= 3) {
    for (const sl of Object.values(layout.stations)) {
      if (pointInPoly(sl.cx, sl.cy, poly)) {
        stationSet.add(sl.station.id);
      }
    }
  }

  const anchorIds: string[] = [];
  if (poly.length >= 3) {
    for (const anc of Object.values(spec.anchors)) {
      const isRel =
        typeof anc.raw === "object" && anc.raw !== null && !Array.isArray(anc.raw) && "from" in anc.raw;
      if (isRel) continue;
      const [gx, gy] = hexToPx(anc.col, anc.row, layout.gridR);
      if (pointInPoly(layout.originX + gx, layout.originY + gy, poly)) {
        anchorIds.push(anc.id);
      }
    }
  }

  const waypoints: Array<{ edgeIndex: number; wpIndex: number }> = [];
  if (poly.length >= 3) {
    for (const th of spec.threads) {
      const raw = th.rawRoute.length > 0 ? th.rawRoute : th.route.map(([c, r]) => [c, r]);
      let wpIdx = 0;
      for (const step of raw) {
        if (step === "$" || step === "..") continue;
        const pt = th.route[wpIdx];
        const isAnchorRef = typeof step === "string" && step.startsWith("@");
        const isAbsCoord = Array.isArray(step) && step.length === 2;
        if (pt && !isAnchorRef && isAbsCoord) {
          const [gx, gy] = hexToPx(pt[0], pt[1], layout.gridR);
          if (pointInPoly(layout.originX + gx, layout.originY + gy, poly)) {
            waypoints.push({ edgeIndex: th.index, wpIndex: wpIdx });
          }
        }
        wpIdx++;
      }
    }
  }

  return {
    zoneId,
    stationIds: Array.from(stationSet),
    anchorIds,
    waypoints,
  };
}

export function moveZoneWithContents(
  baseSpec: MapSpec,
  snapshot: ZoneMoveSnapshot,
  fromRef: [number, number],
  toRef: [number, number],
): MapSpec {
  if (fromRef[0] === toRef[0] && fromRef[1] === toRef[1]) return baseSpec;

  const nextStations = { ...baseSpec.stations };
  for (const sid of snapshot.stationIds) {
    const st = nextStations[sid];
    if (!st) continue;
    const [nc, nr] = shiftOddRCell([st.col, st.row], fromRef, toRef);
    nextStations[sid] = { ...st, col: nc, row: nr };
  }

  const nextAnchors = { ...baseSpec.anchors };
  for (const aid of snapshot.anchorIds) {
    const anc = nextAnchors[aid];
    if (!anc) continue;
    const [nc, nr] = shiftOddRCell([anc.col, anc.row], fromRef, toRef);
    const nextRaw =
      typeof anc.raw === "object" && anc.raw !== null && !Array.isArray(anc.raw) && "at" in anc.raw
        ? { ...(anc.raw as Record<string, unknown>), at: [nc, nr] }
        : [nc, nr];
    nextAnchors[aid] = { ...anc, col: nc, row: nr, raw: nextRaw };
  }

  let nextThreads = baseSpec.threads;
  if (snapshot.waypoints.length > 0) {
    const wpByEdge = new Map<number, Set<number>>();
    for (const wp of snapshot.waypoints) {
      const s = wpByEdge.get(wp.edgeIndex) ?? new Set<number>();
      s.add(wp.wpIndex);
      wpByEdge.set(wp.edgeIndex, s);
    }
    nextThreads = baseSpec.threads.map((th) => {
      const wpSet = wpByEdge.get(th.index);
      if (!wpSet) return th;
      const raw = th.rawRoute.length > 0 ? [...th.rawRoute] : th.route.map(([c, r]) => [c, r]);
      let wpIdx = 0;
      for (let i = 0; i < raw.length; i++) {
        if (raw[i] === "$" || raw[i] === "..") continue;
        if (wpSet.has(wpIdx) && th.route[wpIdx]) {
          const [nc, nr] = shiftOddRCell([th.route[wpIdx]![0], th.route[wpIdx]![1]], fromRef, toRef);
          raw[i] = [nc, nr];
        }
        wpIdx++;
      }
      return { ...th, rawRoute: raw };
    });
  }

  const nextZones = baseSpec.zones.map((zn) => {
    if (zn.id !== snapshot.zoneId) return zn;
    const raw = { ...zn.raw };
    const shape = String(raw.shape ?? "hex_hull");
    if (shape === "hex" && Array.isArray(raw.center) && raw.center.length === 2) {
      const [nc, nr] = shiftOddRCell([Number(raw.center[0]), Number(raw.center[1])], fromRef, toRef);
      raw.center = [nc, nr];
    } else if (shape === "rect" && Array.isArray(raw.cells) && raw.cells.length === 4) {
      const c0 = Number(raw.cells[0]);
      const r0 = Number(raw.cells[1]);
      const c1 = Number(raw.cells[2]);
      const r1 = Number(raw.cells[3]);
      const [nc0, nr0] = shiftOddRCell([c0, r0], fromRef, toRef);
      const [nc1, nr1] = shiftOddRCell([c1, r1], fromRef, toRef);
      raw.cells = [nc0, nr0, nc1, nr1];
    } else if (shape === "hex_hull" && Array.isArray(raw.cells)) {
      raw.cells = (raw.cells as Array<[number, number]>).map((cell) =>
        Array.isArray(cell) && cell.length === 2
          ? shiftOddRCell([Number(cell[0]), Number(cell[1])], fromRef, toRef)
          : cell,
      );
    }
    return { ...zn, id: zn.id, raw };
  });

  return {
    ...baseSpec,
    stations: nextStations,
    anchors: nextAnchors,
    threads: nextThreads,
    zones: nextZones,
  };
}

export function compactifyEdgeRoute(
  spec: MapSpec,
  edgeIndex: number,
  gridR: number,
): MapSpec {
  const th = spec.threads[edgeIndex];
  const srcSt = th ? spec.stations[th.src] : undefined;
  if (!th || !srcSt) return spec;

  const raw = th.rawRoute.length > 0 ? [...th.rawRoute] : th.route.map(([c, r]) => [c, r]);
  let cur: [number, number] = [srcSt.col, srcSt.row];
  let wpIdx = 0;
  const nextRaw: unknown[] = [];

  for (const step of raw) {
    if (step === "$" || step === "..") {
      nextRaw.push(step);
      continue;
    }
    const pt = th.route[wpIdx++];
    if (!pt) continue;
    if (typeof step === "string" && step.startsWith("@")) {
      nextRaw.push(step);
    } else {
      nextRaw.push(formatCompactStep(cur, [pt[0], pt[1]], gridR));
    }
    cur = [pt[0], pt[1]];
  }
  return updateEdge(spec, edgeIndex, { rawRoute: nextRaw });
}

export type { BadgePos, CompassPos, Indicator, InfoPill, LabelStyle, TextAnchor, VisualState };
