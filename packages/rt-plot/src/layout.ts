import {
  HEX_NORMALS,
  buildFilletedPath,
  circleIntersectsObb,
  computeZoneGeometry,
  fmt,
  hexToPx,
  obbCorners,
  offsetPolylineEndpoints,
  parseLength,
  pointyHexVertices,
  trimPolylineToHexes,
} from "./lattice.js";
import { effectiveTokens } from "./model.js";
import { DEFAULT_TOKENS } from "./tokens.js";
import type {
  BadgePos,
  BundleLabelLayout,
  ChevronLayout,
  ComputedLayout,
  LabelLayout,
  LengthValue,
  MapSpec,
  OrientedBoxData,
  Point,
  StationLayout,
  TextAnchor,
  Thread,
  ThreadLayout,
  Tokens,
  ZoneLayout,
} from "./types.js";

export const COMPASS_VECS: Record<string, [number, number, TextAnchor]> = {
  N: [0.0, -1.0, "middle"],
  S: [0.0, 1.0, "middle"],
  E: [1.0, 0.0, "start"],
  W: [-1.0, 0.0, "end"],
  NE: [0.76, -0.76, "start"],
  NW: [-0.76, -0.76, "end"],
  SE: [0.76, 0.76, "start"],
  SW: [-0.76, 0.76, "end"],
};

const COMPASS_SIGNS: Record<string, [number, number]> = {
  N: [0, -1],
  NE: [1, -1],
  E: [1, 0],
  SE: [1, 1],
  S: [0, 1],
  SW: [-1, 1],
  W: [-1, 0],
  NW: [-1, -1],
};

function labelNormal(tx: number, ty: number, side: string): Point {
  const nx = -ty;
  const ny = tx;
  if (side === "top") return ny > 0 ? [-nx, -ny] : [nx, ny];
  if (side === "bottom") return ny < 0 ? [-nx, -ny] : [nx, ny];
  if (side === "left") return nx > 0 ? [-nx, -ny] : [nx, ny];
  if (side === "right") return nx < 0 ? [-nx, -ny] : [nx, ny];
  return ny > 0 ? [-nx, -ny] : [nx, ny];
}

function estimateLabelObb(
  text: string,
  x: number,
  y: number,
  anchor: TextAnchor,
  angleDeg: number,
  charW: number,
  lineHeight: number,
  padX = 2.0,
  padY = 1.5,
): OrientedBoxData {
  const lines = text.split("\n");
  let maxChars = 0;
  for (const line of lines) {
    if (line.length > maxChars) maxChars = line.length;
  }
  const w = maxChars * charW + 2.0 * padX;
  const h = lines.length * lineHeight + 2.0 * padY;

  let dxLocal = 0.0;
  if (anchor === "start") dxLocal = 0.5 * maxChars * charW;
  else if (anchor === "end") dxLocal = -0.5 * maxChars * charW;

  const rad = (angleDeg * Math.PI) / 180;
  const cx = x + dxLocal * Math.cos(rad);
  const cy = y + dxLocal * Math.sin(rad);
  return { cx, cy, halfW: 0.5 * w, halfH: 0.5 * h, angleDeg };
}

function shiftObb(obb: OrientedBoxData, dx: number, dy: number): OrientedBoxData {
  return { ...obb, cx: obb.cx + dx, cy: obb.cy + dy };
}

function truncateLabelLines(text: string, maxChars: number | null): string {
  if (maxChars === null || maxChars <= 0) return text;
  return text
    .split("\n")
    .map((line) => {
      if (line.length <= maxChars) return line;
      if (maxChars <= 3) return line.slice(0, maxChars);
      return `${line.slice(0, maxChars - 3).trimEnd()}...`;
    })
    .join("\n");
}

function dirBucket(a: Point, b: Point): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.hypot(dx, dy) || 1.0;
  return `${Math.round((dx / d) * 100)},${Math.round((dy / d) * 100)}`;
}

function makePillRect(obb: OrientedBoxData): [number, number, number, number] {
  return [obb.cx - obb.halfW, obb.cy - obb.halfH, 2.0 * obb.halfW, 2.0 * obb.halfH];
}

function shiftLabel(lbl: LabelLayout | null, dx: number, dy: number): LabelLayout | null {
  if (!lbl) return null;
  const nx = lbl.x + dx;
  const ny = lbl.y + dy;
  const xf = Math.abs(lbl.angleDeg) > 0.5 ? `rotate(${fmt(lbl.angleDeg)}, ${fmt(nx)}, ${fmt(ny)})` : "";
  const shiftedPill: [number, number, number, number] | null = lbl.pillRect
    ? [lbl.pillRect[0] + dx, lbl.pillRect[1] + dy, lbl.pillRect[2], lbl.pillRect[3]]
    : null;
  return {
    ...lbl,
    x: nx,
    y: ny,
    transform: xf,
    obb: shiftObb(lbl.obb, dx, dy),
    pillRect: shiftedPill,
  };
}

function glueBadge(badge: string | null, text: string): string {
  if (badge && text) return `${badge} \u00b7 ${text}`;
  if (badge) return badge;
  return text;
}

function uprightAngle(tx: number, ty: number): number {
  let ang = (Math.atan2(ty, tx) * 180) / Math.PI;
  if (ang > 90.0) ang -= 180.0;
  else if (ang <= -90.0) ang += 180.0;
  return Math.abs(ang) <= 1.0 ? 0.0 : ang;
}

function badgeRectForPos(
  px: number,
  py: number,
  innerR: number,
  outerR: number,
  text: string,
  pos: string,
): [number, number, number, number] {
  const [sx, sy] = COMPASS_SIGNS[pos] ?? [1, -1];
  if (pos === "N" || pos === "S") {
    const bx = px;
    const by = py + sy * (outerR + 1.5);
    const bw = Math.max(24.0, 6.2 * text.length + 10.0);
    const bh = 15.0;
    return [bx - 0.5 * bw, by - 0.5 * bh, bw, bh];
  }
  if (pos === "E" || pos === "W") {
    const bw = Math.max(16.0, 6.5 * text.length + 6.0);
    const bh = 14.0;
    const bx = px + sx * (outerR + 0.5 * bw + 2.0);
    const by = py;
    return [bx - 0.5 * bw, by - 0.5 * bh, bw, bh];
  }
  const bx = px + sx * innerR * 0.78;
  const by = py + sy * innerR * 0.78;
  const bw = Math.max(16.0, 6.5 * text.length + 6.0);
  const bh = 14.0;
  return [bx - 0.5 * bw, by - 0.5 * bh, bw, bh];
}

function indicatorCenterForPos(px: number, py: number, innerR: number, outerR: number, pos: string): Point {
  const [sx, sy] = COMPASS_SIGNS[pos] ?? [1, -1];
  if (pos === "N" || pos === "S") {
    return [px, py + sy * (outerR + 2.0)];
  }
  if (pos === "E" || pos === "W") {
    return [px + sx * (outerR + 3.0), py];
  }
  return [px + sx * innerR * 0.72, py + sy * innerR * 0.72];
}

interface PreThreadData {
  thread: Thread;
  rawPts: Point[];
  trimmed: Point[];
  spans: Array<[Point, Point]>;
  jogSegIdx: number | null;
  chevrons: ChevronLayout[];
  label: LabelLayout | null;
  bundleId: string | null;
}

export function computeLayout(spec: MapSpec, tokens: Tokens = DEFAULT_TOKENS): ComputedLayout {
  const effTokens = effectiveTokens(spec, tokens);
  const gridCfg = effTokens.grid;
  const gridR = gridCfg.r * spec.layout.spacing;
  const dxCell = Math.sqrt(3) * gridR;
  const textScale = spec.layout.textScale;

  const nodeR = gridCfg.nodeR;
  const hubR = gridCfg.hubR;
  const hubOuterR = gridCfg.hubOuterR;
  const laneStep = gridCfg.laneStep;
  const filletR = gridCfg.filletR;
  const chevronStep = gridCfg.chevronStep;

  const uriCharW = 7.0 * textScale;
  const uriLineH = 13.5 * textScale;
  const relCharW = 6.4 * textScale;
  const relLineH = 12.0 * textScale;
  const zoneCharW = 7.0 * textScale;
  const zoneLineH = 12.5 * textScale;

  const gridStationPos: Record<string, Point> = {};
  const gridStationOuterR: Record<string, number> = {};
  const gridStationInnerR: Record<string, number> = {};
  const gridBadges: Record<string, [number, number, number, number] | null> = {};
  const gridBadgePos: Record<string, BadgePos> = {};
  const gridMissingBadges: Record<string, Point | null> = {};
  const gridIndicators: Record<string, [Point, string, string] | null> = {};
  const gridStationLabels: Record<string, LabelLayout | null> = {};

  const fullXs: number[] = [];
  const fullYs: number[] = [];

  for (const [nid, st] of Object.entries(spec.stations)) {
    const [px, py] = hexToPx(st.col, st.row, gridR);
    gridStationPos[nid] = [px, py];
    const isHub = st.style === "hub";
    const innerR = isHub ? hubR : nodeR;
    const outerR = isHub ? hubOuterR : nodeR;
    gridStationInnerR[nid] = innerR;
    gridStationOuterR[nid] = outerR;

    for (const [vx, vy] of pointyHexVertices(px, py, outerR)) {
      fullXs.push(vx);
      fullYs.push(vy);
    }

    const indOccupiesNe =
      (st.indicator !== null && st.indicator !== false && st.indicator.pos === "NE") ||
      (st.style === "missing" && st.indicator === null);
    const effBadgePos: BadgePos =
      indOccupiesNe && !st.badgePosExplicit && st.badgePos === "NE" ? "N" : st.badgePos;
    gridBadgePos[nid] = effBadgePos;

    let badgeRect: [number, number, number, number] | null = null;
    if (st.badge) {
      badgeRect = badgeRectForPos(px, py, innerR, outerR, st.badge, effBadgePos);
      const [rx, ry, bw, bh] = badgeRect;
      fullXs.push(rx, rx + bw);
      fullYs.push(ry, ry + bh);
    }
    gridBadges[nid] = badgeRect;

    let missingC: Point | null = null;
    let indicatorData: [Point, string, string] | null = null;
    if (st.indicator === false) {
      missingC = null;
    } else if (st.indicator !== null) {
      const [mx, my] = indicatorCenterForPos(px, py, innerR, outerR, st.indicator.pos);
      const tone = st.indicator.tone || (st.style === "missing" ? "muted" : "ink");
      indicatorData = [[mx, my], st.indicator.icon, tone];
      fullXs.push(mx - 6.5, mx + 6.5);
      fullYs.push(my - 6.5, my + 6.5);
    } else if (st.style === "missing" && !(st.badge && effBadgePos === "NE")) {
      const [mx, my] = indicatorCenterForPos(px, py, innerR, outerR, "NE");
      missingC = [mx, my];
      fullXs.push(mx - 6.5, mx + 6.5);
      fullYs.push(my - 6.5, my + 6.5);
    }
    gridMissingBadges[nid] = missingC;
    gridIndicators[nid] = indicatorData;

    let lblLayout: LabelLayout | null = null;
    if (st.label || st.labelBadge) {
      const dispLabel = truncateLabelLines(st.label, st.labelMaxChars);
      let lx: number;
      let ly: number;
      let anchor: TextAnchor;
      if (st.labelOffsetXY !== null) {
        const ox = parseLength(st.labelOffsetXY[0], dxCell);
        const oy = parseLength(st.labelOffsetXY[1], dxCell);
        lx = px + ox;
        ly = py + oy;
        const defaultAnchor: TextAnchor = ox > 2.0 ? "start" : ox < -2.0 ? "end" : "middle";
        anchor = st.labelAnchor ?? defaultAnchor;
      } else if (st.labelPos !== null && st.labelPos in COMPASS_VECS) {
        const [vx, vy, defaultAnchor] = COMPASS_VECS[st.labelPos]!;
        const dist = outerR + 12.0 * textScale;
        const ndx = parseLength(st.labelNudge[0], dxCell);
        const ndy = parseLength(st.labelNudge[1], dxCell);
        lx = px + vx * dist + ndx;
        ly = py + vy * dist + ndy;
        anchor = st.labelAnchor ?? defaultAnchor;
      } else {
        lx = px;
        ly = py;
        anchor = st.labelAnchor ?? "middle";
      }

      if (st.labelStyle === "pill") {
        const padX = 7.0 * textScale;
        const padY = 3.5 * textScale;
        if (st.labelBadge) {
          const bw = st.labelBadge.length * uriCharW + 10.0 * textScale;
          const lines = dispLabel ? dispLabel.split("\n") : [];
          let maxChars = 0;
          for (const line of lines) {
            if (line.length > maxChars) maxChars = line.length;
          }
          const tw = dispLabel ? maxChars * uriCharW + 12.0 * textScale : 0.0;
          const w = bw + tw;
          const h = Math.max(1, lines.length) * uriLineH + 2.0 * padY;
          const cx = anchor === "start" ? lx + 0.5 * w : anchor === "end" ? lx - 0.5 * w : lx;
          const obb: OrientedBoxData = { cx, cy: ly, halfW: 0.5 * w, halfH: 0.5 * h, angleDeg: 0.0 };
          lblLayout = {
            text: dispLabel,
            x: cx,
            y: ly,
            anchor: "middle",
            angleDeg: 0.0,
            transform: "",
            lineHeight: uriLineH,
            obb,
            style: "pill",
            pillRect: makePillRect(obb),
            badgeText: st.labelBadge,
            splitBadgeW: bw,
            countText: null,
            countCapW: 0.0,
          };
        } else {
          const obb = estimateLabelObb(dispLabel, lx, ly, anchor, 0.0, uriCharW, uriLineH, padX, padY);
          lblLayout = {
            text: dispLabel,
            x: lx,
            y: ly,
            anchor,
            angleDeg: 0.0,
            transform: "",
            lineHeight: uriLineH,
            obb,
            style: "pill",
            pillRect: makePillRect(obb),
            badgeText: null,
            splitBadgeW: 0.0,
            countText: null,
            countCapW: 0.0,
          };
        }
      } else {
        const gluedText = glueBadge(st.labelBadge, dispLabel);
        const obb = estimateLabelObb(gluedText, lx, ly, anchor, 0.0, uriCharW, uriLineH);
        lblLayout = {
          text: gluedText,
          x: lx,
          y: ly,
          anchor,
          angleDeg: 0.0,
          transform: "",
          lineHeight: uriLineH,
          obb,
          style: "normal",
          pillRect: null,
          badgeText: null,
          splitBadgeW: 0.0,
          countText: null,
          countCapW: 0.0,
        };
      }
      for (const [cxO, cyO] of obbCorners(lblLayout.obb)) {
        fullXs.push(cxO);
        fullYs.push(cyO);
      }
    }
    gridStationLabels[nid] = lblLayout;
  }

  // 2. Grid-space zones
  const zoneGeoms = spec.zones.map((zn) => computeZoneGeometry(zn.raw, gridStationPos, gridR));
  const gridZoneLabels: Array<LabelLayout | null> = [];
  for (const zg of zoneGeoms) {
    for (const [vx, vy] of zg.points) {
      fullXs.push(vx);
      fullYs.push(vy);
    }

    const zn = zg.spec;
    const zlabel = String(zn.label ?? "");
    const zBadge = zn.label_badge ? String(zn.label_badge) : null;
    const zLstyle = String(zn.label_style ?? "normal").trim().toLowerCase();
    let zLbl: LabelLayout | null = null;

    if (zlabel || zBadge) {
      if (zg.shape === "poly") {
        const edgeMap = zg.edgeMap ?? {};
        let ledge = String(zn.label_edge ?? "NE");
        if (!(ledge in edgeMap)) {
          const firstKey = Object.keys(edgeMap)[0];
          if (firstKey) ledge = firstKey;
        }
        if (ledge in edgeMap) {
          const [p0, p1] = edgeMap[ledge]!;
          let ea: Point;
          let eb: Point;
          if (p1[0] < p0[0] - 1e-3 || (Math.abs(p1[0] - p0[0]) <= 1e-3 && p1[1] < p0[1])) {
            ea = p1;
            eb = p0;
          } else {
            ea = p0;
            eb = p1;
          }
          const elen = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]) || 1.0;
          const tx = (eb[0] - ea[0]) / elen;
          const ty = (eb[1] - ea[1]) / elen;
          const lt = Number(zn.label_t ?? 0.5);
          let lx = ea[0] + (eb[0] - ea[0]) * lt;
          let ly = ea[1] + (eb[1] - ea[1]) * lt;
          const [nx, ny] = HEX_NORMALS[ledge]!;
          const lside = String(zn.label_side ?? "inside");
          const sign = lside === "outside" ? 1.0 : -1.0;
          const defaultOff =
            (lside === "outside" && zLstyle === "pill" ? 14.0 : lside === "outside" ? 11.0 : 13.0) * textScale;
          const loff =
            "label_offset" in zn && zn.label_offset !== undefined
              ? parseLength(zn.label_offset as LengthValue, dxCell)
              : defaultOff;
          lx += sign * nx * loff + Number(zn.label_dx ?? 0.0);
          ly += sign * ny * loff + Number(zn.label_dy ?? 0.0);
          const anc = String(zn.label_anchor ?? "middle") as TextAnchor;
          const zRot = zn.label_rotate !== undefined ? Boolean(zn.label_rotate) : true;
          const ang = zRot ? uprightAngle(tx, ty) : 0.0;

          if (zLstyle === "pill") {
            const bw = zBadge ? zBadge.length * zoneCharW + 12.0 * textScale : 0.0;
            const tw = zlabel ? zlabel.length * zoneCharW + 14.0 * textScale : 0.0;
            const w = bw + tw;
            const h = zoneLineH + 7.0 * textScale;
            const dxLoc = anc === "start" ? 0.5 * w : anc === "end" ? -0.5 * w : 0.0;
            const rad = (ang * Math.PI) / 180;
            const cx = lx + dxLoc * Math.cos(rad);
            const cy = ly + dxLoc * Math.sin(rad);
            const obb: OrientedBoxData = { cx, cy, halfW: 0.5 * w, halfH: 0.5 * h, angleDeg: ang };
            zLbl = {
              text: zlabel,
              x: cx,
              y: cy,
              anchor: "middle",
              angleDeg: ang,
              transform: "",
              lineHeight: zoneLineH,
              obb,
              style: "pill",
              pillRect: makePillRect(obb),
              badgeText: zBadge,
              splitBadgeW: bw,
              countText: null,
              countCapW: 0.0,
            };
          } else {
            const gluedZ = glueBadge(zBadge, zlabel);
            const obb = estimateLabelObb(gluedZ, lx, ly, anc, ang, zoneCharW, zoneLineH);
            zLbl = {
              text: gluedZ,
              x: lx,
              y: ly,
              anchor: anc,
              angleDeg: ang,
              transform: "",
              lineHeight: zoneLineH,
              obb,
              style: "normal",
              pillRect: null,
              badgeText: null,
              splitBadgeW: 0.0,
              countText: null,
              countCapW: 0.0,
            };
          }
        }
      } else {
        const [x0, y0, zw, zh] = zg.bounds!;
        const lpos = String(zn.label_pos ?? "SW").toUpperCase();
        const lside = String(zn.label_side ?? "inside");
        const hasCustomRectOffset = "label_offset" in zn || lside === "outside";
        const defaultRectOff = 12.0 * textScale;
        const roff =
          "label_offset" in zn && zn.label_offset !== undefined
            ? parseLength(zn.label_offset as LengthValue, dxCell)
            : defaultRectOff;

        let lx: number;
        let defaultAnc: TextAnchor;
        if (lpos === "N" || lpos === "S") {
          lx = x0 + 0.5 * zw;
          defaultAnc = "middle";
        } else if (lpos.includes("W")) {
          lx = lpos === "W" && lside === "outside" ? x0 - roff : x0 + 12.0;
          defaultAnc = lpos === "W" && lside === "outside" ? "end" : "start";
        } else {
          lx = lpos === "E" && lside === "outside" ? x0 + zw + roff : x0 + zw - 12.0;
          defaultAnc = lpos === "E" && lside === "outside" ? "start" : "end";
        }

        let ly: number;
        if (lpos === "E" || lpos === "W") {
          ly = y0 + 0.5 * zh;
        } else if (lpos.includes("N")) {
          if (hasCustomRectOffset) {
            ly = lside === "outside" ? y0 - roff : y0 + roff;
          } else {
            ly = y0 + 15.0;
          }
        } else {
          if (hasCustomRectOffset) {
            ly = lside === "outside" ? y0 + zh + roff : y0 + zh - roff;
          } else {
            ly = y0 + zh - 12.0;
          }
        }

        const anc = (zn.label_anchor ?? defaultAnc) as TextAnchor;
        if (zLstyle === "pill") {
          const bw = zBadge ? zBadge.length * zoneCharW + 12.0 * textScale : 0.0;
          const tw = zlabel ? zlabel.length * zoneCharW + 14.0 * textScale : 0.0;
          const w = bw + tw;
          const h = zoneLineH + 7.0 * textScale;
          const cx = anc === "start" ? lx + 0.5 * w : anc === "end" ? lx - 0.5 * w : lx;
          const cy = ly;
          const obb: OrientedBoxData = { cx, cy, halfW: 0.5 * w, halfH: 0.5 * h, angleDeg: 0.0 };
          zLbl = {
            text: zlabel,
            x: cx,
            y: cy,
            anchor: "middle",
            angleDeg: 0.0,
            transform: "",
            lineHeight: zoneLineH,
            obb,
            style: "pill",
            pillRect: makePillRect(obb),
            badgeText: zBadge,
            splitBadgeW: bw,
            countText: null,
            countCapW: 0.0,
          };
        } else {
          const gluedZ = glueBadge(zBadge, zlabel);
          const obb = estimateLabelObb(gluedZ, lx, ly, anc, 0.0, zoneCharW, zoneLineH);
          zLbl = {
            text: gluedZ,
            x: lx,
            y: ly,
            anchor: anc,
            angleDeg: 0.0,
            transform: "",
            lineHeight: zoneLineH,
            obb,
            style: "normal",
            pillRect: null,
            badgeText: null,
            splitBadgeW: 0.0,
            countText: null,
            countCapW: 0.0,
          };
        }
      }
    }

    if (zLbl !== null) {
      for (const [cxO, cyO] of obbCorners(zLbl.obb)) {
        fullXs.push(cxO);
        fullYs.push(cyO);
      }
    }
    gridZoneLabels.push(zLbl);
  }

  // 3. Grid-space threads (first pass)
  const rawThreadData: PreThreadData[] = [];
  for (const th of spec.threads) {
    const srcC = gridStationPos[th.src];
    const tgtC = gridStationPos[th.tgt];
    if (!srcC || !tgtC) continue;

    const rawPts: Point[] = [srcC, ...th.route.map(([c, r]) => hexToPx(c, r, gridR)), tgtC];
    const resolvedEnd = th.laneEnd === null ? th.lane : th.laneEnd;
    const [shifted, jogSegIdx] = offsetPolylineEndpoints(rawPts, th.lane * laneStep, resolvedEnd * laneStep);
    const srcRim = gridStationOuterR[th.src]! + 1.5;
    const tgtRim = gridStationOuterR[th.tgt]! + 2.2;
    const trimmed = trimPolylineToHexes(shifted, srcC, srcRim, tgtC, tgtRim);
    for (const [px, py] of trimmed) {
      fullXs.push(px);
      fullYs.push(py);
    }

    const [, spans] = buildFilletedPath(trimmed, filletR);
    const stCfg = effTokens.styles[th.style] ?? effTokens.styles.declared!;

    const chevrons: ChevronLayout[] = [];
    for (const [a, b] of spans) {
      const spanLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (spanLen < 22.0) continue;
      const tx = (b[0] - a[0]) / spanLen;
      const ty = (b[1] - a[1]) / spanLen;
      const angDeg = (Math.atan2(ty, tx) * 180) / Math.PI;
      const nChev = Math.max(1, Math.round((spanLen - 10.0) / chevronStep));
      const halfSpanUsed = 0.5 * (nChev - 1) * chevronStep;
      const midS = 0.5 * spanLen;
      for (let idx = 0; idx < nChev; idx++) {
        let s = midS - halfSpanUsed + idx * chevronStep;
        s = Math.max(13.0, Math.min(spanLen - 13.0, s));
        chevrons.push({
          cx: a[0] + tx * s,
          cy: a[1] + ty * s,
          angleDeg: angDeg,
          scale: stCfg.chevronScale,
        });
      }
    }

    rawThreadData.push({
      thread: th,
      rawPts,
      trimmed,
      spans,
      jogSegIdx,
      chevrons,
      label: null,
      bundleId: null,
    });
  }

  // 3b. Bulk / bundled predicate labels
  const bundledIndices = new Set<number>();
  const bundleDefs: Array<[string, "explicit" | "depart" | "arrive", PreThreadData[]]> = [];

  const namedGroups = new Map<string, PreThreadData[]>();
  for (const td of rawThreadData) {
    const th = td.thread;
    if ((!th.label && !th.labelBadge) || td.spans.length === 0) continue;
    if (th.labelBundle !== null && th.labelBundle !== "auto") {
      const arr = namedGroups.get(th.labelBundle) ?? [];
      arr.push(td);
      namedGroups.set(th.labelBundle, arr);
    }
  }
  for (const [bid, members] of namedGroups.entries()) {
    if (members.length >= 2) {
      bundleDefs.push([bid, "explicit", members]);
      for (const td of members) bundledIndices.add(td.thread.index);
    }
  }

  if (spec.layout.bundleLabels === "auto") {
    const departGroups = new Map<string, PreThreadData[]>();
    for (const td of rawThreadData) {
      const th = td.thread;
      if (bundledIndices.has(th.index) || (!th.label && !th.labelBadge) || td.spans.length === 0) continue;
      if (th.labelBundle !== "auto") continue;
      const s0 = td.spans[0]!;
      const corridorTok = `dir:${dirBucket(s0[0], s0[1])}`;
      const gkey = `${th.src}\0${corridorTok}\0${th.family}\0${th.style}\0${th.label}\0${th.labelBadge ?? ""}\0${th.state}`;
      const arr = departGroups.get(gkey) ?? [];
      arr.push(td);
      departGroups.set(gkey, arr);
    }
    let departSeq = 0;
    for (const members of departGroups.values()) {
      if (members.length < 2) continue;
      departSeq++;
      const bid = `auto-depart-${members[0]!.thread.src}-${departSeq}`;
      bundleDefs.push([bid, "depart", members]);
      for (const td of members) bundledIndices.add(td.thread.index);
    }

    const arriveGroups = new Map<string, PreThreadData[]>();
    for (const td of rawThreadData) {
      const th = td.thread;
      if (bundledIndices.has(th.index) || (!th.label && !th.labelBadge) || td.spans.length === 0) continue;
      if (th.labelBundle !== "auto") continue;
      const sLast = td.spans[td.spans.length - 1]!;
      const corridorTok = `dir:${dirBucket(sLast[0], sLast[1])}`;
      const gkey = `${th.tgt}\0${corridorTok}\0${th.family}\0${th.style}\0${th.label}\0${th.labelBadge ?? ""}\0${th.state}`;
      const arr = arriveGroups.get(gkey) ?? [];
      arr.push(td);
      arriveGroups.set(gkey, arr);
    }
    let arriveSeq = 0;
    for (const members of arriveGroups.values()) {
      if (members.length < 2) continue;
      arriveSeq++;
      const bid = `auto-arrive-${members[0]!.thread.tgt}-${arriveSeq}`;
      bundleDefs.push([bid, "arrive", members]);
      for (const td of members) bundledIndices.add(td.thread.index);
    }
  }

  const gridBundleLabels: BundleLabelLayout[] = [];
  const bundlePillById: Record<string, OrientedBoxData> = {};

  for (const [bid, segKind, members] of bundleDefs) {
    const firstTh = members[0]!.thread;
    const count = members.length;
    const baseText = firstTh.label;
    const bBadge = firstTh.labelBadge;
    const countOpt = firstTh.labelCount;

    let countText: string | null;
    if (countOpt === false) countText = null;
    else if (typeof countOpt === "number") countText = String(countOpt);
    else countText = String(count);

    const bStyle = firstTh.labelStyle ?? "pill";
    const bRotate = firstTh.labelRotate;
    const bAt = firstTh.labelAt;
    const bSide = firstTh.labelSide;
    const bOffRaw: LengthValue = bStyle === "pill" && firstTh.labelOffset === "12.5px" ? "0px" : firstTh.labelOffset;
    const bDx = firstTh.labelDx;
    const bDy = firstTh.labelDy;

    const anchorPts: Point[] = [];
    let refTangent: Point = [1.0, 0.0];
    for (let mIdx = 0; mIdx < members.length; mIdx++) {
      const td = members[mIdx]!;
      const mSpans = td.spans;
      const mTh = td.thread;
      let sIdx: number;
      if (segKind === "depart") {
        sIdx = 0;
      } else if (segKind === "arrive") {
        sIdx = mSpans.length - 1;
      } else {
        let idx = mTh.labelSeg;
        if (idx !== null && td.jogSegIdx !== null && idx >= td.jogSegIdx) idx += 1;
        if (idx === null) {
          let bestIdx = 0;
          let bestLen = -1;
          for (let i = 0; i < mSpans.length; i++) {
            const [sa, sb] = mSpans[i]!;
            const l = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]);
            if (l > bestLen) {
              bestLen = l;
              bestIdx = i;
            }
          }
          idx = bestIdx;
        }
        sIdx = idx;
      }
      sIdx = Math.max(0, Math.min(sIdx, mSpans.length - 1));
      const [sa, sb] = mSpans[sIdx]!;
      anchorPts.push([sa[0] + (sb[0] - sa[0]) * bAt, sa[1] + (sb[1] - sa[1]) * bAt]);
      if (mIdx === 0) {
        const slen = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]) || 1.0;
        refTangent = [(sb[0] - sa[0]) / slen, (sb[1] - sa[1]) / slen];
      }
    }

    let bx = anchorPts.reduce((acc, p) => acc + p[0], 0) / anchorPts.length;
    let by = anchorPts.reduce((acc, p) => acc + p[1], 0) / anchorPts.length;
    const loff = parseLength(bOffRaw, dxCell) * textScale;
    if (Math.abs(loff) > 1e-6) {
      const [nx, ny] = labelNormal(refTangent[0], refTangent[1], bSide);
      bx += nx * loff;
      by += ny * loff;
    }
    bx += bDx;
    by += bDy;

    const ang = bRotate ? uprightAngle(refTangent[0], refTangent[1]) : 0.0;

    let lbl: LabelLayout;
    if (bStyle === "pill") {
      const padX = 7.0 * textScale;
      const padY = 3.5 * textScale;
      const bw = bBadge ? bBadge.length * relCharW + 11.0 * textScale : 0.0;
      const capW =
        countText !== null ? Math.max(18.0 * textScale, countText.length * relCharW + 11.0 * textScale) : 0.0;
      if (bBadge || countText !== null) {
        const lines = baseText ? baseText.split("\n") : [];
        let maxChars = 0;
        for (const line of lines) {
          if (line.length > maxChars) maxChars = line.length;
        }
        const bodyW = baseText ? maxChars * relCharW + 2.0 * padX : 0.0;
        const totalW = bw + bodyW + capW;
        const totalH = Math.max(1, lines.length) * relLineH + 2.0 * padY;
        const obb: OrientedBoxData = { cx: bx, cy: by, halfW: 0.5 * totalW, halfH: 0.5 * totalH, angleDeg: ang };
        lbl = {
          text: baseText,
          x: bx,
          y: by,
          anchor: "middle",
          angleDeg: ang,
          transform: "",
          lineHeight: relLineH,
          obb,
          style: "pill",
          pillRect: makePillRect(obb),
          badgeText: bBadge,
          splitBadgeW: bw,
          countText,
          countCapW: capW,
        };
      } else {
        const obb = estimateLabelObb(baseText, bx, by, "middle", ang, relCharW, relLineH, padX, padY);
        lbl = {
          text: baseText,
          x: bx,
          y: by,
          anchor: "middle",
          angleDeg: ang,
          transform: "",
          lineHeight: relLineH,
          obb,
          style: "pill",
          pillRect: makePillRect(obb),
          badgeText: null,
          splitBadgeW: 0.0,
          countText: null,
          countCapW: 0.0,
        };
      }
      bundlePillById[bid] = lbl.obb;
    } else {
      const gluedB = glueBadge(bBadge, baseText);
      const dispText = countText !== null ? `${gluedB} (${countText})` : gluedB;
      const obb = estimateLabelObb(dispText, bx, by, "middle", ang, relCharW, relLineH);
      lbl = {
        text: dispText,
        x: bx,
        y: by,
        anchor: "middle",
        angleDeg: ang,
        transform: "",
        lineHeight: relLineH,
        obb,
        style: "normal",
        pillRect: null,
        badgeText: null,
        splitBadgeW: 0.0,
        countText: null,
        countCapW: 0.0,
      };
    }

    for (const [cxO, cyO] of obbCorners(lbl.obb)) {
      fullXs.push(cxO);
      fullYs.push(cyO);
    }

    const memberIndices = members.map((td) => td.thread.index);
    for (const td of members) td.bundleId = bid;

    gridBundleLabels.push({
      id: bid,
      threadIndices: memberIndices,
      family: firstTh.family,
      style: firstTh.style,
      state: firstTh.state,
      count,
      label: lbl,
      cssClasses: firstTh.cssClasses,
      htmlId: null,
    });
  }

  // 3c. Single-thread labels & chevron suppression under pills
  for (const td of rawThreadData) {
    const th = td.thread;
    const spans = td.spans;
    const jogSegIdx = td.jogSegIdx;

    let thLbl: LabelLayout | null = null;
    if (!bundledIndices.has(th.index) && (th.label || th.labelBadge) && spans.length > 0) {
      let segIdx = th.labelSeg;
      if (segIdx !== null && jogSegIdx !== null && segIdx >= jogSegIdx) segIdx += 1;
      if (segIdx === null) {
        let bestIdx = 0;
        let bestLen = -1;
        for (let i = 0; i < spans.length; i++) {
          const [sa, sb] = spans[i]!;
          const l = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]);
          if (l > bestLen) {
            bestLen = l;
            bestIdx = i;
          }
        }
        segIdx = bestIdx;
      }
      segIdx = Math.min(segIdx, spans.length - 1);
      const [sa, sb] = spans[segIdx]!;
      const slen = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]) || 1.0;
      const tx = (sb[0] - sa[0]) / slen;
      const ty = (sb[1] - sa[1]) / slen;
      let lx = sa[0] + (sb[0] - sa[0]) * th.labelAt;
      let ly = sa[1] + (sb[1] - sa[1]) * th.labelAt;
      const [nx, ny] = labelNormal(tx, ty, th.labelSide);
      const loff = parseLength(th.labelOffset, dxCell) * textScale;
      lx += nx * loff + th.labelDx;
      ly += ny * loff + th.labelDy;

      let anchor: TextAnchor = th.labelAnchor ?? "middle";
      let ang = 0.0;
      if (th.labelRotate) {
        ang = uprightAngle(tx, ty);
      } else if (th.labelAnchor === null && Math.abs(loff) > 1e-6) {
        if (th.labelSide === "left") anchor = "end";
        else if (th.labelSide === "right") anchor = "start";
      }

      if (th.labelStyle === "pill") {
        const padX = 7.0 * textScale;
        const padY = 3.5 * textScale;
        if (th.labelBadge) {
          const bw = th.labelBadge.length * relCharW + 11.0 * textScale;
          const lines = th.label ? th.label.split("\n") : [];
          let maxChars = 0;
          for (const line of lines) {
            if (line.length > maxChars) maxChars = line.length;
          }
          const bodyW = th.label ? maxChars * relCharW + 2.0 * padX : 0.0;
          const totalW = bw + bodyW;
          const totalH = Math.max(1, lines.length) * relLineH + 2.0 * padY;
          const dxLoc = anchor === "start" ? 0.5 * totalW : anchor === "end" ? -0.5 * totalW : 0.0;
          const rad = (ang * Math.PI) / 180;
          const cx = lx + dxLoc * Math.cos(rad);
          const cy = ly + dxLoc * Math.sin(rad);
          const obb: OrientedBoxData = { cx, cy, halfW: 0.5 * totalW, halfH: 0.5 * totalH, angleDeg: ang };
          thLbl = {
            text: th.label,
            x: cx,
            y: cy,
            anchor: "middle",
            angleDeg: ang,
            transform: "",
            lineHeight: relLineH,
            obb,
            style: "pill",
            pillRect: makePillRect(obb),
            badgeText: th.labelBadge,
            splitBadgeW: bw,
            countText: null,
            countCapW: 0.0,
          };
        } else {
          const obb = estimateLabelObb(th.label, lx, ly, anchor, ang, relCharW, relLineH, padX, padY);
          thLbl = {
            text: th.label,
            x: lx,
            y: ly,
            anchor,
            angleDeg: ang,
            transform: "",
            lineHeight: relLineH,
            obb,
            style: "pill",
            pillRect: makePillRect(obb),
            badgeText: null,
            splitBadgeW: 0.0,
            countText: null,
            countCapW: 0.0,
          };
        }
      } else {
        const gluedT = glueBadge(th.labelBadge, th.label);
        const obb = estimateLabelObb(gluedT, lx, ly, anchor, ang, relCharW, relLineH);
        thLbl = {
          text: gluedT,
          x: lx,
          y: ly,
          anchor,
          angleDeg: ang,
          transform: "",
          lineHeight: relLineH,
          obb,
          style: "normal",
          pillRect: null,
          badgeText: null,
          splitBadgeW: 0.0,
          countText: null,
          countCapW: 0.0,
        };
      }
      for (const [cxO, cyO] of obbCorners(thLbl.obb)) {
        fullXs.push(cxO);
        fullYs.push(cyO);
      }
    }
    td.label = thLbl;

    const pillObbs: OrientedBoxData[] = [];
    if (thLbl !== null && thLbl.style === "pill") pillObbs.push(thLbl.obb);
    if (td.bundleId && bundlePillById[td.bundleId]) {
      pillObbs.push(bundlePillById[td.bundleId]!);
    }
    if (pillObbs.length > 0) {
      td.chevrons = td.chevrons.filter(
        (ch) => !pillObbs.some((pObb) => circleIntersectsObb(ch.cx, ch.cy, 3.5, pObb, 1.5)),
      );
    }
  }

  // 4. Canvas size from full bounding box + per-side margin
  const [mTop, mRight, mBottom, mLeft] = spec.layout.margin.map((m) => parseLength(m, dxCell)) as [
    number,
    number,
    number,
    number,
  ];
  const minX = Math.min(...fullXs);
  const maxX = Math.max(...fullXs);
  const minY = Math.min(...fullYs);
  const maxY = Math.max(...fullYs);
  const width = Math.ceil(maxX - minX + mLeft + mRight);
  const height = Math.ceil(maxY - minY + mTop + mBottom);
  const originX = mLeft - minX;
  const originY = mTop - minY;

  const shiftPt = (pt: Point): Point => [originX + pt[0], originY + pt[1]];

  const zonesOut: ZoneLayout[] = zoneGeoms.map((zg, i) => {
    const znSpec = spec.zones[i]!;
    const cpts = zg.points.map(shiftPt);
    let bounds: [number, number, number, number] | null = null;
    if (zg.shape === "rect" && zg.bounds) {
      const [x0, y0, zw, zh] = zg.bounds;
      const [sx, sy] = shiftPt([x0, y0]);
      bounds = [sx, sy, zw, zh];
    }
    let edgeMapC: Record<string, [Point, Point]> | null = null;
    if (zg.shape === "poly" && zg.edgeMap) {
      edgeMapC = {};
      for (const [k, [p0, p1]] of Object.entries(zg.edgeMap)) {
        edgeMapC[k] = [shiftPt(p0), shiftPt(p1)];
      }
    }
    return {
      spec: zg.spec,
      shape: zg.shape,
      points: cpts,
      bounds,
      label: shiftLabel(gridZoneLabels[i] ?? null, originX, originY),
      edgeMap: edgeMapC,
      cssClasses: znSpec.cssClasses,
      htmlId: znSpec.htmlId,
    };
  });

  const stationsOut: Record<string, StationLayout> = {};
  for (const [nid, st] of Object.entries(spec.stations)) {
    const [cx, cy] = shiftPt(gridStationPos[nid]!);
    const brect = gridBadges[nid] ?? null;
    const shiftedBrect: [number, number, number, number] | null = brect
      ? [brect[0] + originX, brect[1] + originY, brect[2], brect[3]]
      : null;
    const mbc = gridMissingBadges[nid] ?? null;
    const shiftedMbc = mbc ? shiftPt(mbc) : null;
    const indData = gridIndicators[nid] ?? null;
    const shiftedIpc = indData ? shiftPt(indData[0]) : null;
    stationsOut[nid] = {
      station: st,
      cx,
      cy,
      innerR: gridStationInnerR[nid]!,
      outerR: gridStationOuterR[nid]!,
      badgeRect: shiftedBrect,
      label: shiftLabel(gridStationLabels[nid] ?? null, originX, originY),
      badgePos: gridBadgePos[nid] ?? st.badgePos,
      missingBadgeCenter: shiftedMbc,
      indicatorCenter: shiftedIpc,
      indicatorIcon: indData ? indData[1] : null,
      indicatorTone: indData ? indData[2] : null,
    };
  }

  const threadsOut: ThreadLayout[] = rawThreadData.map((td) => {
    const trimmedC = td.trimmed.map(shiftPt);
    const [pathD, spansC] = buildFilletedPath(trimmedC, filletR);
    const chevronsC: ChevronLayout[] = td.chevrons.map((ch) => ({
      cx: originX + ch.cx,
      cy: originY + ch.cy,
      angleDeg: ch.angleDeg,
      scale: ch.scale,
    }));
    return {
      thread: td.thread,
      rawGridPts: td.rawPts,
      trimmedPts: trimmedC,
      pathD,
      spans: spansC,
      chevrons: chevronsC,
      dockPt: trimmedC[trimmedC.length - 1]!,
      label: shiftLabel(td.label, originX, originY),
      bundleId: td.bundleId,
    };
  });

  const bundleLabelsOut: BundleLabelLayout[] = gridBundleLabels.map((bl) => ({
    ...bl,
    label: shiftLabel(bl.label, originX, originY)!,
  }));

  return {
    spec,
    width,
    height,
    originX,
    originY,
    gridR,
    textScale,
    zones: zonesOut,
    stations: stationsOut,
    threads: threadsOut,
    bundleLabels: bundleLabelsOut,
  };
}
