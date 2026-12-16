import {
  COMPASS_VECS,
  type BundleLabelLayout,
  type ComputedLayout,
  type LengthValue,
  type Point,
  type Station,
  type StationLayout,
  type TextAnchor,
  type ThreadLayout,
} from "@radical-transparency/rt-plot";

export interface StationLabelGhost {
  compass: string;
  cx: number;
  cy: number;
  anchor: TextAnchor;
}

export interface StationLabelDragResult {
  patch: Partial<Pick<Station, "labelPos" | "labelOffsetXY" | "labelNudge">>;
  activeGhostKey: string;
  anchorPt: Point;
  labelPt: Point;
  readoutText: string;
}

export interface EdgeLabelGhost {
  key: string;
  seg: number;
  at: number;
  side: string;
  offset: string;
  cx: number;
  cy: number;
  angleDeg: number;
  label: string;
}

export interface EdgeLabelDragResult {
  seg: number;
  at: number;
  side: string;
  offset: string;
  dx: number;
  dy: number;
  activeGhostKey: string;
  anchorPt: Point;
  labelPt: Point;
  readoutText: string;
}

export interface BundleLabelGhost {
  key: string;
  at: number;
  side: string;
  offset: string;
  cx: number;
  cy: number;
  label: string;
}

export interface BundleLabelDragResult {
  patch: {
    labelAt: number;
    labelSide: string;
    labelOffset: string;
    labelDx: number;
    labelDy: number;
  };
  activeGhostKey: string;
  anchorPt: Point;
  labelPt: Point;
  readoutText: string;
}

const COMPASS_KEYS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

export function edgeLabelNormal(tx: number, ty: number, side: string): Point {
  const nx = -ty;
  const ny = tx;
  if (side === "top") return ny > 0 ? [-nx, -ny] : [nx, ny];
  if (side === "bottom") return ny < 0 ? [-nx, -ny] : [nx, ny];
  if (side === "left") return nx > 0 ? [-nx, -ny] : [nx, ny];
  if (side === "right") return nx < 0 ? [-nx, -ny] : [nx, ny];
  return ny > 0 ? [-nx, -ny] : [nx, ny];
}

function spanSideNames(tx: number, ty: number): [string, string] {
  return Math.abs(tx) >= Math.abs(ty) * 0.4 ? ["top", "bottom"] : ["left", "right"];
}

function foldSpanAngle(tx: number, ty: number): number {
  let ang = (Math.atan2(ty, tx) * 180) / Math.PI;
  if (ang > 90.0) ang -= 180.0;
  else if (ang <= -90.0) ang += 180.0;
  return Math.abs(ang) <= 1.0 ? 0.0 : ang;
}

export function computeStationLabelGhosts(
  sl: StationLayout,
  textScale = 1.0,
): StationLabelGhost[] {
  const dist = sl.outerR + 12.0 * textScale;
  return COMPASS_KEYS.map((compass) => {
    const [vx, vy, anchor] = COMPASS_VECS[compass]!;
    return {
      compass,
      cx: sl.cx + vx * dist,
      cy: sl.cy + vy * dist,
      anchor,
    };
  });
}

export function resolveStationLabelDrag(
  cursor: Point,
  sl: StationLayout,
  textScale = 1.0,
): StationLabelDragResult {
  const ghosts = computeStationLabelGhosts(sl, textScale);
  let best = ghosts[0]!;
  let bestD2 = Infinity;
  for (const g of ghosts) {
    const d2 = (cursor[0] - g.cx) * (cursor[0] - g.cx) + (cursor[1] - g.cy) * (cursor[1] - g.cy);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = g;
    }
  }

  const dx = cursor[0] - best.cx;
  const dy = cursor[1] - best.cy;
  const dist = Math.hypot(dx, dy);

  if (dist < 14.0) {
    return {
      patch: {
        labelPos: best.compass,
        labelOffsetXY: null,
        labelNudge: ["0px", "0px"],
      },
      activeGhostKey: best.compass,
      anchorPt: [best.cx, best.cy],
      labelPt: [best.cx, best.cy],
      readoutText: `${best.compass} (snapped)`,
    };
  }

  const ndx = Math.abs(dx) < 5.0 ? 0 : Math.round(dx);
  const ndy = Math.abs(dy) < 5.0 ? 0 : Math.round(dy);
  return {
    patch: {
      labelPos: best.compass,
      labelOffsetXY: null,
      labelNudge: [`${ndx}px` as LengthValue, `${ndy}px` as LengthValue],
    },
    activeGhostKey: best.compass,
    anchorPt: [best.cx, best.cy],
    labelPt: [best.cx + ndx, best.cy + ndy],
    readoutText: `${best.compass} [${ndx}px, ${ndy}px]`,
  };
}

export function computeEdgeLabelGhosts(
  tl: ThreadLayout,
  textScale = 1.0,
): EdgeLabelGhost[] {
  const ghosts: EdgeLabelGhost[] = [];
  const hasLongSpan = tl.spans.some(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) >= 18.0);
  const isPill = tl.thread.labelStyle === "pill";

  for (let seg = 0; seg < tl.spans.length; seg++) {
    const [sa, sb] = tl.spans[seg]!;
    const slen = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]);
    if (hasLongSpan && slen < 18.0) continue;
    const tx = (sb[0] - sa[0]) / (slen || 1.0);
    const ty = (sb[1] - sa[1]) / (slen || 1.0);
    const mx = 0.5 * (sa[0] + sb[0]);
    const my = 0.5 * (sa[1] + sb[1]);
    const [s1, s2] = spanSideNames(tx, ty);
    const ang = tl.thread.labelRotate ? foldSpanAngle(tx, ty) : 0.0;

    if (isPill) {
      ghosts.push({
        key: `${seg}:center`,
        seg,
        at: 0.5,
        side: s1,
        offset: "0px",
        cx: mx,
        cy: my,
        angleDeg: ang,
        label: `s${seg} on`,
      });
    }

    const sideOffPx = isPill ? 14.0 : 12.5;
    for (const side of [s1, s2]) {
      const [nx, ny] = edgeLabelNormal(tx, ty, side);
      ghosts.push({
        key: `${seg}:${side}`,
        seg,
        at: 0.5,
        side,
        offset: `${sideOffPx}px`,
        cx: mx + nx * sideOffPx * textScale,
        cy: my + ny * sideOffPx * textScale,
        angleDeg: ang,
        label: `s${seg} ${side}`,
      });
    }
  }
  return ghosts;
}

export function resolveEdgeLabelDrag(
  cursor: Point,
  tl: ThreadLayout,
  textScale = 1.0,
): EdgeLabelDragResult | null {
  if (tl.spans.length === 0) return null;
  const hasLongSpan = tl.spans.some(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) >= 10.0);

  let bestSeg = 0;
  let bestT = 0.5;
  let bestSa: Point = tl.spans[0]![0];
  let bestSb: Point = tl.spans[0]![1];
  let bestD2 = Infinity;

  for (let seg = 0; seg < tl.spans.length; seg++) {
    const [sa, sb] = tl.spans[seg]!;
    const dx = sb[0] - sa[0];
    const dy = sb[1] - sa[1];
    const len = Math.hypot(dx, dy);
    if (hasLongSpan && len < 10.0) continue;
    const len2 = dx * dx + dy * dy || 1.0;
    const tRaw = ((cursor[0] - sa[0]) * dx + (cursor[1] - sa[1]) * dy) / len2;
    const t = Math.max(0.0, Math.min(1.0, tRaw));
    const px = sa[0] + dx * t;
    const py = sa[1] + dy * t;
    const d2 = (cursor[0] - px) * (cursor[0] - px) + (cursor[1] - py) * (cursor[1] - py);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestSeg = seg;
      bestT = tRaw;
      bestSa = sa;
      bestSb = sb;
    }
  }

  const slen = Math.hypot(bestSb[0] - bestSa[0], bestSb[1] - bestSa[1]) || 1.0;
  const tx = (bestSb[0] - bestSa[0]) / slen;
  const ty = (bestSb[1] - bestSa[1]) / slen;
  const tClamped = Math.max(0.08, Math.min(0.92, bestT));
  const at = Math.abs(tClamped - 0.5) < 0.06 ? 0.5 : Number(tClamped.toFixed(2));
  const anchorX = bestSa[0] + (bestSb[0] - bestSa[0]) * at;
  const anchorY = bestSa[1] + (bestSb[1] - bestSa[1]) * at;

  const [s1, s2] = spanSideNames(tx, ty);
  const n1 = edgeLabelNormal(tx, ty, s1);
  const n2 = edgeLabelNormal(tx, ty, s2);
  const signed1 = (cursor[0] - anchorX) * n1[0] + (cursor[1] - anchorY) * n1[1];
  const side = signed1 >= 0 ? s1 : s2;
  const n = signed1 >= 0 ? n1 : n2;
  const rawOff = Math.abs(signed1) / (textScale || 1.0);

  const isPill = tl.thread.labelStyle === "pill";
  let offPx: number;
  let offsetStr: string;
  let activeGhostKey: string;

  if (isPill && rawOff < 8.0) {
    offPx = 0;
    offsetStr = "0px";
    activeGhostKey = `${bestSeg}:center`;
  } else if (!isPill && Math.abs(rawOff - 12.5) < 5.0) {
    offPx = 12.5;
    offsetStr = "12.5px";
    activeGhostKey = `${bestSeg}:${side}`;
  } else {
    offPx = Math.max(0, Math.min(80, Math.round(rawOff)));
    offsetStr = `${offPx}px`;
    activeGhostKey = `${bestSeg}:${side}`;
  }

  const labelPt: Point = [anchorX + n[0] * offPx * textScale, anchorY + n[1] * offPx * textScale];

  return {
    seg: bestSeg,
    at,
    side,
    offset: offsetStr,
    dx: 0,
    dy: 0,
    activeGhostKey,
    anchorPt: [anchorX, anchorY],
    labelPt,
    readoutText: `seg ${bestSeg} · ${side} · ${offsetStr} · at ${at.toFixed(2)}`,
  };
}

export function computeBundleCorridor(
  bl: BundleLabelLayout,
  layout: ComputedLayout,
): [Point, Point] | null {
  const members = bl.threadIndices
    .map((idx) => layout.threads.find((t) => t.thread.index === idx))
    .filter((t): t is ThreadLayout => Boolean(t && t.spans.length > 0));
  if (members.length === 0) return null;

  const isDepart = bl.id.startsWith("auto-depart-");
  const isArrive = bl.id.startsWith("auto-arrive-");

  const startPts: Point[] = [];
  const endPts: Point[] = [];
  for (const tl of members) {
    let sIdx: number;
    if (isDepart) sIdx = 0;
    else if (isArrive) sIdx = tl.spans.length - 1;
    else if (tl.thread.labelSeg !== null) {
      sIdx = Math.max(0, Math.min(tl.thread.labelSeg, tl.spans.length - 1));
    } else {
      let bestI = 0;
      let bestL = -1;
      for (let i = 0; i < tl.spans.length; i++) {
        const [a, b] = tl.spans[i]!;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l > bestL) {
          bestL = l;
          bestI = i;
        }
      }
      sIdx = bestI;
    }
    const [sa, sb] = tl.spans[sIdx]!;
    startPts.push(sa);
    endPts.push(sb);
  }

  const avgA: Point = [
    startPts.reduce((acc, p) => acc + p[0], 0) / startPts.length,
    startPts.reduce((acc, p) => acc + p[1], 0) / startPts.length,
  ];
  const avgB: Point = [
    endPts.reduce((acc, p) => acc + p[0], 0) / endPts.length,
    endPts.reduce((acc, p) => acc + p[1], 0) / endPts.length,
  ];
  return [avgA, avgB];
}

export function computeBundleLabelGhosts(
  bl: BundleLabelLayout,
  layout: ComputedLayout,
): BundleLabelGhost[] {
  const corridor = computeBundleCorridor(bl, layout);
  if (!corridor) return [];
  const [avgA, avgB] = corridor;
  const slen = Math.hypot(avgB[0] - avgA[0], avgB[1] - avgA[1]) || 1.0;
  const tx = (avgB[0] - avgA[0]) / slen;
  const ty = (avgB[1] - avgA[1]) / slen;
  const [s1, s2] = spanSideNames(tx, ty);
  const isPill = bl.label.style === "pill";
  const textScale = layout.textScale;

  const ghosts: BundleLabelGhost[] = [];
  if (isPill) {
    for (const at of [0.25, 0.5, 0.75]) {
      ghosts.push({
        key: `at:${at}`,
        at,
        side: s1,
        offset: "0px",
        cx: avgA[0] + (avgB[0] - avgA[0]) * at,
        cy: avgA[1] + (avgB[1] - avgA[1]) * at,
        label: `at ${at}`,
      });
    }
  }

  const sideOff = isPill ? 14.0 : 12.5;
  const mx = 0.5 * (avgA[0] + avgB[0]);
  const my = 0.5 * (avgA[1] + avgB[1]);
  for (const side of [s1, s2]) {
    const [nx, ny] = edgeLabelNormal(tx, ty, side);
    ghosts.push({
      key: `side:${side}`,
      at: 0.5,
      side,
      offset: `${sideOff}px`,
      cx: mx + nx * sideOff * textScale,
      cy: my + ny * sideOff * textScale,
      label: side,
    });
  }
  return ghosts;
}

export function resolveBundleLabelDrag(
  cursor: Point,
  bl: BundleLabelLayout,
  layout: ComputedLayout,
): BundleLabelDragResult | null {
  const corridor = computeBundleCorridor(bl, layout);
  if (!corridor) return null;
  const [avgA, avgB] = corridor;
  const dx = avgB[0] - avgA[0];
  const dy = avgB[1] - avgA[1];
  const slen = Math.hypot(dx, dy) || 1.0;
  const tx = dx / slen;
  const ty = dy / slen;
  const tRaw = ((cursor[0] - avgA[0]) * dx + (cursor[1] - avgA[1]) * dy) / (slen * slen);
  const tClamped = Math.max(0.08, Math.min(0.92, tRaw));
  const at = Math.abs(tClamped - 0.5) < 0.06 ? 0.5 : Number(tClamped.toFixed(2));
  const anchorX = avgA[0] + dx * at;
  const anchorY = avgA[1] + dy * at;

  const [s1, s2] = spanSideNames(tx, ty);
  const n1 = edgeLabelNormal(tx, ty, s1);
  const n2 = edgeLabelNormal(tx, ty, s2);
  const signed1 = (cursor[0] - anchorX) * n1[0] + (cursor[1] - anchorY) * n1[1];
  const side = signed1 >= 0 ? s1 : s2;
  const n = signed1 >= 0 ? n1 : n2;
  const textScale = layout.textScale || 1.0;
  const rawOff = Math.abs(signed1) / textScale;
  const isPill = bl.label.style === "pill";

  let offPx: number;
  let offsetStr: string;
  let activeGhostKey: string;
  if (isPill && rawOff < 8.0) {
    offPx = 0;
    offsetStr = "0px";
    activeGhostKey = Math.abs(at - 0.25) < 0.12 ? "at:0.25" : Math.abs(at - 0.75) < 0.12 ? "at:0.75" : "at:0.5";
  } else if (!isPill && Math.abs(rawOff - 12.5) < 5.0) {
    offPx = 12.5;
    offsetStr = "12.5px";
    activeGhostKey = `side:${side}`;
  } else {
    offPx = Math.max(0, Math.min(80, Math.round(rawOff)));
    offsetStr = `${offPx}px`;
    activeGhostKey = `side:${side}`;
  }

  return {
    patch: {
      labelAt: at,
      labelSide: side,
      labelOffset: offsetStr,
      labelDx: 0,
      labelDy: 0,
    },
    activeGhostKey,
    anchorPt: [anchorX, anchorY],
    labelPt: [anchorX + n[0] * offPx * textScale, anchorY + n[1] * offPx * textScale],
    readoutText: `bundle · ${side} · ${offsetStr} · at ${at.toFixed(2)}`,
  };
}
