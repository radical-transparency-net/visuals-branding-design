import {
  hexToPx,
  isLatticeAngle,
  stepCompass,
} from "@radical-transparency/rt-plot";

const RAYS = ["E", "W", "NE", "SE", "NW", "SW", "N", "S"] as const;

/**
 * Snap grid-space pixel coordinates `(gx, gy)` to the nearest integer odd-r hex cell `[col, row]`.
 */
export function pxToNearestHex(gx: number, gy: number, gridR: number): [number, number] {
  const dx = Math.sqrt(3) * gridR;
  const dy = 1.5 * gridR;
  const approxRow = Math.round(gy / dy);

  let bestCol = 0;
  let bestRow = approxRow;
  let bestDist2 = Infinity;

  for (let r = approxRow - 1; r <= approxRow + 1; r++) {
    const rowShift = Math.abs(r) % 2 !== 0 ? 0.5 : 0.0;
    const approxCol = Math.round(gx / dx - rowShift);
    for (let c = approxCol - 1; c <= approxCol + 1; c++) {
      const [px, py] = hexToPx(c, r, gridR);
      const d2 = (px - gx) * (px - gx) + (py - gy) * (py - gy);
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestCol = c;
        bestRow = r;
      }
    }
  }
  return [bestCol, bestRow];
}

/**
 * Format a transition from `[c1, r1]` to `[c2, r2]` as a compact compass step string if it aligns
 * cleanly with one of the 8 integer lattice rays, otherwise fallback to `[c2, r2]`.
 */
export function formatCompactStep(
  from: [number, number],
  to: [number, number],
  gridR: number,
): string | [number, number] {
  const [c1, r1] = from;
  const [c2, r2] = to;
  if (Math.abs(c1 - c2) < 1e-6 && Math.abs(r1 - r2) < 1e-6) {
    return [c2, r2];
  }

  const [x1, y1] = hexToPx(c1, r1, gridR);
  const [x2, y2] = hexToPx(c2, r2, gridR);
  if (!isLatticeAngle(x2 - x1, y2 - y1, 1.5)) {
    return [c2, r2];
  }

  const maxSteps = Math.max(Math.abs(c2 - c1) + Math.abs(r2 - r1) + 4, 8);
  for (const dir of RAYS) {
    for (let k = 1; k <= maxSteps; k++) {
      const [nc, nr] = stepCompass(c1, r1, dir, k);
      if (Math.abs(nc - c2) < 1e-6 && Math.abs(nr - r2) < 1e-6) {
        return k === 1 ? `1${dir}` : `${k}${dir}`;
      }
    }
  }
  return [c2, r2];
}

/**
 * Compute an automatic on-lattice 1-bend (or 2-bend parity fallback) route between two station cells.
 * Returns `[]` if `src -> tgt` is already a valid 60°/90° lattice angle.
 */
export function computeAutoLatticeRoute(
  src: [number, number],
  tgt: [number, number],
  gridR: number,
  occupied?: Set<string>,
): Array<string | [number, number]> {
  const [p1x, p1y] = hexToPx(src[0], src[1], gridR);
  const [p2x, p2y] = hexToPx(tgt[0], tgt[1], gridR);
  if (isLatticeAngle(p2x - p1x, p2y - p1y, 1.5)) {
    return [];
  }

  const maxK = Math.max(Math.abs(tgt[0] - src[0]) + Math.abs(tgt[1] - src[1]) + 6, 16);
  let bestRoute: Array<string | [number, number]> | null = null;
  let bestScore = Infinity;

  // Search 1-bend routes along any of the 8 lattice rays
  for (const dir of RAYS) {
    for (let k = 1; k <= maxK; k++) {
      const [mc, mr] = stepCompass(src[0], src[1], dir, k);
      if (mc === tgt[0] && mr === tgt[1]) continue;
      const [mx, my] = hexToPx(mc, mr, gridR);
      if (!isLatticeAngle(p2x - mx, p2y - my, 1.5)) continue;

      const totalLen = Math.hypot(mx - p1x, my - p1y) + Math.hypot(p2x - mx, p2y - my);
      const occPenalty = occupied?.has(`${mc},${mr}`) ? 500 : 0;
      const vertPenalty = dir === "N" || dir === "S" ? 5 : 0;
      const score = totalLen + occPenalty + vertPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestRoute = [`${k}${dir}`];
      }
    }
  }
  if (bestRoute) return bestRoute;

  // Parity fallback (e.g. odd/even vertical row alignment): 1 diagonal step + 1-bend
  for (const firstDir of ["NE", "SE", "NW", "SW"] as const) {
    const [c1, r1] = stepCompass(src[0], src[1], firstDir, 1);
    const [x1, y1] = hexToPx(c1, r1, gridR);
    for (const dir of RAYS) {
      for (let k = 1; k <= maxK; k++) {
        const [mc, mr] = stepCompass(c1, r1, dir, k);
        if (mc === tgt[0] && mr === tgt[1]) continue;
        const [mx, my] = hexToPx(mc, mr, gridR);
        if (!isLatticeAngle(p2x - mx, p2y - my, 1.5)) continue;
        const totalLen =
          Math.hypot(x1 - p1x, y1 - p1y) +
          Math.hypot(mx - x1, my - y1) +
          Math.hypot(p2x - mx, p2y - my);
        const occPenalty = (occupied?.has(`${c1},${r1}`) ? 500 : 0) + (occupied?.has(`${mc},${mr}`) ? 500 : 0);
        const score = totalLen + occPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestRoute = [`1${firstDir}`, `${k}${dir}`];
        }
      }
    }
  }

  return bestRoute ?? [];
}

/**
 * Convert odd-r pointy-top lattice `[col, row]` to axial `[q, r]`.
 */
export function oddRToAxial(col: number, row: number): [number, number] {
  const rInt = Math.round(row);
  const q = col - Math.floor(rInt / 2);
  return [q, row];
}

/**
 * Convert axial `[q, r]` back to odd-r pointy-top lattice `[col, row]`.
 */
export function axialToOddR(q: number, r: number): [number, number] {
  const rInt = Math.round(r);
  const col = q + Math.floor(rInt / 2);
  return [col, r];
}

/**
 * Rigidly translate an odd-r lattice `[col, row]` by the axial delta from `fromRef` to `toRef`,
 * preserving 60°/90° lattice angles across mixed even/odd row parity.
 */
export function shiftOddRCell(
  cell: [number, number],
  fromRef: [number, number],
  toRef: [number, number],
): [number, number] {
  const [fq, fr] = oddRToAxial(fromRef[0], fromRef[1]);
  const [tq, tr] = oddRToAxial(toRef[0], toRef[1]);
  const [cq, cr] = oddRToAxial(cell[0], cell[1]);
  return axialToOddR(cq + (tq - fq), cr + (tr - fr));
}
