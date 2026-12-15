import { isMap, isScalar, isSeq, parseDocument } from "yaml";
import { hexToPx, parseCompassStep, parseLaneEndpoints, slotOffsets, stepCompass } from "./lattice.js";
import { DEFAULT_TOKENS, defaultStyleForFamily, mergeTokens, resolveFamily } from "./tokens.js";
import type {
  Anchor,
  BadgePos,
  BundleOverride,
  CustomFamilyInput,
  InfoPill,
  LabelStyle,
  LayoutConfig,
  LengthValue,
  MapSpec,
  Point,
  Station,
  StationStyle,
  TextAnchor,
  Thread,
  Tokens,
  VisualState,
  Zone,
} from "./types.js";

const ALIGN_TO_ANCHOR: Record<string, TextAnchor> = {
  left: "start",
  center: "middle",
  right: "end",
};

export function effectiveTokens(spec: MapSpec, baseTokens: Tokens = DEFAULT_TOKENS): Tokens {
  if (Object.keys(spec.customFamilies).length === 0) {
    return baseTokens;
  }
  return mergeTokens(baseTokens, { families: spec.customFamilies });
}

function assertNoDuplicateYamlKeys(node: unknown): void {
  if (isMap(node)) {
    const seen = new Set<string>();
    for (const pair of node.items) {
      const kStr = isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
      if (seen.has(kStr)) {
        throw new Error(`Duplicate YAML key ${JSON.stringify(kStr)}.`);
      }
      seen.add(kStr);
      assertNoDuplicateYamlKeys(pair.value);
    }
  } else if (isSeq(node)) {
    for (const item of node.items) {
      assertNoDuplicateYamlKeys(item);
    }
  }
}

function parseLayout(raw: Record<string, unknown>): LayoutConfig {
  const lay = (raw.layout as Record<string, unknown> | undefined) ?? {};
  const spacing = Number(lay.spacing ?? 1.0);
  const textScale = Number(lay.text_scale ?? 1.0);
  const mRaw = lay.margin ?? "38px";
  let margin: [LengthValue, LengthValue, LengthValue, LengthValue];
  if (typeof mRaw === "object" && mRaw !== null && !Array.isArray(mRaw)) {
    const mr = mRaw as Record<string, LengthValue>;
    margin = [mr.top ?? "38px", mr.right ?? "38px", mr.bottom ?? "38px", mr.left ?? "38px"];
  } else {
    const mVal = mRaw as LengthValue;
    margin = [mVal, mVal, mVal, mVal];
  }

  const labelStyle = (String(lay.label_style ?? "halo").trim() || "halo") as LabelStyle;
  const blRaw = lay.bundle_labels ?? "false";
  const bundleLabels: "false" | "auto" =
    blRaw === true || String(blRaw).trim().toLowerCase() === "auto" ? "auto" : "false";

  return { spacing, textScale, margin, labelStyle, bundleLabels };
}

function parseStation(nid: string, nd: Record<string, unknown>): Station {
  const at = nd.at as [number, number];
  const col = Number(at[0]);
  const row = Number(at[1]);

  const rawType = String(nd.type).trim();
  let style = (String(nd.style ?? "").trim() || "normal") as StationStyle;
  let nodeType: string;
  if (rawType.endsWith("+")) {
    nodeType = rawType.slice(0, -1);
    if (!("style" in nd)) style = "hub";
  } else if (rawType.endsWith("-")) {
    nodeType = rawType.slice(0, -1);
    if (!("style" in nd)) style = "deprecated";
  } else if (rawType.endsWith("?")) {
    nodeType = rawType.slice(0, -1);
    if (!("style" in nd)) style = "missing";
  } else {
    nodeType = rawType;
  }

  const state = (String(nd.state ?? "normal").trim() || "normal") as VisualState;

  const badgeRaw = nd.badge;
  let badge: string | null = null;
  let badgePos: BadgePos = "corner";
  if (typeof badgeRaw === "object" && badgeRaw !== null && !Array.isArray(badgeRaw)) {
    const bObj = badgeRaw as Record<string, unknown>;
    badge = bObj.text != null ? String(bObj.text) : null;
    badgePos = (String(bObj.pos ?? "corner").trim() || "corner") as BadgePos;
  } else if (badgeRaw != null) {
    badge = String(badgeRaw);
  }

  const ipRaw = nd.info_pill;
  let infoPill: InfoPill | false | null = null;
  if (ipRaw === false) {
    infoPill = false;
  } else if (typeof ipRaw === "object" && ipRaw !== null && !Array.isArray(ipRaw)) {
    const ipObj = ipRaw as Record<string, unknown>;
    const iconVal = String(ipObj.icon ?? "").trim();
    const toneRaw = ipObj.tone;
    const toneVal = toneRaw != null && String(toneRaw).trim() ? String(toneRaw).trim() : null;
    infoPill = { icon: iconVal, tone: toneVal };
  } else if (typeof ipRaw === "string" && ipRaw.trim()) {
    infoPill = { icon: ipRaw.trim(), tone: null };
  }

  const lblRaw = nd.label;
  let label = "";
  let labelPos: string | null = "N";
  let labelOffsetXY: [LengthValue, LengthValue] | null = null;
  let labelNudge: [LengthValue, LengthValue] = ["0px", "0px"];
  let labelAnchor: TextAnchor | null = null;
  let labelStyle: LabelStyle = "halo";
  let labelMaxChars: number | null = null;

  if (typeof lblRaw === "string") {
    label = lblRaw;
  } else if (typeof lblRaw === "object" && lblRaw !== null && !Array.isArray(lblRaw)) {
    const ld = lblRaw as Record<string, unknown>;
    label = String(ld.text ?? "");
    const pos = ld.pos ?? "N";
    if (typeof pos === "string") {
      labelPos = pos;
    } else if (Array.isArray(pos)) {
      if (pos.length === 2) {
        labelPos = null;
        labelOffsetXY = [pos[0] as LengthValue, pos[1] as LengthValue];
      } else if (pos.length === 3) {
        labelPos = String(pos[0]);
        labelNudge = [pos[1] as LengthValue, pos[2] as LengthValue];
      } else {
        throw new Error(`Station ${JSON.stringify(nid)} label.pos list must have 2 or 3 items.`);
      }
    }
    if (ld.align != null) {
      const al = String(ld.align);
      if (!(al in ALIGN_TO_ANCHOR)) {
        throw new Error(`Station ${JSON.stringify(nid)} has invalid align ${JSON.stringify(al)}.`);
      }
      labelAnchor = ALIGN_TO_ANCHOR[al]!;
    }
    if (ld.style != null) {
      labelStyle = String(ld.style).trim() as LabelStyle;
    }
    if (ld.max_chars != null) {
      labelMaxChars = Number(ld.max_chars);
    }
  }

  return {
    id: nid,
    col,
    row,
    nodeType,
    style,
    state,
    badge,
    badgePos,
    infoPill,
    label,
    labelPos,
    labelOffsetXY,
    labelNudge,
    labelAnchor,
    labelStyle,
    labelMaxChars,
  };
}

function resolveEdgeSemantics(
  rawType: string,
  params: string | null,
  explicitStyle: string | null,
  explicitFamily: string | null,
  tokens: Tokens,
): [string, string, string] {
  let s = rawType.trim();
  let suffixStyle: string | null = null;
  if (s.endsWith("?")) {
    suffixStyle = "inferred";
    s = s.slice(0, -1).trim();
  } else if (s.endsWith("-")) {
    suffixStyle = "deprecated";
    s = s.slice(0, -1).trim();
  }

  const slashIdx = s.indexOf("/");
  const cat = slashIdx >= 0 ? s.slice(0, slashIdx) : s;
  const sub = slashIdx >= 0 ? s.slice(slashIdx + 1) : "";

  let family: string;
  let defaultStyle: string;
  let defaultLabel: string;

  if (cat === "rel") {
    const normRel = sub.replace(/\s+/g, "");
    family = explicitFamily ?? resolveFamily(tokens, normRel);
    defaultStyle = defaultStyleForFamily(family);
    defaultLabel = params ? `rel=${sub};\n${params}` : `rel=${sub}`;
  } else if (cat === "redirect") {
    family = explicitFamily ?? "transport";
    defaultStyle = "transport";
    defaultLabel = sub ? `HTTP ${sub} Location: ...` : "HTTP Location: ...";
  } else if (cat === "robots") {
    family = explicitFamily ?? "transport";
    defaultStyle = "transport";
    if (sub === "derived") defaultLabel = "derived /robots.txt";
    else if (sub === "sitemap") defaultLabel = "Sitemap:";
    else defaultLabel = "";
  } else if (cat === "sitemap") {
    family = explicitFamily ?? "transport";
    defaultStyle = "transport";
    defaultLabel = sub === "loc" ? "<loc>" : sub;
  } else if (cat === "rs") {
    family = explicitFamily ?? "discovery";
    defaultStyle = "declared";
    defaultLabel = sub === "ln" ? 'rs:ln rel="*"' : `rs:${sub}`;
  } else if (s.includes(":") && !s.includes("/")) {
    family = explicitFamily ?? resolveFamily(tokens, s);
    defaultStyle = defaultStyleForFamily(family);
    defaultLabel = params ? `${s};\n${params}` : s;
  } else {
    if (explicitFamily != null) {
      family = explicitFamily;
    } else {
      let resolved: string | null = null;
      for (const candidate of [s, sub, cat]) {
        if (!candidate) continue;
        try {
          resolved = resolveFamily(tokens, candidate);
          break;
        } catch {
          // continue
        }
      }
      if (resolved === null) {
        throw new Error(
          `Unknown edge type category in ${JSON.stringify(rawType)}; expected rel/..., redirect/..., robots/..., sitemap/..., rs/ln, or a registered CURIE/custom family.`,
        );
      }
      family = resolved;
    }
    defaultStyle = defaultStyleForFamily(family);
    const baseLbl = sub || s;
    defaultLabel = params ? `${baseLbl};\n${params}` : baseLbl;
  }

  const style = explicitStyle ?? suffixStyle ?? defaultStyle;
  if (style === "deprecated" && explicitFamily == null) {
    family = "deprecated";
  }
  return [family, style, defaultLabel];
}

function autoPairSide(sa: Point, sb: Point): string {
  const dx = sb[0] - sa[0];
  const dy = sb[1] - sa[1];
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "top" : "bottom";
  }
  return dy >= 0 ? "right" : "left";
}

function unitVec(a: Point, b: Point): Point | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.hypot(dx, dy);
  return d > 1e-6 ? [dx / d, dy / d] : null;
}

interface EdgeRecord {
  src: string;
  tgt: string;
  rawType: string;
  family: string;
  style: string;
  state: VisualState;
  label: string;
  params: string | null;
  route: Point[];
  rawRoute: unknown[];
  firstAnchor: string | null;
  lastAnchor: string | null;
  explicitLane: [number, number] | null;
  lane: number;
  laneEnd: number;
  labelSeg: number | null;
  labelAt: number;
  explicitSide: string | null;
  labelSide: string;
  labelOffset: LengthValue;
  labelRotate: boolean;
  labelAnchor: TextAnchor | null;
  labelDx: number;
  labelDy: number;
  labelStyle: LabelStyle;
  labelBundle: string | null;
  labelCount: number | false | null;
  gridPts: Point[];
}

function routesMatchReversed(a: Point[], b: Point[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i]!;
    const pb = b[b.length - 1 - i]!;
    if (Math.abs(pa[0] - pb[0]) > 1e-9 || Math.abs(pa[1] - pb[1]) > 1e-9) {
      return false;
    }
  }
  return true;
}

function bundleCorridors(edgeRecords: EdgeRecord[]): void {
  const paired = new Set<number>();
  for (let i = 0; i < edgeRecords.length; i++) {
    const rI = edgeRecords[i]!;
    if (paired.has(i) || rI.explicitLane !== null) continue;
    for (let j = i + 1; j < edgeRecords.length; j++) {
      const rJ = edgeRecords[j]!;
      if (paired.has(j) || rJ.explicitLane !== null) continue;
      if (rI.src === rJ.tgt && rI.tgt === rJ.src && routesMatchReversed(rI.route, rJ.route)) {
        paired.add(i);
        paired.add(j);
        rI.lane = -0.9;
        rI.laneEnd = -0.9;
        rJ.lane = -0.9;
        rJ.laneEnd = -0.9;
        for (const rec of [rI, rJ]) {
          if (rec.explicitSide === null) {
            const pts = rec.gridPts;
            let segI = rec.labelSeg !== null ? rec.labelSeg : 0;
            segI = Math.min(segI, pts.length - 2);
            rec.labelSide = autoPairSide(pts[segI]!, pts[segI + 1]!);
          }
        }
        break;
      }
    }
  }

  const prefixGroups = new Map<string, number[]>();
  for (let idx = 0; idx < edgeRecords.length; idx++) {
    const rec = edgeRecords[idx]!;
    if (paired.has(idx) || rec.explicitLane !== null || rec.gridPts.length < 2) continue;
    const u = unitVec(rec.gridPts[0]!, rec.gridPts[1]!);
    if (!u) continue;
    const key = `${rec.src}|${Math.round(u[0] * 100)}|${Math.round(u[1] * 100)}`;
    const arr = prefixGroups.get(key) ?? [];
    arr.push(idx);
    prefixGroups.set(key, arr);
  }

  const bundled = new Set<number>();
  for (const idxs of prefixGroups.values()) {
    if (idxs.length < 2) continue;
    const pts0 = edgeRecords[idxs[0]!]!.gridPts;
    const u = unitVec(pts0[0]!, pts0[1]!)!;
    const n: Point = [-u[1], u[0]];
    const branchSides: number[] = [];
    const lengths: Array<[number, number, number]> = [];
    for (const idx of idxs) {
      const pts = edgeRecords[idx]!.gridPts;
      const segLen = Math.hypot(pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1]);
      let turnDot = 0.0;
      if (pts.length >= 3) {
        const vNext = unitVec(pts[1]!, pts[2]!);
        if (vNext) {
          const dot = vNext[0] * n[0] + vNext[1] * n[1];
          turnDot = dot;
          if (Math.abs(dot) > 1e-3) branchSides.push(dot);
        }
      }
      lengths.push([segLen, turnDot, idx]);
    }
    if (branchSides.length === 0) continue;
    const segVals = lengths.map((it) => it[0]);
    if (Math.max(...segVals) - Math.min(...segVals) <= 1e-3) {
      lengths.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    } else {
      const sideSign = branchSides.reduce((acc, v) => acc + v, 0) > 0 ? 1.0 : -1.0;
      lengths.sort((a, b) => (sideSign > 0 ? b[0] - a[0] : a[0] - b[0]));
    }
    const slots = slotOffsets(lengths.length);
    for (let k = 0; k < lengths.length; k++) {
      const idx = lengths[k]![2];
      const slot = slots[k]!;
      edgeRecords[idx]!.lane = slot;
      edgeRecords[idx]!.laneEnd = slot;
      bundled.add(idx);
    }
  }

  const suffixGroups = new Map<string, number[]>();
  for (let idx = 0; idx < edgeRecords.length; idx++) {
    const rec = edgeRecords[idx]!;
    if (paired.has(idx) || bundled.has(idx) || rec.explicitLane !== null || rec.gridPts.length < 2) continue;
    const pts = rec.gridPts;
    const u = unitVec(pts[pts.length - 2]!, pts[pts.length - 1]!);
    if (!u) continue;
    const key = `${rec.tgt}|${Math.round(u[0] * 100)}|${Math.round(u[1] * 100)}`;
    const arr = suffixGroups.get(key) ?? [];
    arr.push(idx);
    suffixGroups.set(key, arr);
  }

  for (const idxs of suffixGroups.values()) {
    if (idxs.length < 2) continue;
    const pts0 = edgeRecords[idxs[0]!]!.gridPts;
    const u = unitVec(pts0[pts0.length - 2]!, pts0[pts0.length - 1]!)!;
    const n: Point = [-u[1], u[0]];
    const branchSides: number[] = [];
    const lengths: Array<[number, number, number]> = [];
    for (const idx of idxs) {
      const pts = edgeRecords[idx]!.gridPts;
      const segLen = Math.hypot(
        pts[pts.length - 1]![0] - pts[pts.length - 2]![0],
        pts[pts.length - 1]![1] - pts[pts.length - 2]![1],
      );
      let turnDot = 0.0;
      if (pts.length >= 3) {
        const vPrev = unitVec(pts[pts.length - 3]!, pts[pts.length - 2]!);
        if (vPrev) {
          const dot = -vPrev[0] * n[0] + -vPrev[1] * n[1];
          turnDot = dot;
          if (Math.abs(dot) > 1e-3) branchSides.push(dot);
        }
      }
      lengths.push([segLen, turnDot, idx]);
    }
    if (branchSides.length === 0) continue;
    const segVals = lengths.map((it) => it[0]);
    if (Math.max(...segVals) - Math.min(...segVals) <= 1e-3) {
      lengths.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    } else {
      const sideSign = branchSides.reduce((acc, v) => acc + v, 0) > 0 ? 1.0 : -1.0;
      lengths.sort((a, b) => (sideSign > 0 ? b[0] - a[0] : a[0] - b[0]));
    }
    const slots = slotOffsets(lengths.length);
    for (let k = 0; k < lengths.length; k++) {
      const idx = lengths[k]![2];
      const slot = slots[k]!;
      edgeRecords[idx]!.lane = slot;
      edgeRecords[idx]!.laneEnd = slot;
    }
  }
}

function parseAnchors(
  rawAnchors: Record<string, unknown>,
  stations: Record<string, Station>,
): Record<string, Anchor> {
  const anchors: Record<string, Anchor> = {};
  for (const [aidRaw, aspec] of Object.entries(rawAnchors)) {
    const aid = aidRaw.trim();
    let col: number;
    let row: number;
    if (Array.isArray(aspec) && aspec.length === 2) {
      col = Number(aspec[0]);
      row = Number(aspec[1]);
    } else if (typeof aspec === "object" && aspec !== null) {
      const rec = aspec as Record<string, unknown>;
      if ("at" in rec && Array.isArray(rec.at)) {
        col = Number(rec.at[0]);
        row = Number(rec.at[1]);
      } else if ("from" in rec) {
        const fromId = String(rec.from);
        const st = stations[fromId];
        if (!st) {
          throw new Error(`Anchor ${JSON.stringify(aid)} references unknown station ${JSON.stringify(fromId)}.`);
        }
        let curC = st.col;
        let curR = st.row;
        const stepsRaw: unknown[] = [];
        if (rec.step != null) stepsRaw.push(rec.step);
        if (Array.isArray(rec.steps)) stepsRaw.push(...rec.steps);
        for (const step of stepsRaw) {
          const parsed = parseCompassStep(String(step));
          if (!parsed) {
            throw new Error(`Invalid step ${JSON.stringify(step)} in anchor ${JSON.stringify(aid)}.`);
          }
          [curC, curR] = stepCompass(curC, curR, parsed[0], parsed[1]);
        }
        col = curC;
        row = curR;
      } else {
        throw new Error(`Anchor ${JSON.stringify(aid)} mapping must specify 'at' or 'from'.`);
      }
    } else {
      throw new Error(`Anchor ${JSON.stringify(aid)} must be [col, row] or a mapping.`);
    }
    anchors[aid] = { id: aid, col, row, raw: aspec };
  }
  return anchors;
}

function parseBundles(rawBundles: Record<string, unknown>): Record<string, BundleOverride> {
  const bundles: Record<string, BundleOverride> = {};
  for (const [bid, bspec] of Object.entries(rawBundles)) {
    const bd = (bspec as Record<string, unknown> | null) ?? {};
    const cVal = bd.count;
    const count: number | false | null =
      cVal == null ? null : cVal === false ? false : Number(cVal);
    bundles[bid] = {
      id: bid,
      text: bd.text != null ? String(bd.text) : null,
      at: bd.at != null ? Number(bd.at) : null,
      side: bd.side != null ? String(bd.side) : null,
      offset: bd.offset !== undefined ? (bd.offset as LengthValue) : null,
      style: bd.style != null ? (String(bd.style) as LabelStyle) : null,
      count,
      dx: Number(bd.dx ?? 0.0),
      dy: Number(bd.dy ?? 0.0),
    };
  }
  return bundles;
}

export function parseMapObject(raw: Record<string, unknown>, tokens: Tokens = DEFAULT_TOKENS): MapSpec {
  const layout = parseLayout(raw);
  const customFamilies: Record<string, CustomFamilyInput> = {};
  if (raw.families && typeof raw.families === "object") {
    for (const [k, v] of Object.entries(raw.families as Record<string, CustomFamilyInput>)) {
      customFamilies[k] = { ...v };
    }
  }
  const effTokens =
    Object.keys(customFamilies).length > 0 ? mergeTokens(tokens, { families: customFamilies }) : tokens;
  const effGridR = effTokens.grid.r * layout.spacing;

  const stations: Record<string, Station> = {};
  for (const [nid, nd] of Object.entries((raw.nodes as Record<string, Record<string, unknown>> | undefined) ?? {})) {
    stations[nid] = parseStation(nid, nd);
  }

  const anchors = parseAnchors((raw.anchors as Record<string, unknown> | undefined) ?? {}, stations);
  const bundles = parseBundles((raw.bundles as Record<string, unknown> | undefined) ?? {});

  const zones: Zone[] = [];
  for (const [zid, zspec] of Object.entries((raw.zones as Record<string, Record<string, unknown>> | undefined) ?? {})) {
    const zraw: Record<string, unknown> = { ...zspec, id: zid };
    const lbl = zraw.label;
    if (typeof lbl === "object" && lbl !== null && !Array.isArray(lbl)) {
      const ld = lbl as Record<string, unknown>;
      zraw.label = String(ld.text ?? "");
      if (ld.badge != null) zraw.label_badge = String(ld.badge);
      if (ld.style != null) zraw.label_style = String(ld.style);
      if ("edge" in ld) zraw.label_edge = ld.edge;
      if ("side" in ld) zraw.label_side = ld.side;
      if ("pos" in ld) zraw.label_pos = ld.pos;
      if ("at" in ld) zraw.label_t = ld.at;
      if ("offset" in ld) zraw.label_offset = ld.offset;
      if (typeof ld.align === "string" && ld.align in ALIGN_TO_ANCHOR) {
        zraw.label_anchor = ALIGN_TO_ANCHOR[ld.align];
      }
    }
    zones.push({ id: zid, raw: zraw });
  }

  const edgeRecords: EdgeRecord[] = [];
  for (const [key, val] of Object.entries((raw.edges as Record<string, unknown> | undefined) ?? {})) {
    if (!key.includes("->")) {
      throw new Error(`Edge key ${JSON.stringify(key)} must have form '<from>-><to>'.`);
    }
    const arrowIdx = key.indexOf("->");
    const src = key.slice(0, arrowIdx).trim();
    const tgt = key.slice(arrowIdx + 2).trim();
    const items = Array.isArray(val) ? val : [val];

    for (const item of items) {
      const ed: Record<string, unknown> =
        typeof item === "string" ? { type: item } : { ...(item as Record<string, unknown>) };
      const rawType = String(ed.type);
      const params = ed.params != null ? String(ed.params) : null;
      const explicitStyle = "style" in ed && ed.style != null ? String(ed.style) : null;
      const explicitFamily = "family" in ed && ed.family != null ? String(ed.family) : null;
      const edgeState = (String(ed.state ?? "normal").trim() || "normal") as VisualState;
      const [family, style, defaultLabel] = resolveEdgeSemantics(
        rawType,
        params,
        explicitStyle,
        explicitFamily,
        effTokens,
      );

      const rawRouteSteps = Array.isArray(ed.route) ? [...ed.route] : [];
      const routePts: Point[] = [];
      let inlineSeg: number | null = null;
      let firstAnchor: string | null = null;
      let lastAnchor: string | null = null;
      let curC = stations[src]?.col ?? 0.0;
      let curR = stations[src]?.row ?? 0.0;

      for (const step of rawRouteSteps) {
        if (step === "$") {
          inlineSeg = routePts.length;
          continue;
        }
        if (typeof step === "string" && step.startsWith("@")) {
          const aid = step.slice(1).trim();
          const anc = anchors[aid];
          if (!anc) {
            throw new Error(`Edge ${JSON.stringify(key)} references unknown anchor ${JSON.stringify(step)}.`);
          }
          curC = anc.col;
          curR = anc.row;
          if (routePts.length === 0) firstAnchor = aid;
          lastAnchor = aid;
          routePts.push([curC, curR]);
        } else if (typeof step === "string") {
          const parsed = parseCompassStep(step);
          if (!parsed) {
            throw new Error(`Invalid route step ${JSON.stringify(step)} on edge ${JSON.stringify(key)}.`);
          }
          [curC, curR] = stepCompass(curC, curR, parsed[0], parsed[1]);
          routePts.push([curC, curR]);
          lastAnchor = null;
        } else if (Array.isArray(step) && step.length === 2) {
          curC = Number(step[0]);
          curR = Number(step[1]);
          routePts.push([curC, curR]);
          lastAnchor = null;
        } else {
          throw new Error(`Invalid route step ${JSON.stringify(step)} on edge ${JSON.stringify(key)}.`);
        }
      }

      const lblRaw = ed.label;
      let label = defaultLabel;
      let labelSeg = inlineSeg;
      let labelAt = 0.5;
      let explicitSide: string | null = null;
      let labelStyle: LabelStyle = layout.labelStyle;
      let explicitOffset = false;
      let explicitRotate = false;
      let labelOffset: LengthValue = labelStyle === "pill" ? "0px" : "12.5px";
      let labelRotate = labelStyle !== "pill";
      let labelAnchor: TextAnchor | null = null;
      let labelDx = 0.0;
      let labelDy = 0.0;
      let labelBundle: string | null = "auto";
      let labelCount: number | false | null = null;

      if ("label" in ed) {
        if (lblRaw === false || lblRaw === "") {
          label = "";
        } else if (typeof lblRaw === "string") {
          label = lblRaw;
        } else if (typeof lblRaw === "object" && lblRaw !== null && !Array.isArray(lblRaw)) {
          const ld = lblRaw as Record<string, unknown>;
          if (ld.style != null) {
            labelStyle = String(ld.style).trim() as LabelStyle;
            if (!explicitOffset) labelOffset = labelStyle === "pill" ? "0px" : "12.5px";
            if (!explicitRotate) labelRotate = labelStyle !== "pill";
          }
          if ("text" in ld) {
            label = ld.text === false ? "" : String(ld.text);
          }
          if ("seg" in ld && ld.seg != null) labelSeg = Number(ld.seg);
          if ("at" in ld && ld.at != null) labelAt = Number(ld.at);
          if ("side" in ld && ld.side != null) explicitSide = String(ld.side);
          if ("offset" in ld && ld.offset != null) {
            labelOffset = ld.offset as LengthValue;
            explicitOffset = true;
          }
          if ("rotate" in ld && ld.rotate != null) {
            labelRotate = Boolean(ld.rotate);
            explicitRotate = true;
          }
          if ("align" in ld && ld.align != null) {
            const al = String(ld.align);
            if (!(al in ALIGN_TO_ANCHOR)) {
              throw new Error(`Edge ${JSON.stringify(key)} has invalid label.align ${JSON.stringify(al)}.`);
            }
            labelAnchor = ALIGN_TO_ANCHOR[al]!;
          }
          if ("bundle" in ld) {
            const bval = ld.bundle;
            if (bval === false) labelBundle = null;
            else if (bval === true || bval === "auto") labelBundle = "auto";
            else if (bval != null) labelBundle = String(bval);
          }
          if ("count" in ld) {
            const cval = ld.count;
            if (cval === false) labelCount = false;
            else if (cval != null) labelCount = Number(cval);
          }
          labelDx = Number(ld.dx ?? 0.0);
          labelDy = Number(ld.dy ?? 0.0);
        }
      }

      let explicitLane: [number, number] | null = null;
      let laneStart = 0.0;
      let laneEnd = 0.0;
      if ("lane" in ed && ed.lane != null) {
        [laneStart, laneEnd] = parseLaneEndpoints(ed.lane);
        explicitLane = [laneStart, laneEnd];
      }

      const srcSt = stations[src];
      const tgtSt = stations[tgt];
      const gridPts: Point[] =
        srcSt && tgtSt
          ? [
              hexToPx(srcSt.col, srcSt.row, effGridR),
              ...routePts.map(([c, r]) => hexToPx(c, r, effGridR)),
              hexToPx(tgtSt.col, tgtSt.row, effGridR),
            ]
          : [];

      edgeRecords.push({
        src,
        tgt,
        rawType,
        family,
        style,
        state: edgeState,
        label,
        params,
        route: routePts,
        rawRoute: rawRouteSteps,
        firstAnchor,
        lastAnchor,
        explicitLane,
        lane: laneStart,
        laneEnd,
        labelSeg,
        labelAt,
        explicitSide,
        labelSide: explicitSide ?? "top",
        labelOffset,
        labelRotate,
        labelAnchor,
        labelDx,
        labelDy,
        labelStyle,
        labelBundle,
        labelCount,
        gridPts,
      });
    }
  }

  bundleCorridors(edgeRecords);

  const threads: Thread[] = edgeRecords.map((rec, idx) => ({
    index: idx,
    src: rec.src,
    tgt: rec.tgt,
    rawType: rec.rawType,
    family: rec.family,
    style: rec.style,
    label: rec.label,
    state: rec.state,
    params: rec.params,
    route: rec.route,
    lane: rec.lane,
    laneEnd: rec.laneEnd,
    labelSeg: rec.labelSeg,
    labelAt: rec.labelAt,
    labelSide: rec.labelSide,
    labelOffset: rec.labelOffset,
    labelRotate: rec.labelRotate,
    labelAnchor: rec.labelAnchor,
    labelDx: rec.labelDx,
    labelDy: rec.labelDy,
    labelStyle: rec.labelStyle,
    labelBundle: rec.labelBundle,
    labelCount: rec.labelCount,
    firstAnchor: rec.firstAnchor,
    lastAnchor: rec.lastAnchor,
    rawRoute: rec.rawRoute,
  }));

  return {
    id: String(raw.id),
    title: String(raw.title),
    schema: String(raw.schema ?? "rt-linkmap/v1"),
    layout,
    anchors,
    bundles,
    customFamilies,
    zones,
    stations,
    threads,
  };
}

export function parseMapYaml(yamlText: string, tokens: Tokens = DEFAULT_TOKENS): MapSpec {
  const doc = parseDocument(yamlText, { uniqueKeys: true });
  if (doc.errors.length > 0) {
    throw new Error(doc.errors.map((e) => e.message).join("; "));
  }
  assertNoDuplicateYamlKeys(doc.contents);
  const raw = doc.toJS();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("Expected YAML mapping at root of map specification.");
  }
  return parseMapObject(raw as Record<string, unknown>, tokens);
}
