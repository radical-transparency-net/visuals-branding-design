import { DEFAULT_ICONS } from "./icons.js";
import {
  circleIntersectsObb,
  isLatticeAngle,
  obbsIntersect,
  segmentIntersectsObb,
  segmentsIntersect,
} from "./lattice.js";
import { COMPASS_VECS, computeLayout } from "./layout.js";
import { effectiveTokens } from "./model.js";
import { DEFAULT_TOKENS } from "./tokens.js";
import type { LabelLayout, MapSpec, Tokens, ValidationIssue, ValidationReport } from "./types.js";

export const VALID_NODE_STYLES = new Set(["normal", "hub", "deprecated", "missing"]);
export const VALID_STATES = new Set(["normal", "dimmed", "highlighted"]);
export const VALID_COMPASS_POS = new Set(["N", "NE", "E", "SE", "S", "SW", "W", "NW"]);
export const VALID_BADGE_POS = VALID_COMPASS_POS;
export const VALID_LABEL_STYLES = new Set(["normal", "pill"]);
export const VALID_INDICATOR_TONES = new Set(["muted", "ink", "ok", "warn", "danger"]);

export function validateMap(
  spec: MapSpec,
  tokens: Tokens = DEFAULT_TOKENS,
  icons: Record<string, string> = DEFAULT_ICONS,
): ValidationReport {
  const effTokens = effectiveTokens(spec, tokens);
  const issues: ValidationIssue[] = [];

  if (!VALID_LABEL_STYLES.has(spec.layout.labelStyle)) {
    issues.push({
      severity: "error",
      code: "semantic",
      message: `Layout has invalid label_style ${JSON.stringify(spec.layout.labelStyle)}.`,
    });
  }

  for (const [nid, st] of Object.entries(spec.stations)) {
    if (!(st.nodeType in icons) || !(st.nodeType in effTokens.nodeTypes)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Station ${JSON.stringify(nid)} has unknown type ${JSON.stringify(st.nodeType)}.`,
      });
    }
    if (!VALID_NODE_STYLES.has(st.style)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Station ${JSON.stringify(nid)} has invalid style ${JSON.stringify(st.style)}.`,
      });
    }
    if (!VALID_STATES.has(st.state)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Station ${JSON.stringify(nid)} has invalid state ${JSON.stringify(st.state)}.`,
      });
    }
    if (!VALID_BADGE_POS.has(st.badgePos)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Station ${JSON.stringify(nid)} has invalid badge.pos ${JSON.stringify(st.badgePos)}.`,
      });
    }
    if (!VALID_LABEL_STYLES.has(st.labelStyle)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Station ${JSON.stringify(nid)} has invalid label.style ${JSON.stringify(st.labelStyle)}.`,
      });
    }
    if (st.labelPos !== null && !(st.labelPos in COMPASS_VECS)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Station ${JSON.stringify(nid)} has invalid label.pos ${JSON.stringify(st.labelPos)}.`,
      });
    }
    if (st.indicator !== null && st.indicator !== false) {
      if (!st.indicator.icon) {
        issues.push({
          severity: "error",
          code: "semantic",
          message: `Station ${JSON.stringify(nid)} indicator requires a non-empty icon.`,
        });
      }
      if (!VALID_COMPASS_POS.has(st.indicator.pos)) {
        issues.push({
          severity: "error",
          code: "semantic",
          message: `Station ${JSON.stringify(nid)} has invalid indicator.pos ${JSON.stringify(st.indicator.pos)}.`,
        });
      }
      if (
        st.indicator.tone !== null &&
        !VALID_INDICATOR_TONES.has(st.indicator.tone) &&
        !(st.indicator.tone in effTokens.families)
      ) {
        issues.push({
          severity: "error",
          code: "semantic",
          message: `Station ${JSON.stringify(nid)} has invalid indicator.tone ${JSON.stringify(st.indicator.tone)}.`,
        });
      }
    }
  }

  for (const th of spec.threads) {
    if (!(th.src in spec.stations)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Edge #${th.index} references unknown source ${JSON.stringify(th.src)}.`,
      });
    }
    if (!(th.tgt in spec.stations)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Edge #${th.index} references unknown target ${JSON.stringify(th.tgt)}.`,
      });
    }
    if (!(th.family in effTokens.families)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Edge #${th.index} has unknown family ${JSON.stringify(th.family)}.`,
      });
    }
    if (!(th.style in effTokens.styles)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Edge #${th.index} has unknown style ${JSON.stringify(th.style)}.`,
      });
    }
    if (!VALID_STATES.has(th.state)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Edge #${th.index} has invalid state ${JSON.stringify(th.state)}.`,
      });
    }
    if (!VALID_LABEL_STYLES.has(th.labelStyle)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Edge #${th.index} has invalid label.style ${JSON.stringify(th.labelStyle)}.`,
      });
    }
  }

  const maxShade = effTokens.surfaces.light!.zoneOpacities.length - 1;
  for (const zn of spec.zones) {
    const zLstyle = String(zn.raw.label_style ?? "normal").trim().toLowerCase();
    if (!VALID_LABEL_STYLES.has(zLstyle)) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Zone ${JSON.stringify(zn.id)} has invalid label.style ${JSON.stringify(zLstyle)}.`,
      });
    }
    const zLpos = zn.raw.label_pos;
    if (zLpos != null && !VALID_COMPASS_POS.has(String(zLpos).toUpperCase())) {
      issues.push({
        severity: "error",
        code: "semantic",
        message: `Zone ${JSON.stringify(zn.id)} has invalid label.pos ${JSON.stringify(zLpos)}.`,
      });
    }
    if ("shade" in zn.raw && zn.raw.shade !== undefined) {
      const rawShade = zn.raw.shade;
      if (typeof rawShade !== "number" || !Number.isInteger(rawShade) || rawShade < 0 || rawShade > maxShade) {
        issues.push({
          severity: "error",
          code: "semantic",
          message: `Zone ${JSON.stringify(zn.id)} has invalid shade ${JSON.stringify(rawShade)}; expected integer tier 0..${maxShade}.`,
        });
      }
    }
    if ("family" in zn.raw && zn.raw.family != null) {
      const zfam = String(zn.raw.family);
      if (!(zfam in effTokens.families)) {
        issues.push({
          severity: "error",
          code: "semantic",
          message: `Zone ${JSON.stringify(zn.id)} references unknown family ${JSON.stringify(zfam)}.`,
        });
      }
    }
    if ("state" in zn.raw && zn.raw.state != null) {
      const zstate = String(zn.raw.state);
      if (!VALID_STATES.has(zstate)) {
        issues.push({
          severity: "error",
          code: "semantic",
          message: `Zone ${JSON.stringify(zn.id)} has invalid state ${JSON.stringify(zstate)}.`,
        });
      }
    }
    for (const nid of (zn.raw.nodes as string[] | undefined) ?? []) {
      if (!(nid in spec.stations)) {
        issues.push({
          severity: "error",
          code: "semantic",
          message: `Zone ${JSON.stringify(zn.id)} references unknown station ${JSON.stringify(nid)}.`,
        });
      }
    }
  }

  if (issues.some((i) => i.severity === "error" && i.code === "semantic")) {
    const errors = issues.filter((i) => i.severity === "error");
    const warnings = issues.filter((i) => i.severity === "warning");
    return {
      mapId: spec.id,
      issues,
      layout: null,
      errors,
      warnings,
      ok: errors.length === 0,
      strictOk: issues.length === 0,
    };
  }

  const layout = computeLayout(spec, effTokens);

  for (const tl of layout.threads) {
    const pts = tl.rawGridPts;
    for (let segIdx = 0; segIdx < pts.length - 1; segIdx++) {
      const dx = pts[segIdx + 1]![0] - pts[segIdx]![0];
      const dy = pts[segIdx + 1]![1] - pts[segIdx]![1];
      if (!isLatticeAngle(dx, dy, 1.5)) {
        const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
        issues.push({
          severity: "warning",
          code: "off_lattice",
          message: `Edge ${tl.thread.src}->${tl.thread.tgt} (${tl.thread.rawType}) segment ${segIdx} has off-lattice bearing ${ang.toFixed(1)}°.`,
        });
      }
    }
  }

  const threads = layout.threads;
  for (let i = 0; i < threads.length; i++) {
    for (let j = i + 1; j < threads.length; j++) {
      const ti = threads[i]!;
      const tj = threads[j]!;
      let crossed = false;
      for (const [sa, sb] of ti.spans) {
        for (const [ta, tb] of tj.spans) {
          const hit = segmentsIntersect(sa, sb, ta, tb, 2.5);
          if (hit !== null) {
            issues.push({
              severity: "warning",
              code: "crossing",
              message: `Edges ${ti.thread.src}->${ti.thread.tgt} (${ti.thread.rawType}) and ${tj.thread.src}->${tj.thread.tgt} (${tj.thread.rawType}) cross near (${hit[0].toFixed(1)}, ${hit[1].toFixed(1)}).`,
            });
            crossed = true;
            break;
          }
        }
        if (crossed) break;
      }
    }
  }

  const labelEntries: Array<[string, string, LabelLayout, Set<number>]> = [];
  for (const [nid, sl] of Object.entries(layout.stations)) {
    if (sl.label !== null) labelEntries.push(["station", nid, sl.label, new Set()]);
  }
  for (const tl of threads) {
    if (tl.label !== null) {
      const owned = tl.label.style === "pill" ? new Set([tl.thread.index]) : new Set<number>();
      labelEntries.push(["thread", `${tl.thread.src}->${tl.thread.tgt}(${tl.thread.rawType})`, tl.label, owned]);
    }
  }
  for (const bl of layout.bundleLabels) {
    const owned = bl.label.style === "pill" ? new Set(bl.threadIndices) : new Set<number>();
    labelEntries.push(["bundle", bl.id, bl.label, owned]);
  }
  for (const zl of layout.zones) {
    if (zl.label !== null && zl.label.style === "pill") {
      labelEntries.push(["zone", String(zl.spec.id ?? ""), zl.label, new Set<number>()]);
    }
  }

  for (const [kind, ownerId, lbl] of labelEntries) {
    const capKind = kind.charAt(0).toUpperCase() + kind.slice(1);
    for (const [nid, sl] of Object.entries(layout.stations)) {
      if (circleIntersectsObb(sl.cx, sl.cy, sl.outerR + 1.0, lbl.obb, 0.0)) {
        issues.push({
          severity: "warning",
          code: "label_overlap",
          message: `${capKind} label ${JSON.stringify(ownerId)} (${JSON.stringify(lbl.text)}) overlaps station hex ${JSON.stringify(nid)}.`,
        });
      }
    }
  }

  for (const [kind, ownerId, lbl, owned] of labelEntries) {
    const capKind = kind.charAt(0).toUpperCase() + kind.slice(1);
    for (const tl of threads) {
      if (owned.has(tl.thread.index)) continue;
      for (const [sa, sb] of tl.spans) {
        if (segmentIntersectsObb(sa, sb, lbl.obb, 1.0)) {
          issues.push({
            severity: "warning",
            code: "label_overlap",
            message: `${capKind} label ${JSON.stringify(ownerId)} (${JSON.stringify(lbl.text)}) overlaps thread ${tl.thread.src}->${tl.thread.tgt} (${tl.thread.rawType}).`,
          });
          break;
        }
      }
    }
  }

  for (let i = 0; i < labelEntries.length; i++) {
    for (let j = i + 1; j < labelEntries.length; j++) {
      const [k1, id1, l1] = labelEntries[i]!;
      const [k2, id2, l2] = labelEntries[j]!;
      if (obbsIntersect(l1.obb, l2.obb, 0.5)) {
        issues.push({
          severity: "warning",
          code: "label_overlap",
          message: `Labels ${k1}:${id1} (${JSON.stringify(l1.text)}) and ${k2}:${id2} (${JSON.stringify(l2.text)}) overlap.`,
        });
      }
    }
  }

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return {
    mapId: spec.id,
    issues,
    layout,
    errors,
    warnings,
    ok: errors.length === 0,
    strictOk: issues.length === 0,
  };
}
