import type { LengthValue, OrientedBoxData, Point } from "./types.js";

export const HEX_DIRS: Array<[string, Point]> = [
  ["E", [1.0, 0.0]],
  ["SE", [0.5, Math.sqrt(3) / 2.0]],
  ["SW", [-0.5, Math.sqrt(3) / 2.0]],
  ["W", [-1.0, 0.0]],
  ["NW", [-0.5, -Math.sqrt(3) / 2.0]],
  ["NE", [0.5, -Math.sqrt(3) / 2.0]],
];

export const HEX_NORMALS: Record<string, Point> = Object.fromEntries(HEX_DIRS);
export const ALLOWED_BEARINGS_DEG = [-180.0, -120.0, -90.0, -60.0, 0.0, 60.0, 90.0, 120.0, 180.0];

export function fmt(v: number): string {
  let s = v.toFixed(2);
  if (s.includes(".")) {
    s = s.replace(/0+$/, "").replace(/\.$/, "");
  }
  return s === "-0" ? "0" : s;
}

export function sdSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom > 0 ? Math.max(0.0, Math.min(1.0, (pax * bax + pay * bay) / denom)) : 0.0;
  return Math.hypot(pax - bax * h, pay - bay * h);
}

export function pointInPoly(x: number, y: number, poly: Point[]): boolean {
  let inside = false;
  const n = poly.length;
  let j = n - 1;
  for (let i = 0; i < n; i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}

export function sdPoly(x: number, y: number, poly: Point[]): number {
  const n = poly.length;
  let minD2 = Infinity;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = poly[i]!;
    const [bx, by] = poly[(i + 1) % n]!;
    const d = sdSegment(x, y, ax, ay, bx, by);
    if (d * d < minD2) {
      minD2 = d * d;
    }
  }
  const d = Math.sqrt(minD2);
  return pointInPoly(x, y, poly) ? -d : d;
}

export function bisectBoundary(
  pIn: Point,
  pOut: Point,
  fn: (x: number, y: number) => number,
  target = 0.0,
  iters = 16,
): Point {
  let [loX, loY] = pIn;
  let [hiX, hiY] = pOut;
  let vLo = fn(loX, loY) - target;
  for (let i = 0; i < iters; i++) {
    const mx = 0.5 * (loX + hiX);
    const my = 0.5 * (loY + hiY);
    const vM = fn(mx, my) - target;
    if ((vLo <= 0 && vM <= 0) || (vLo >= 0 && vM >= 0)) {
      loX = mx;
      loY = my;
      vLo = vM;
    } else {
      hiX = mx;
      hiY = my;
    }
  }
  return [0.5 * (loX + hiX), 0.5 * (loY + hiY)];
}

export function pointyHexVertices(cx: number, cy: number, r: number): Point[] {
  const verts: Point[] = [];
  for (let k = 0; k < 6; k++) {
    const rad = ((30 + 60 * k) * Math.PI) / 180;
    verts.push([cx + r * Math.cos(rad), cy + r * Math.sin(rad)]);
  }
  return verts;
}

export function hexToPx(col: number, row: number, gridR: number): Point {
  const dx = Math.sqrt(3) * gridR;
  const dy = 1.5 * gridR;
  const rInt = Math.round(row);
  let rowShift: number;
  if (Math.abs(row - rInt) < 1e-6) {
    rowShift = rInt % 2 !== 0 ? 0.5 : 0.0;
  } else {
    const r0 = Math.floor(row);
    const t = row - r0;
    const s0 = r0 % 2 !== 0 ? 0.5 : 0.0;
    const s1 = (r0 + 1) % 2 !== 0 ? 0.5 : 0.0;
    rowShift = s0 + t * (s1 - s0);
  }
  return [(col + rowShift) * dx, row * dy];
}

const COMPASS_STEP_RE = /^\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))?\s*(NE|SE|NW|SW|N|S|E|W)\s*$/i;
const LANE_FRAC_RE = /^\s*(\d+)\s*\/\s*(\d+)\s*$/;

export function parseLength(val: LengthValue, dx: number): number {
  if (typeof val === "number") {
    return val * dx;
  }
  const s = String(val).trim().toLowerCase();
  if (s.endsWith("px")) {
    const n = Number(s.slice(0, -2).trim());
    if (!Number.isFinite(n)) throw new Error(`Invalid length value ${JSON.stringify(val)}.`);
    return n;
  }
  if (s.endsWith("dx")) {
    const n = Number(s.slice(0, -2).trim());
    if (!Number.isFinite(n)) throw new Error(`Invalid length value ${JSON.stringify(val)}.`);
    return n * dx;
  }
  const n = Number(s);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid length value ${JSON.stringify(val)}; expected number, '<n>px', or '<n>dx'.`);
  }
  return n * dx;
}

export function slotOffsets(n: number): number[] {
  if (n <= 1) return [0.0];
  const step = n === 2 ? 1.8 : n === 3 ? 0.75 : 0.7;
  const mid = (n + 1) / 2.0;
  const out: number[] = [];
  for (let k = 1; k <= n; k++) {
    out.push(Number(((k - mid) * step).toFixed(4)));
  }
  return out;
}

export function parseLaneSpec(raw: LengthValue): number {
  if (typeof raw === "string") {
    const m = LANE_FRAC_RE.exec(raw);
    if (m) {
      const k = Number.parseInt(m[1]!, 10);
      const n = Number.parseInt(m[2]!, 10);
      if (n < 1 || k < 1 || k > n) {
        throw new Error(`Invalid lane slot ${JSON.stringify(raw)}; expected 1 <= k <= N.`);
      }
      return slotOffsets(n)[k - 1]!;
    }
  }
  return Number(raw);
}

export function parseLaneEndpoints(raw: unknown): [number, number] {
  if (raw == null) return [0.0, 0.0];
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    const unknown = Object.keys(rec).filter((k) => k !== "at-start" && k !== "at-end");
    if (unknown.length > 0) {
      throw new Error(`Unknown lane key(s) ${JSON.stringify(unknown.sort())}; expected 'at-start' and/or 'at-end'.`);
    }
    const start = rec["at-start"] == null ? 0.0 : parseLaneSpec(rec["at-start"] as LengthValue);
    const end = rec["at-end"] == null ? 0.0 : parseLaneSpec(rec["at-end"] as LengthValue);
    return [start, end];
  }
  const val = parseLaneSpec(raw as LengthValue);
  return [val, val];
}

function stepDiagOne(col: number, row: number, direction: string): [number, number] {
  const isOdd = Math.round(row) % 2 !== 0;
  if (direction === "NE") return [col + (isOdd ? 1.0 : 0.0), row - 1.0];
  if (direction === "SE") return [col + (isOdd ? 1.0 : 0.0), row + 1.0];
  if (direction === "NW") return [col + (isOdd ? 0.0 : -1.0), row - 1.0];
  if (direction === "SW") return [col + (isOdd ? 0.0 : -1.0), row + 1.0];
  throw new Error(`Unknown diagonal direction ${JSON.stringify(direction)}`);
}

const OPPOSITE_DIR: Record<string, string> = {
  N: "S",
  S: "N",
  E: "W",
  W: "E",
  NE: "SW",
  SW: "NE",
  NW: "SE",
  SE: "NW",
};

export function parseCompassStep(token: string): [string, number] | null {
  const m = COMPASS_STEP_RE.exec(token);
  if (!m) return null;
  const count = m[1] !== undefined ? Number(m[1]) : 1.0;
  return [m[2]!.toUpperCase(), count];
}

export function stepCompass(col: number, row: number, direction: string, steps: number): [number, number] {
  let d = direction.toUpperCase();
  let st = steps;
  if (st < 0) {
    d = OPPOSITE_DIR[d]!;
    st = -st;
  }
  if (d === "E") return [col + st, row];
  if (d === "W") return [col - st, row];
  if (d === "N") return [col, row - 2.0 * st];
  if (d === "S") return [col, row + 2.0 * st];

  const whole = Math.floor(st + 1e-9);
  const frac = Math.max(0.0, st - whole);
  let c = col;
  let r = row;
  for (let i = 0; i < whole; i++) {
    [c, r] = stepDiagOne(c, r, d);
  }
  if (frac > 1e-6) {
    const [nc, nr] = stepDiagOne(c, r, d);
    c = c + frac * (nc - c);
    r = r + frac * (nr - r);
  }
  return [c, r];
}

function lineIntersect(p1: Point, p2: Point, p3: Point, p4: Point): Point | null {
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const [x3, y3] = p3;
  const [x4, y4] = p4;
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 1e-6) return null;
  const px = ((x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4)) / den;
  const py = ((x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4)) / den;
  return [px, py];
}

export function offsetPolylineEndpoints(
  pts: Point[],
  offStart: number,
  offEnd: number,
): [Point[], number | null] {
  if (pts.length < 2 || (Math.abs(offStart) < 1e-6 && Math.abs(offEnd) < 1e-6)) {
    return [[...pts], null];
  }

  if (Math.abs(offStart - offEnd) < 1e-6) {
    const offset = offStart;
    const shiftedSegs: Array<[Point, Point]> = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]!;
      const [bx, by] = pts[i + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      const segLen = Math.hypot(dx, dy) || 1.0;
      const nx = -dy / segLen;
      const ny = dx / segLen;
      shiftedSegs.push([
        [ax + nx * offset, ay + ny * offset],
        [bx + nx * offset, by + ny * offset],
      ]);
    }
    const out: Point[] = [shiftedSegs[0]![0]];
    for (let i = 0; i < shiftedSegs.length - 1; i++) {
      const s1 = shiftedSegs[i]!;
      const s2 = shiftedSegs[i + 1]!;
      const inter = lineIntersect(s1[0], s1[1], s2[0], s2[1]);
      if (inter === null || Math.hypot(inter[0] - s1[1][0], inter[1] - s1[1][1]) > Math.abs(offset) * 3.0) {
        out.push([0.5 * (s1[1][0] + s2[0][0]), 0.5 * (s1[1][1] + s2[0][1])]);
      } else {
        out.push(inter);
      }
    }
    out.push(shiftedSegs[shiftedSegs.length - 1]![1]);
    return [out, null];
  }

  const units: Point[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1]![0] - pts[i]![0];
    const dy = pts[i + 1]![1] - pts[i]![1];
    const segLen = Math.hypot(dx, dy) || 1.0;
    units.push([dx / segLen, dy / segLen]);
  }

  const nonCollinear: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    if (Math.abs(units[i - 1]![0] * units[i]![1] - units[i - 1]![1] * units[i]![0]) > 1e-3) {
      nonCollinear.push(i);
    }
  }

  if (nonCollinear.length > 0) {
    const kCorner =
      Math.abs(offEnd) <= Math.abs(offStart) ? nonCollinear[nonCollinear.length - 1]! : nonCollinear[0]!;
    const maxAbs = Math.max(Math.abs(offStart), Math.abs(offEnd));
    const shiftedSegs: Array<[Point, Point]> = [];
    for (let j = 0; j < pts.length - 1; j++) {
      const [ax, ay] = pts[j]!;
      const [bx, by] = pts[j + 1]!;
      const [tx, ty] = units[j]!;
      const nx = -ty;
      const ny = tx;
      const off = j < kCorner ? offStart : offEnd;
      shiftedSegs.push([
        [ax + nx * off, ay + ny * off],
        [bx + nx * off, by + ny * off],
      ]);
    }
    const out: Point[] = [shiftedSegs[0]![0]];
    for (let i = 0; i < shiftedSegs.length - 1; i++) {
      const s1 = shiftedSegs[i]!;
      const s2 = shiftedSegs[i + 1]!;
      const inter = lineIntersect(s1[0], s1[1], s2[0], s2[1]);
      if (inter === null || Math.hypot(inter[0] - s1[1][0], inter[1] - s1[1][1]) > maxAbs * 4.0) {
        out.push([0.5 * (s1[1][0] + s2[0][0]), 0.5 * (s1[1][1] + s2[0][1])]);
      } else {
        out.push(inter);
      }
    }
    out.push(shiftedSegs[shiftedSegs.length - 1]![1]);
    return [out, null];
  }

  const dxAll = pts[pts.length - 1]![0] - pts[0]![0];
  const dyAll = pts[pts.length - 1]![1] - pts[0]![1];
  const allLen = Math.hypot(dxAll, dyAll) || 1.0;
  const tx = dxAll / allLen;
  const ty = dyAll / allLen;
  const nx = -ty;
  const ny = tx;

  const delta = offEnd - offStart;
  const angMod = Math.abs((Math.atan2(ty, tx) * 180) / Math.PI) % 180.0;
  const slopeFactor = Math.abs(angMod - 90.0) < 5.0 ? Math.sqrt(3.0) : 1.0 / Math.sqrt(3.0);
  const runForward = Math.abs(delta) * slopeFactor;

  let anchor: Point;
  let jogSegIdx: number;
  let minS: number;
  let maxS: number;
  let sStart: number;
  let sEnd: number;

  if (pts.length === 2) {
    anchor = [0.5 * (pts[0]![0] + pts[1]![0]), 0.5 * (pts[0]![1] + pts[1]![1])];
    jogSegIdx = 1;
    const halfLen = 0.5 * Math.hypot(pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1]);
    minS = -0.8 * halfLen;
    maxS = 0.8 * halfLen;
    sStart = -0.5 * runForward;
    sEnd = 0.5 * runForward;
  } else {
    const kIdx = Math.abs(offEnd) <= Math.abs(offStart) ? pts.length - 2 : 1;
    anchor = pts[kIdx]!;
    jogSegIdx = kIdx;
    const prevLen = Math.hypot(pts[kIdx]![0] - pts[kIdx - 1]![0], pts[kIdx]![1] - pts[kIdx - 1]![1]);
    const nextLen = Math.hypot(pts[kIdx + 1]![0] - pts[kIdx]![0], pts[kIdx + 1]![1] - pts[kIdx]![1]);
    minS = -0.8 * prevLen;
    maxS = 0.8 * nextLen;
    const sSign = delta > 0 ? 1.0 : -1.0;
    if (Math.abs(offEnd) <= Math.abs(offStart)) {
      sStart = -sSign * offStart * slopeFactor;
      sEnd = sStart + runForward;
    } else {
      sEnd = sSign * offEnd * slopeFactor;
      sStart = sEnd - runForward;
    }
  }

  const spanMax = maxS - minS;
  if (runForward > spanMax && spanMax > 1e-6) {
    const midS = 0.5 * (sStart + sEnd);
    sStart = midS - 0.5 * spanMax;
    sEnd = midS + 0.5 * spanMax;
  }
  if (sStart < minS) {
    const shift = minS - sStart;
    sStart += shift;
    sEnd = Math.min(maxS, sEnd + shift);
  } else if (sEnd > maxS) {
    const shift = sEnd - maxS;
    sEnd -= shift;
    sStart = Math.max(minS, sStart - shift);
  }

  const j1: Point = [anchor[0] + tx * sStart + nx * offStart, anchor[1] + ty * sStart + ny * offStart];
  const j2: Point = [anchor[0] + tx * sEnd + nx * offEnd, anchor[1] + ty * sEnd + ny * offEnd];

  if (pts.length === 2) {
    return [
      [
        [pts[0]![0] + nx * offStart, pts[0]![1] + ny * offStart],
        j1,
        j2,
        [pts[1]![0] + nx * offEnd, pts[1]![1] + ny * offEnd],
      ],
      jogSegIdx,
    ];
  }

  const out: Point[] = pts.slice(0, jogSegIdx).map((p) => [p[0] + nx * offStart, p[1] + ny * offStart]);
  out.push(j1, j2);
  for (const p of pts.slice(jogSegIdx + 1)) {
    out.push([p[0] + nx * offEnd, p[1] + ny * offEnd]);
  }
  return [out, jogSegIdx];
}

export function offsetPolyline(pts: Point[], offset: number): Point[] {
  return offsetPolylineEndpoints(pts, offset, offset)[0];
}

export function trimPolylineToHexes(
  pts: Point[],
  srcCenter: Point,
  srcR: number,
  tgtCenter: Point,
  tgtR: number,
): Point[] {
  if (pts.length < 2) return pts;
  let out = [...pts];

  const srcPoly = pointyHexVertices(srcCenter[0], srcCenter[1], srcR);
  if (sdPoly(out[0]![0], out[0]![1], srcPoly) < 0.0) {
    for (let idx = 0; idx < out.length - 1; idx++) {
      const a = out[idx]!;
      const b = out[idx + 1]!;
      if (sdPoly(b[0], b[1], srcPoly) >= 0.0) {
        const hit = bisectBoundary(a, b, (x, y) => sdPoly(x, y, srcPoly), 0.0, 16);
        out = [hit, ...out.slice(idx + 1)];
        break;
      }
    }
  }

  const tgtPoly = pointyHexVertices(tgtCenter[0], tgtCenter[1], tgtR);
  if (sdPoly(out[out.length - 1]![0], out[out.length - 1]![1], tgtPoly) < 0.0) {
    for (let idx = out.length - 1; idx > 0; idx--) {
      const bIn = out[idx]!;
      const aOut = out[idx - 1]!;
      if (sdPoly(aOut[0], aOut[1], tgtPoly) >= 0.0) {
        const hit = bisectBoundary(bIn, aOut, (x, y) => sdPoly(x, y, tgtPoly), 0.0, 16);
        out = [...out.slice(0, idx), hit];
        break;
      }
    }
  }

  const cleaned: Point[] = [out[0]!];
  for (const p of out.slice(1)) {
    const prev = cleaned[cleaned.length - 1]!;
    if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.8) {
      cleaned.push(p);
    }
  }
  return cleaned.length >= 2 ? cleaned : out;
}

export function buildFilletedPath(pts: Point[], filletR: number): [string, Array<[Point, Point]>] {
  if (pts.length < 2) return ["", []];
  if (pts.length === 2) {
    const d = `M ${fmt(pts[0]![0])} ${fmt(pts[0]![1])} L ${fmt(pts[1]![0])} ${fmt(pts[1]![1])}`;
    return [d, [[pts[0]!, pts[1]!]]];
  }

  const cmds: string[] = [`M ${fmt(pts[0]![0])} ${fmt(pts[0]![1])}`];
  const spans: Array<[Point, Point]> = [];
  let curStart = pts[0]!;

  for (let i = 1; i < pts.length - 1; i++) {
    const pPrev = pts[i - 1]!;
    const pCur = pts[i]!;
    const pNext = pts[i + 1]!;
    const vInX = pCur[0] - pPrev[0];
    const vInY = pCur[1] - pPrev[1];
    const vOutX = pNext[0] - pCur[0];
    const vOutY = pNext[1] - pCur[1];
    const lIn = Math.hypot(vInX, vInY);
    const lOut = Math.hypot(vOutX, vOutY);
    if (lIn < 1e-3 || lOut < 1e-3) continue;
    const uInX = vInX / lIn;
    const uInY = vInY / lIn;
    const uOutX = vOutX / lOut;
    const uOutY = vOutY / lOut;

    if (Math.abs(uInX * uOutY - uInY * uOutX) < 1e-3) continue;

    const cut = Math.min(filletR, 0.42 * lIn, 0.42 * lOut);
    const pEnter: Point = [pCur[0] - uInX * cut, pCur[1] - uInY * cut];
    const pExit: Point = [pCur[0] + uOutX * cut, pCur[1] + uOutY * cut];

    cmds.push(`L ${fmt(pEnter[0])} ${fmt(pEnter[1])}`);
    cmds.push(`Q ${fmt(pCur[0])} ${fmt(pCur[1])}, ${fmt(pExit[0])} ${fmt(pExit[1])}`);
    spans.push([curStart, pEnter]);
    curStart = pExit;
  }

  const lastPt = pts[pts.length - 1]!;
  cmds.push(`L ${fmt(lastPt[0])} ${fmt(lastPt[1])}`);
  spans.push([curStart, lastPt]);
  return [cmds.join(" "), spans];
}

export function clipHalfPlanes(
  planes: Array<[string, Point, number]>,
): [Point[], Record<string, [Point, Point]>] {
  const big = 1e5;
  let poly: Point[] = [
    [-big, -big],
    [big, -big],
    [big, big],
    [-big, big],
  ];

  for (const [, [nx, ny], d] of planes) {
    if (poly.length === 0) break;
    const out: Point[] = [];
    const nPts = poly.length;
    for (let i = 0; i < nPts; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % nPts]!;
      const da = nx * a[0] + ny * a[1] - d;
      const db = nx * b[0] + ny * b[1] - d;
      const aIn = da <= 1e-6;
      const bIn = db <= 1e-6;
      if (aIn && bIn) {
        out.push(b);
      } else if (aIn && !bIn) {
        const t = Math.abs(da - db) > 1e-9 ? da / (da - db) : 0.0;
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      } else if (!aIn && bIn) {
        const t = Math.abs(da - db) > 1e-9 ? da / (da - db) : 0.0;
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        out.push(b);
      }
    }
    poly = out;
  }

  const cleaned: Point[] = [];
  for (const p of poly) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-3) {
      cleaned.push(p);
    }
  }
  if (
    cleaned.length >= 2 &&
    Math.hypot(cleaned[0]![0] - cleaned[cleaned.length - 1]![0], cleaned[0]![1] - cleaned[cleaned.length - 1]![1]) <=
      1e-3
  ) {
    cleaned.pop();
  }

  const edgeMap: Record<string, [Point, Point]> = {};
  const m = cleaned.length;
  for (const [dname, [nx, ny], d] of planes) {
    for (let i = 0; i < m; i++) {
      const p0 = cleaned[i]!;
      const p1 = cleaned[(i + 1) % m]!;
      if (
        Math.abs(nx * p0[0] + ny * p0[1] - d) < 1e-2 &&
        Math.abs(nx * p1[0] + ny * p1[1] - d) < 1e-2 &&
        Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 1.0
      ) {
        edgeMap[dname] = [p0, p1];
        break;
      }
    }
  }
  return [cleaned, edgeMap];
}

export interface ComputedZoneGeom {
  shape: "poly" | "rect";
  points: Point[];
  edgeMap?: Record<string, [Point, Point]>;
  bounds?: [number, number, number, number];
  spec: Record<string, unknown>;
}

export function computeZoneGeometry(
  zn: Record<string, unknown>,
  nodePos: Record<string, Point>,
  gridR: number,
): ComputedZoneGeom {
  const dx = Math.sqrt(3) * gridR;
  const halfDx = 0.5 * dx;
  const shape = String(zn.shape ?? "rect");

  if (shape === "hex") {
    const [cCol, cRow] = zn.center as [number, number];
    const [cx, cy] = hexToPx(cCol, cRow, gridR);
    const radiusDx = parseLength((zn.radius as LengthValue | undefined) ?? 2.0, dx) / dx;
    const expand = (zn.expand as Record<string, LengthValue> | undefined) ?? {};
    const planes: Array<[string, Point, number]> = [];
    for (const [dname, [nx, ny]] of HEX_DIRS) {
      const expDx = parseLength(expand[dname] ?? 0.0, dx) / dx;
      const rawD = nx * cx + ny * cy + (radiusDx + expDx) * dx;
      const snappedD = Math.ceil((rawD - 1e-6) / halfDx) * halfDx;
      planes.push([dname, [nx, ny], snappedD]);
    }
    const [pts, edgeMap] = clipHalfPlanes(planes);
    return { shape: "poly", points: pts, edgeMap, spec: zn };
  }

  if (shape === "hex_hull") {
    const ptsIn: Point[] = [];
    for (const nid of (zn.nodes as string[] | undefined) ?? []) {
      const pt = nodePos[nid];
      if (pt) ptsIn.push(pt);
    }
    for (const cell of (zn.cells as Array<[number, number]> | undefined) ?? []) {
      ptsIn.push(hexToPx(cell[0], cell[1], gridR));
    }
    if (ptsIn.length === 0) {
      throw new Error(`hex_hull zone ${JSON.stringify(zn.id)} requires \`nodes\` or \`cells\``);
    }
    const padDx = parseLength((zn.pad as LengthValue | undefined) ?? 1.0, dx) / dx;
    const expand = (zn.expand as Record<string, LengthValue> | undefined) ?? {};
    const planes: Array<[string, Point, number]> = [];
    for (const [dname, [nx, ny]] of HEX_DIRS) {
      let base = -Infinity;
      for (const [px, py] of ptsIn) {
        const proj = nx * px + ny * py;
        if (proj > base) base = proj;
      }
      const expDx = parseLength(expand[dname] ?? 0.0, dx) / dx;
      const rawD = base + (padDx + expDx) * dx;
      const snappedD = Math.ceil((rawD - 1e-6) / halfDx) * halfDx;
      planes.push([dname, [nx, ny], snappedD]);
    }
    const [pts, edgeMap] = clipHalfPlanes(planes);
    return { shape: "poly", points: pts, edgeMap, spec: zn };
  }

  const [c0, r0, c1, r1] = zn.cells as [number, number, number, number];
  const p0 = hexToPx(c0, r0, gridR);
  const p1 = hexToPx(c1, r1, gridR);
  const x0 = Math.min(p0[0], p1[0]) - gridR * 1.15;
  const y0 = Math.min(p0[1], p1[1]) - gridR * 1.15;
  const x1 = Math.max(p0[0], p1[0]) + gridR * 1.15;
  const y1 = Math.max(p0[1], p1[1]) + gridR * 1.15;
  const pts: Point[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  return { shape: "rect", bounds: [x0, y0, x1 - x0, y1 - y0], points: pts, spec: zn };
}

export function obbCorners(box: OrientedBoxData): Point[] {
  const rad = (box.angleDeg * Math.PI) / 180;
  const ca = Math.cos(rad);
  const sa = Math.sin(rad);
  const out: Point[] = [];
  for (const [sx, sy] of [
    [-1.0, -1.0],
    [1.0, -1.0],
    [1.0, 1.0],
    [-1.0, 1.0],
  ] as const) {
    const lx = sx * box.halfW;
    const ly = sy * box.halfH;
    out.push([box.cx + lx * ca - ly * sa, box.cy + lx * sa + ly * ca]);
  }
  return out;
}

export function isLatticeAngle(dx: number, dy: number, tolDeg = 1.5): boolean {
  if (Math.hypot(dx, dy) < 1e-6) return true;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  let minDiff = Infinity;
  for (const target of ALLOWED_BEARINGS_DEG) {
    const diff = Math.abs(ang - target);
    if (diff < minDiff) minDiff = diff;
  }
  return minDiff <= tolDeg;
}

export function segmentsIntersect(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
  endpointMargin = 2.5,
): Point | null {
  const ax = a2[0] - a1[0];
  const ay = a2[1] - a1[1];
  const bx = b2[0] - b1[0];
  const by = b2[1] - b1[1];
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < 1e-4 || lb < 1e-4) return null;

  const denom = ax * by - ay * bx;
  const rx = b1[0] - a1[0];
  const ry = b1[1] - a1[1];

  if (Math.abs(denom) < 1e-5 * la * lb) {
    const ux = ax / la;
    const uy = ay / la;
    const perp = Math.abs(rx * uy - ry * ux);
    if (perp > 2.0) return null;
    const projB1 = rx * ux + ry * uy;
    const projB2 = (b2[0] - a1[0]) * ux + (b2[1] - a1[1]) * uy;
    const lo = Math.max(0.0, Math.min(projB1, projB2));
    const hi = Math.min(la, Math.max(projB1, projB2));
    if (hi - lo > endpointMargin) {
      const mid = 0.5 * (lo + hi);
      return [a1[0] + ux * mid, a1[1] + uy * mid];
    }
    return null;
  }

  const t = (rx * by - ry * bx) / denom;
  const u = (rx * ay - ry * ax) / denom;
  const mt = Math.min(0.45, endpointMargin / la);
  const mu = Math.min(0.45, endpointMargin / lb);
  if (t > mt && t < 1.0 - mt && u > mu && u < 1.0 - mu) {
    return [a1[0] + t * ax, a1[1] + t * ay];
  }
  return null;
}

function toObbLocal(pt: Point, box: OrientedBoxData): Point {
  const dx = pt[0] - box.cx;
  const dy = pt[1] - box.cy;
  const rad = (-box.angleDeg * Math.PI) / 180;
  const ca = Math.cos(rad);
  const sa = Math.sin(rad);
  return [dx * ca - dy * sa, dx * sa + dy * ca];
}

export function segmentIntersectsObb(a: Point, b: Point, box: OrientedBoxData, pad = 0.0): boolean {
  const p0 = toObbLocal(a, box);
  const p1 = toObbLocal(b, box);
  const hw = box.halfW + pad;
  const hh = box.halfH + pad;
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];

  let t0 = 0.0;
  let t1 = 1.0;
  const pairs: Array<[number, number]> = [
    [-dx, p0[0] + hw],
    [dx, hw - p0[0]],
    [-dy, p0[1] + hh],
    [dy, hh - p0[1]],
  ];
  for (const [p, q] of pairs) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0.0) return false;
    } else {
      const r = q / p;
      if (p < 0.0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

export function circleIntersectsObb(cx: number, cy: number, r: number, box: OrientedBoxData, pad = 0.0): boolean {
  const [lx, ly] = toObbLocal([cx, cy], box);
  const hw = box.halfW + pad;
  const hh = box.halfH + pad;
  const qx = Math.max(-hw, Math.min(hw, lx));
  const qy = Math.max(-hh, Math.min(hh, ly));
  return Math.hypot(lx - qx, ly - qy) <= r;
}

export function obbsIntersect(box1: OrientedBoxData, box2: OrientedBoxData, pad = 0.0): boolean {
  const c1 = obbCorners({ ...box1, halfW: box1.halfW + pad, halfH: box1.halfH + pad });
  const c2 = obbCorners({ ...box2, halfW: box2.halfW + pad, halfH: box2.halfH + pad });
  const axes: Point[] = [];
  for (const corners of [c1, c2]) {
    for (let i = 0; i < 2; i++) {
      const ex = corners[i + 1]![0] - corners[i]![0];
      const ey = corners[i + 1]![1] - corners[i]![1];
      const elen = Math.hypot(ex, ey) || 1.0;
      axes.push([ex / elen, ey / elen]);
    }
  }
  for (const [ax, ay] of axes) {
    const p1 = c1.map((pt) => pt[0] * ax + pt[1] * ay);
    const p2 = c2.map((pt) => pt[0] * ax + pt[1] * ay);
    if (Math.max(...p1) < Math.min(...p2) || Math.max(...p2) < Math.min(...p1)) {
      return false;
    }
  }
  return true;
}
