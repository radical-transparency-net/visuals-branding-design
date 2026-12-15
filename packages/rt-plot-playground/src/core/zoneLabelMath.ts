import { HEX_NORMALS, type CompassPos, type Point, type ZoneLayout } from "@radical-transparency/rt-plot";

export type RectCompassPos = CompassPos;

export interface ZoneLabelGhost {
  key: string;
  shape: "poly" | "rect";
  edge?: string;
  pos?: RectCompassPos;
  side: "inside" | "outside";
  cx: number;
  cy: number;
  anchorX: number;
  anchorY: number;
  nx: number;
  ny: number;
  defaultOffset: number;
  angleDeg: number;
  label: string;
}

export interface ZoneLabelDragResult {
  patch: Record<string, unknown>;
  activeGhostKey: string;
  anchorPt: Point;
  labelPt: Point;
  readoutText: string;
  edge?: string;
  pos?: RectCompassPos;
  side: "inside" | "outside";
  offsetPx: number;
  at?: number;
}

const EDGE_ORDER = ["E", "SE", "SW", "W", "NW", "NE"] as const;
const RECT_POSITIONS: RectCompassPos[] = ["NW", "N", "NE", "E", "SE", "S", "SW", "W"];

function canonicalEdgeSpan(p0: Point, p1: Point): [Point, Point] {
  if (p1[0] < p0[0] - 1e-3 || (Math.abs(p1[0] - p0[0]) <= 1e-3 && p1[1] < p0[1])) {
    return [p1, p0];
  }
  return [p0, p1];
}

function foldEdgeAngle(tx: number, ty: number): number {
  let ang = (Math.atan2(ty, tx) * 180) / Math.PI;
  if (ang > 90.0) ang -= 180.0;
  else if (ang <= -90.0) ang += 180.0;
  return Math.abs(ang) > 0.5 ? ang : 0.0;
}

export function defaultZoneLabelOffsetPx(
  zStyle: string,
  side: "inside" | "outside",
  textScale = 1.0,
  shape: "poly" | "rect" = "poly",
): number {
  if (shape === "rect") return 12.0 * textScale;
  if (side === "outside") {
    return (zStyle === "split_pill" ? 14.0 : 11.0) * textScale;
  }
  return 13.0 * textScale;
}

function rectAnchorForPos(
  x0: number,
  y0: number,
  zw: number,
  zh: number,
  pos: RectCompassPos,
): { ax: number; ay: number; nx: number; ny: number } {
  let ax: number;
  let nx = 0;
  if (pos === "N" || pos === "S") {
    ax = x0 + 0.5 * zw;
  } else if (pos.includes("W")) {
    ax = pos === "W" ? x0 : x0 + Math.min(34, zw * 0.25);
    if (pos === "W") nx = -1;
  } else {
    ax = pos === "E" ? x0 + zw : x0 + zw - Math.min(34, zw * 0.25);
    if (pos === "E") nx = 1;
  }

  let ay: number;
  let ny = 0;
  if (pos === "E" || pos === "W") {
    ay = y0 + 0.5 * zh;
  } else if (pos.includes("N")) {
    ay = y0;
    ny = -1;
  } else {
    ay = y0 + zh;
    ny = 1;
  }
  return { ax, ay, nx, ny };
}

export function computeZoneLabelGhosts(zl: ZoneLayout, textScale = 1.0): ZoneLabelGhost[] {
  const zStyle = String(zl.spec.label_style ?? (zl.spec.label_badge ? "split_pill" : "text"));
  const ghosts: ZoneLabelGhost[] = [];

  if (zl.shape === "poly" && zl.edgeMap) {
    const keys = [
      ...EDGE_ORDER.filter((k) => k in zl.edgeMap!),
      ...Object.keys(zl.edgeMap).filter((k) => !(EDGE_ORDER as readonly string[]).includes(k)),
    ];
    for (const edge of keys) {
      const pair = zl.edgeMap[edge];
      const norm = HEX_NORMALS[edge];
      if (!pair || !norm) continue;
      const [ea, eb] = canonicalEdgeSpan(pair[0], pair[1]);
      const elen = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]) || 1.0;
      const tx = (eb[0] - ea[0]) / elen;
      const ty = (eb[1] - ea[1]) / elen;
      const mx = 0.5 * (ea[0] + eb[0]);
      const my = 0.5 * (ea[1] + eb[1]);
      const [nx, ny] = norm;
      const zRot = zl.spec.label_rotate !== undefined ? Boolean(zl.spec.label_rotate) : true;
      const angleDeg = zRot ? foldEdgeAngle(tx, ty) : 0;

      for (const side of ["outside", "inside"] as const) {
        const sign = side === "outside" ? 1 : -1;
        const defaultOffset = defaultZoneLabelOffsetPx(zStyle, side, textScale, "poly");
        ghosts.push({
          key: `${edge}:${side}`,
          shape: "poly",
          edge,
          side,
          cx: mx + sign * nx * defaultOffset,
          cy: my + sign * ny * defaultOffset,
          anchorX: mx,
          anchorY: my,
          nx,
          ny,
          defaultOffset,
          angleDeg,
          label: `${edge} ${side === "outside" ? "out" : "in"}`,
        });
      }
    }
    return ghosts;
  }

  if (zl.shape === "rect" && zl.bounds) {
    const [x0, y0, zw, zh] = zl.bounds;
    const defaultOffset = defaultZoneLabelOffsetPx(zStyle, "inside", textScale, "rect");
    for (const pos of RECT_POSITIONS) {
      const { ax, ay, nx, ny } = rectAnchorForPos(x0, y0, zw, zh, pos);
      for (const side of ["outside", "inside"] as const) {
        const sign = side === "outside" ? 1 : -1;
        ghosts.push({
          key: `${pos}:${side}`,
          shape: "rect",
          pos,
          side,
          cx: ax + sign * nx * defaultOffset,
          cy: ay + sign * ny * defaultOffset,
          anchorX: ax,
          anchorY: ay,
          nx,
          ny,
          defaultOffset,
          angleDeg: 0,
          label: `${pos} ${side === "outside" ? "out" : "in"}`,
        });
      }
    }
  }

  return ghosts;
}

export function resolveZoneLabelDrag(
  cursor: Point,
  zl: ZoneLayout,
  textScale = 1.0,
): ZoneLabelDragResult | null {
  const zStyle = String(zl.spec.label_style ?? (zl.spec.label_badge ? "split_pill" : "text"));

  if (zl.shape === "poly" && zl.edgeMap) {
    let bestEdge: string | null = null;
    let bestEa: Point = [0, 0];
    let bestEb: Point = [0, 0];
    let bestT = 0.5;
    let bestDist2 = Infinity;

    for (const [edge, [p0, p1]] of Object.entries(zl.edgeMap)) {
      const [ea, eb] = canonicalEdgeSpan(p0, p1);
      const dx = eb[0] - ea[0];
      const dy = eb[1] - ea[1];
      const len2 = dx * dx + dy * dy || 1.0;
      const tRaw = ((cursor[0] - ea[0]) * dx + (cursor[1] - ea[1]) * dy) / len2;
      const t = Math.max(0.0, Math.min(1.0, tRaw));
      const px = ea[0] + dx * t;
      const py = ea[1] + dy * t;
      const d2 = (cursor[0] - px) * (cursor[0] - px) + (cursor[1] - py) * (cursor[1] - py);
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestEdge = edge;
        bestEa = ea;
        bestEb = eb;
        bestT = tRaw;
      }
    }

    if (!bestEdge || !(bestEdge in HEX_NORMALS)) return null;
    const [nx, ny] = HEX_NORMALS[bestEdge]!;
    const tClamped = Math.max(0.08, Math.min(0.92, bestT));
    const snappedCenter = Math.abs(tClamped - 0.5) < 0.06;
    const tVal = snappedCenter ? 0.5 : Number(tClamped.toFixed(2));

    const anchorX = bestEa[0] + (bestEb[0] - bestEa[0]) * tVal;
    const anchorY = bestEa[1] + (bestEb[1] - bestEa[1]) * tVal;
    const signedDist = (cursor[0] - anchorX) * nx + (cursor[1] - anchorY) * ny;
    const side: "inside" | "outside" = signedDist >= 0 ? "outside" : "inside";
    const sign = side === "outside" ? 1 : -1;

    const rawOff = Math.abs(signedDist);
    const defaultOff = defaultZoneLabelOffsetPx(zStyle, side, textScale, "poly");
    const snappedOff = Math.abs(rawOff - defaultOff) < 5.0;
    const offPx = snappedOff ? Math.round(defaultOff) : Math.max(0, Math.min(120, Math.round(rawOff)));

    const patch: Record<string, unknown> = {
      label_edge: bestEdge,
      label_side: side,
      label_t: snappedCenter ? undefined : tVal,
      label_offset: snappedOff ? undefined : `${offPx}px`,
    };

    return {
      patch,
      activeGhostKey: `${bestEdge}:${side}`,
      anchorPt: [anchorX, anchorY],
      labelPt: [anchorX + sign * nx * offPx, anchorY + sign * ny * offPx],
      readoutText: `${bestEdge} · ${side} · ${offPx}px · at ${tVal.toFixed(2)}`,
      edge: bestEdge,
      side,
      offsetPx: offPx,
      at: tVal,
    };
  }

  if (zl.shape === "rect" && zl.bounds) {
    const [x0, y0, zw, zh] = zl.bounds;
    const relX = (cursor[0] - x0) / (zw || 1);
    const posX = relX < 0.35 ? "W" : relX > 0.65 ? "E" : "";
    const posY = cursor[1] < y0 + zh * 0.5 ? "N" : "S";
    const pos = `${posY}${posX}` as RectCompassPos;
    const { ax, ay, nx, ny } = rectAnchorForPos(x0, y0, zw, zh, pos);
    const signedDist = (cursor[0] - ax) * nx + (cursor[1] - ay) * ny;
    const side: "inside" | "outside" = signedDist >= 0 ? "outside" : "inside";
    const sign = side === "outside" ? 1 : -1;

    const rawOff = Math.abs(signedDist);
    const defaultOff = defaultZoneLabelOffsetPx(zStyle, side, textScale, "rect");
    const snappedOff = Math.abs(rawOff - defaultOff) < 5.0;
    const offPx = snappedOff ? Math.round(defaultOff) : Math.max(4, Math.min(90, Math.round(rawOff)));

    return {
      patch: {
        label_pos: pos,
        label_side: side,
        label_offset: snappedOff && side === "inside" ? undefined : `${offPx}px`,
      },
      activeGhostKey: `${pos}:${side}`,
      anchorPt: [ax, ay],
      labelPt: [ax + sign * nx * offPx, ay + sign * ny * offPx],
      readoutText: `${pos} · ${side} · ${offPx}px`,
      pos,
      side,
      offsetPx: offPx,
    };
  }

  return null;
}
