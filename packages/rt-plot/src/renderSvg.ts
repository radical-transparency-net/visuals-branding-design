import { DEFAULT_ICONS } from "./icons.js";
import { fmt, hexToPx, pointyHexVertices } from "./lattice.js";
import { computeLayout } from "./layout.js";
import { effectiveTokens } from "./model.js";
import { DEFAULT_TOKENS, familyColor } from "./tokens.js";
import type {
  ComputedLayout,
  FocusFilter,
  LabelLayout,
  MapSpec,
  RenderOptions,
  ThemeMode,
  Tokens,
} from "./types.js";

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

export function sanitizeSvgId(raw: string): string {
  let cleaned = raw.trim().replace(/[^A-Za-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!cleaned) return "rt-plot-map";
  if (!/^[A-Za-z_]/.test(cleaned)) cleaned = `rt-${cleaned}`;
  return cleaned;
}

function scopeSelectorList(selText: string, prefix: string): string {
  const parts: string[] = [];
  for (const rawSel of selText.split(",")) {
    const sel = rawSel.trim();
    if (!sel) continue;
    if (sel.startsWith(prefix)) {
      parts.push(sel);
    } else if (sel === "svg" || sel.startsWith("svg.") || sel.startsWith("svg#") || sel.startsWith("svg[") || sel.startsWith("svg:")) {
      parts.push(prefix + sel.slice(3));
    } else if (sel.startsWith(":root")) {
      parts.push(prefix + sel.slice(5));
    } else {
      parts.push(`${prefix} ${sel}`);
    }
  }
  return parts.join(", ");
}

export function scopeCss(cssText: string, scopeId: string): string {
  const prefix = `#${scopeId}`;
  const cleaned = cssText.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: string[] = [];
  let i = 0;
  const n = cleaned.length;
  while (i < n) {
    while (i < n && /\s/.test(cleaned[i]!)) i++;
    if (i >= n) break;
    const braceIdx = cleaned.indexOf("{", i);
    if (braceIdx < 0) break;
    const header = cleaned.slice(i, braceIdx).trim();
    let depth = 1;
    let j = braceIdx + 1;
    while (j < n && depth > 0) {
      if (cleaned[j] === "{") depth++;
      else if (cleaned[j] === "}") depth--;
      j++;
    }
    const body = cleaned.slice(braceIdx + 1, j - 1);
    if (header.startsWith("@")) {
      const low = header.toLowerCase();
      if (low.startsWith("@keyframes") || low.startsWith("@font-face") || low.startsWith("@property")) {
        out.push(`${header} {${body}}`);
      } else {
        out.push(`${header} {\n  ${scopeCss(body, scopeId)}\n}`);
      }
    } else {
      const scopedHdr = scopeSelectorList(header, prefix);
      if (scopedHdr) out.push(`${scopedHdr} {${body}}`);
    }
    i = j;
  }
  return out.join("\n  ");
}

export function renderThemeCss(
  tokens: Tokens,
  theme: ThemeMode,
  textScale = 1.0,
  scopeId?: string | null,
  themeCss?: string | null,
): string {
  const surf = tokens.surfaces[theme]!;
  const deprecatedCol = familyColor(tokens.families.deprecated!, theme);
  const monoFont = "'JetBrains Mono', 'Liberation Mono', ui-monospace, monospace";
  const sansFont = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif";

  const uriFs = fmt(11.5 * textScale);
  const uriHalo = fmt(5.0 * textScale);
  const relFs = fmt(10.5 * textScale);
  const relHalo = fmt(4.5 * textScale);
  const zoneFs = fmt(10.5 * textScale);
  const zoneHalo = fmt(3.5 * textScale);
  const pillFs = fmt(10.0 * textScale);
  const splitFs = fmt(9.5 * textScale);

  const p = scopeId ? `#${scopeId} ` : "";

  const lines = [
    `${p}.canvas-bg { fill: ${surf.bg}; }`,
    `${p}.mesh-line { fill: none; stroke: ${surf.meshStroke}; stroke-opacity: ${surf.meshOpacity}; stroke-linecap: round; stroke-linejoin: round; }`,
    `${p}.mesh-pin { fill: ${surf.meshStroke}; fill-opacity: ${surf.meshPinOpacity}; }`,
    `${p}.zone-box { fill: ${surf.zoneFill}; stroke: ${surf.zoneFill}; stroke-opacity: ${surf.zoneBorderOpacity}; stroke-dasharray: 5 4; stroke-width: 1.15; stroke-linejoin: round; }`,
    `${p}.zone-box-tinted { stroke-opacity: 0.72; stroke-width: 1.35; stroke-linejoin: round; }`,
  ];
  surf.zoneOpacities.forEach((op, sIdx) => {
    lines.push(`${p}.zone-box.zone-shade-${sIdx} { fill-opacity: ${fmt(op)}; }`);
  });
  surf.zoneTintOpacities.forEach((op, sIdx) => {
    lines.push(`${p}.zone-box-tinted.zone-shade-${sIdx} { fill-opacity: ${fmt(op)}; }`);
  });

  lines.push(
    `${p}.zone-tag-halo { font-family: ${sansFont}; font-size: ${zoneFs}px; font-weight: 700; letter-spacing: 0.08em; fill: none; stroke: ${surf.halo}; stroke-width: ${zoneHalo}px; stroke-opacity: 0.72; stroke-linejoin: round; stroke-linecap: round; }`,
    `${p}.zone-tag { font-family: ${sansFont}; font-size: ${zoneFs}px; font-weight: 700; letter-spacing: 0.08em; fill: ${surf.muted}; }`,
    `${p}.thread-path { fill: none; stroke-linecap: round; stroke-linejoin: round; }`,
    `${p}.thread-chevron-halo { fill: ${surf.halo}; stroke: ${surf.halo}; stroke-width: 2.2; stroke-linejoin: round; }`,
    `${p}.thread-dock { stroke: ${surf.halo}; stroke-width: 1.0; }`,
    `${p}.node-hex { fill: ${surf.nodeFill}; stroke: ${surf.nodeRim}; stroke-width: 2.1; stroke-linejoin: round; }`,
    `${p}.node-hex-deprecated { fill: ${surf.nodeFill}; stroke: ${deprecatedCol}; stroke-width: 2.1; stroke-dasharray: 4 3; stroke-linejoin: round; }`,
    `${p}.node-hex-missing { fill: ${surf.nodeFill}; stroke: ${surf.missingRim}; stroke-width: 1.85; stroke-dasharray: 4 3; stroke-linejoin: round; }`,
    `${p}.missing-q-bg { fill: ${surf.missingRim}; }`,
    `${p}.missing-q-text { font-family: ${sansFont}; font-size: 8.5px; font-weight: 700; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `${p}.indicator-text { font-family: ${sansFont}; font-size: 8.5px; font-weight: 700; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `${p}.hub-ring { fill: none; stroke: ${surf.nodeRim}; stroke-width: 1.1; stroke-opacity: 0.65; stroke-linejoin: round; }`,
    `${p}.hub-pin { fill: ${surf.nodeRim}; fill-opacity: 0.75; }`,
    `${p}.icon-stroke { fill: none; stroke: ${surf.nodeRim}; stroke-linecap: round; stroke-linejoin: round; }`,
    `${p}.icon-fill { fill: ${surf.nodeRim}; }`,
    `${p}.uri-label-halo { font-family: ${monoFont}; font-size: ${uriFs}px; font-weight: 600; fill: none; stroke: ${surf.halo}; stroke-width: ${uriHalo}px; stroke-linejoin: round; stroke-linecap: round; }`,
    `${p}.uri-label { font-family: ${monoFont}; font-size: ${uriFs}px; font-weight: 600; fill: ${surf.ink}; }`,
    `${p}.rel-label-halo { font-family: ${monoFont}; font-size: ${relFs}px; font-weight: 700; fill: none; stroke: ${surf.halo}; stroke-width: ${relHalo}px; stroke-linejoin: round; stroke-linecap: round; }`,
    `${p}.rel-label { font-family: ${monoFont}; font-size: ${relFs}px; font-weight: 700; }`,
    `${p}.pill-bg { fill: ${surf.pillBg}; stroke-width: ${fmt(surf.pillBorderWidth)}; stroke-linejoin: round; }`,
    `${p}.pill-border { fill: none; stroke-width: ${fmt(surf.pillBorderWidth)}; stroke-linejoin: round; }`,
    `${p}.pill-label-text { font-family: ${monoFont}; font-size: ${pillFs}px; font-weight: 700; }`,
    `${p}.pill-badge-text { font-family: ${sansFont}; font-size: ${pillFs}px; font-weight: 700; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `${p}.pill-count-text { font-family: ${sansFont}; font-size: ${pillFs}px; font-weight: 700; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `${p}.station-pill-rect { fill: ${surf.pillBg}; stroke: ${surf.ink}; stroke-width: 1.25; stroke-linejoin: round; }`,
    `${p}.station-pill-border { fill: none; stroke: ${surf.ink}; stroke-width: 1.25; stroke-linejoin: round; }`,
    `${p}.station-pill-badge-bg { fill: ${surf.ink}; }`,
    `${p}.station-pill-badge-text { font-family: ${sansFont}; font-size: ${splitFs}px; font-weight: 700; letter-spacing: 0.04em; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `${p}.zone-pill-bg { fill: ${surf.pillBg}; }`,
    `${p}.zone-pill-badge-bg { fill: ${surf.ink}; }`,
    `${p}.zone-pill-border { fill: none; stroke: ${surf.ink}; stroke-width: 1.25; }`,
    `${p}.zone-pill-badge-text { font-family: ${sansFont}; font-size: ${splitFs}px; font-weight: 700; letter-spacing: 0.04em; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `${p}.zone-pill-label-text { font-family: ${sansFont}; font-size: ${splitFs}px; font-weight: 600; fill: ${surf.ink}; text-anchor: middle; }`,
    `${p}.node-badge-bg { fill: ${surf.ink}; }`,
    `${p}.node-badge-text { font-family: ${monoFont}; font-size: 9px; font-weight: 700; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `${p}.legend-title { font-family: ${sansFont}; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; fill: ${surf.ink}; }`,
    `${p}.legend-text { font-family: ${sansFont}; font-size: 11px; font-weight: 600; fill: ${surf.ink}; }`,
    `${p}.legend-sub { font-family: ${monoFont}; font-size: 9.5px; fill: ${surf.muted}; }`,
  );

  for (const [famKey, fam] of Object.entries(tokens.families)) {
    const fHex = familyColor(fam, theme);
    const fc = `${p}.family-${famKey}`;
    lines.push(
      `${fc} .thread-path { stroke: ${fHex}; }`,
      `${fc} .thread-chevron { fill: ${fHex}; }`,
      `${fc} .thread-dock { fill: ${fHex}; }`,
      `${fc} .pill-bg, ${fc} .pill-border { stroke: ${fHex}; }`,
      `${fc} .pill-label-text { fill: ${fHex}; }`,
      `${fc} .pill-badge-cap { fill: ${fHex}; }`,
      `${fc} .pill-count-cap { fill: ${fHex}; }`,
      `${fc} .rel-label { fill: ${fHex}; }`,
      `${fc} .zone-box-tinted { fill: ${fHex}; stroke: ${fHex}; }`,
      `${fc} .zone-pill-badge-bg { fill: ${fHex}; }`,
      `${fc} .zone-pill-border { stroke: ${fHex}; }`,
      `${fc} .zone-pill-label-text { fill: ${fHex}; }`,
    );
  }

  if (themeCss && themeCss.trim()) {
    const scopedCustom = scopeId ? scopeCss(themeCss, scopeId) : themeCss.trim();
    if (scopedCustom) lines.push(scopedCustom);
  }

  return lines.join("\n  ");
}

export function buildBackdropMesh(
  width: number,
  height: number,
  originX: number,
  originY: number,
  gridR: number,
): [string, string] {
  const dx = Math.sqrt(3) * gridR;
  const dy = 1.5 * gridR;
  const cMin = Math.floor((-originX - dx) / dx) - 1;
  const cMax = Math.ceil((width - originX + dx) / dx) + 1;
  const rMin = Math.floor((-originY - dy) / dy) - 1;
  const rMax = Math.ceil((height - originY + dy) / dy) + 1;

  const vkey = (x: number, y: number): string => `${Math.round(x * 10)},${Math.round(y * 10)}`;

  const edgeSeen = new Set<string>();
  const edgeCmds: string[] = [];
  const nodeCoords = new Map<string, [number, number]>();

  for (let rIdx = rMin; rIdx <= rMax; rIdx++) {
    for (let cIdx = cMin; cIdx <= cMax; cIdx++) {
      const [px, py] = hexToPx(cIdx, rIdx, gridR);
      const cx = originX + px;
      const cy = originY + py;
      const verts = pointyHexVertices(cx, cy, gridR);
      for (let k = 0; k < 6; k++) {
        const p1 = verts[k]!;
        const p2 = verts[(k + 1) % 6]!;
        const in1 = -dx <= p1[0] && p1[0] <= width + dx && -dy <= p1[1] && p1[1] <= height + dy;
        const in2 = -dx <= p2[0] && p2[0] <= width + dx && -dy <= p2[1] && p2[1] <= height + dy;
        if (!in1 && !in2) continue;
        const k1 = vkey(p1[0], p1[1]);
        const k2 = vkey(p2[0], p2[1]);
        const ek = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
        if (!edgeSeen.has(ek)) {
          edgeSeen.add(ek);
          edgeCmds.push(`M ${fmt(p1[0])} ${fmt(p1[1])} L ${fmt(p2[0])} ${fmt(p2[1])}`);
          nodeCoords.set(k1, p1);
          nodeCoords.set(k2, p2);
        }
      }
    }
  }

  const pins: string[] = [];
  for (const [vx, vy] of nodeCoords.values()) {
    if (-4 <= vx && vx <= width + 4 && -4 <= vy && vy <= height + 4) {
      pins.push(`<circle class="mesh-pin" cx="${fmt(vx)}" cy="${fmt(vy)}" r="1.05"/>`);
    }
  }
  return [edgeCmds.join(" "), pins.join("")];
}

export function renderChevron(
  cx: number,
  cy: number,
  angleDeg: number,
  colorHex: string | null,
  haloHex: string,
  scale: number,
  opacity = 1.0,
): string {
  const d = "M -4.2 -3.3 L 3.4 0 L -4.2 3.3 L -1.8 0 Z";
  const opAttr = opacity < 0.999 ? ` opacity="${fmt(opacity)}"` : "";
  if (colorHex) {
    return (
      `<g transform="translate(${fmt(cx)}, ${fmt(cy)}) rotate(${fmt(angleDeg)}) scale(${fmt(scale)})">` +
      `<path d="${d}" fill="${haloHex}" stroke="${haloHex}" stroke-width="2.2" stroke-linejoin="round"/>` +
      `<path d="${d}" fill="${colorHex}"${opAttr}/>` +
      "</g>"
    );
  }
  return (
    `<g transform="translate(${fmt(cx)}, ${fmt(cy)}) rotate(${fmt(angleDeg)}) scale(${fmt(scale)})">` +
    `<path class="thread-chevron-halo" d="${d}"/>` +
    `<path class="thread-chevron" d="${d}"${opAttr}/>` +
    "</g>"
  );
}

function renderMultilines(
  text: string,
  x: number,
  y: number,
  cssClass: string,
  anchor: string,
  fillStyle = "",
  transform = "",
  lineHeight = 13.5,
  haloClass = "",
  opacity = 1.0,
): string {
  const lines = text.split("\n");
  const attrXf = transform ? ` transform="${transform}"` : "";

  const emitText = (cls: string, includeFill: boolean): string => {
    const attrFill = includeFill && fillStyle ? ` fill="${fillStyle}"` : "";
    const attrOp = includeFill && opacity < 0.999 ? ` opacity="${fmt(opacity)}"` : "";
    if (lines.length === 1) {
      return (
        `<text class="${cls}" x="${fmt(x)}" y="${fmt(y)}" ` +
        `text-anchor="${anchor}" dominant-baseline="central"${attrFill}${attrOp}${attrXf}>` +
        `${escapeXml(lines[0]!)}</text>`
      );
    }
    const yStart = y - 0.5 * (lines.length - 1) * lineHeight;
    const tspans = lines.map((line, idx) => {
      const dyAttr = idx === 0 ? "0" : fmt(lineHeight);
      return `<tspan x="${fmt(x)}" dy="${dyAttr}">${escapeXml(line)}</tspan>`;
    });
    return (
      `<text class="${cls}" x="${fmt(x)}" y="${fmt(yStart)}" ` +
      `text-anchor="${anchor}" dominant-baseline="central"${attrFill}${attrOp}${attrXf}>` +
      tspans.join("") +
      "</text>"
    );
  };

  if (haloClass) return emitText(haloClass, false) + emitText(cssClass, true);
  return emitText(cssClass, true);
}

interface FocusSets {
  active: boolean;
  threads: Set<number>;
  stations: Set<string>;
  zones: Set<string>;
  bundles: Set<string>;
}

function resolveFocusSets(layout: ComputedLayout, focus?: FocusFilter): FocusSets {
  const empty: FocusSets = {
    active: false,
    threads: new Set(),
    stations: new Set(),
    zones: new Set(),
    bundles: new Set(),
  };
  if (!focus) return empty;
  const fZones = new Set((focus.zones ?? []).map(String));
  const fStations = new Set((focus.stations ?? []).map(String));
  const fFamilies = new Set((focus.families ?? []).map(String));
  const fEdges = new Set<string | number>(focus.edges ?? []);
  if (fZones.size === 0 && fStations.size === 0 && fFamilies.size === 0 && fEdges.size === 0) {
    return empty;
  }

  for (const zl of layout.zones) {
    if (fZones.has(String(zl.spec.id ?? ""))) {
      for (const nid of (zl.spec.nodes as string[] | undefined) ?? []) {
        fStations.add(String(nid));
      }
    }
  }

  const focusedThreads = new Set<number>();
  for (const tl of layout.threads) {
    const th = tl.thread;
    if (
      fFamilies.has(th.family) ||
      fEdges.has(th.index) ||
      fEdges.has(`${th.src}->${th.tgt}`) ||
      fStations.has(th.src) ||
      fStations.has(th.tgt)
    ) {
      focusedThreads.add(th.index);
    }
  }

  const focusedStations = new Set(fStations);
  for (const tl of layout.threads) {
    if (focusedThreads.has(tl.thread.index)) {
      focusedStations.add(tl.thread.src);
      focusedStations.add(tl.thread.tgt);
    }
  }

  const focusedZones = new Set(fZones);
  for (const zl of layout.zones) {
    const zid = String(zl.spec.id ?? "");
    const zfam = zl.spec.family != null ? String(zl.spec.family) : null;
    const znodes = ((zl.spec.nodes as string[] | undefined) ?? []).map(String);
    if ((zfam && fFamilies.has(zfam)) || znodes.some((n) => fStations.has(n))) {
      focusedZones.add(zid);
    }
  }

  const focusedBundles = new Set<string>();
  for (const bl of layout.bundleLabels) {
    if (bl.threadIndices.some((idx) => focusedThreads.has(idx))) {
      focusedBundles.add(bl.id);
    }
  }

  return {
    active: true,
    threads: focusedThreads,
    stations: focusedStations,
    zones: focusedZones,
    bundles: focusedBundles,
  };
}

function joinClasses(base: string[], extra: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of [...base, ...extra]) {
    if (c && !seen.has(c)) {
      seen.add(c);
      out.push(c);
    }
  }
  return out.join(" ");
}

function renderEdgePill(
  lbl: LabelLayout,
  rootId: string,
  pillIdx: number,
  textScale: number,
  borderW: number,
  dasharray: string | null,
  opacity: number,
  clsStr: string,
  extraAttrs = "",
): string {
  const [rx, ry, rw, rh] = lbl.pillRect!;
  const cx = rx + 0.5 * rw;
  const cy = ry + 0.5 * rh;
  const dashAttr = dasharray ? ` stroke-dasharray="${dasharray}"` : "";
  const opAttr = opacity < 0.999 ? ` opacity="${fmt(opacity)}"` : "";
  const rotOpen =
    Math.abs(lbl.angleDeg) > 0.5 ? `<g transform="rotate(${fmt(lbl.angleDeg)}, ${fmt(cx)}, ${fmt(cy)})">` : "";
  const rotClose = rotOpen ? "</g>" : "";

  if (lbl.splitBadgeW > 0.0 || (lbl.countText != null && (lbl.countCapW ?? 0) > 0.0)) {
    const bw = lbl.splitBadgeW;
    const capW = lbl.countCapW ?? 0.0;
    const bodyW = rw - bw - capW;
    const bodyCx = rx + bw + 0.5 * bodyW;
    const clipId = `pill-clip-${rootId}-${pillIdx}`;
    const parts: string[] = [
      `<g class="${escapeXml(clsStr)}"${extraAttrs}${opAttr}>${rotOpen}`,
      `<clipPath id="${clipId}"><rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="${fmt(0.5 * rh)}"/></clipPath>`,
      `<rect class="pill-bg" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="${fmt(0.5 * rh)}" stroke="none"/>`,
    ];
    if (bw > 0.0 && lbl.badgeText) {
      parts.push(
        `<g clip-path="url(#${clipId})"><rect class="pill-badge-cap" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(bw)}" height="${fmt(rh)}"/></g>`,
      );
    }
    if (capW > 0.0 && lbl.countText != null) {
      const capX = rx + rw - capW;
      parts.push(
        `<g clip-path="url(#${clipId})"><rect class="pill-count-cap" x="${fmt(capX)}" y="${fmt(ry)}" width="${fmt(capW)}" height="${fmt(rh)}"/></g>`,
      );
    }
    parts.push(
      `<rect class="pill-border" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="${fmt(0.5 * rh)}" stroke-width="${fmt(borderW)}"${dashAttr}/>`,
    );
    if (bw > 0.0 && lbl.badgeText) {
      parts.push(
        `<text class="pill-badge-text" x="${fmt(rx + 0.5 * bw)}" y="${fmt(cy)}" dominant-baseline="central">${escapeXml(lbl.badgeText)}</text>`,
      );
    }
    if (lbl.text) {
      parts.push(renderMultilines(lbl.text, bodyCx, cy, "pill-label-text", "middle", "", "", lbl.lineHeight));
    }
    if (capW > 0.0 && lbl.countText != null) {
      const capCx = rx + rw - 0.5 * capW;
      parts.push(
        `<text class="pill-count-text" x="${fmt(capCx)}" y="${fmt(cy)}" dominant-baseline="central">${escapeXml(lbl.countText)}</text>`,
      );
    }
    parts.push(`${rotClose}</g>`);
    return parts.join("");
  }

  const padX = 7.0 * textScale;
  const textX = lbl.anchor === "start" ? rx + padX : lbl.anchor === "end" ? rx + rw - padX : cx;
  const textSvg = renderMultilines(lbl.text, textX, cy, "pill-label-text", lbl.anchor, "", "", lbl.lineHeight);
  return (
    `<g class="${escapeXml(clsStr)}"${extraAttrs}${opAttr}>${rotOpen}` +
    `<rect class="pill-bg" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" ` +
    `rx="${fmt(0.5 * rh)}" stroke-width="${fmt(borderW)}"${dashAttr}/>` +
    `${textSvg}${rotClose}</g>`
  );
}

function renderZonesLayer(
  layout: ComputedLayout,
  tokens: Tokens,
  theme: ThemeMode,
  focusSets: FocusSets,
): string {
  const surf = tokens.surfaces[theme]!;
  const nMonoShades = surf.zoneOpacities.length;
  const nTintShades = surf.zoneTintOpacities.length;
  const elems: string[] = [];
  for (const zl of layout.zones) {
    const zid = String(zl.spec.id ?? "");
    const zfam = zl.spec.family != null ? String(zl.spec.family) : null;
    const zstate = String(zl.spec.state ?? "normal");
    const dimmed = zstate === "dimmed" || (focusSets.active && !focusSets.zones.has(zid));
    const opAttr = dimmed ? ` opacity="${fmt(surf.dimmedOpacity)}"` : "";
    const famAttr = zfam ? ` data-family="${escapeXml(zfam)}"` : "";
    const idAttr = zl.htmlId ? ` id="${escapeXml(zl.htmlId)}"` : "";

    const baseCls = ["zone-group", `state-${zstate}`];
    if (zfam && zfam in tokens.families) baseCls.push(`family-${zfam}`);
    const clsStr = joinClasses(baseCls, zl.cssClasses);

    const gHead = `<g${idAttr} class="${escapeXml(clsStr)}" data-zone-id="${escapeXml(zid)}"${famAttr} data-state="${escapeXml(zstate)}"${opAttr}>`;

    const shade = Number(zl.spec.shade ?? 0);
    let cls: string;
    if (zfam && zfam in tokens.families) {
      const sIdx = shade % nTintShades;
      cls = `zone-box-tinted zone-shade-${sIdx}`;
    } else {
      const sIdx = shade % nMonoShades;
      cls = `zone-box zone-shade-${sIdx}`;
    }

    const inner: string[] = [];
    if (zl.shape === "poly") {
      const ptsStr = zl.points.map(([px, py]) => `${fmt(px)},${fmt(py)}`).join(" ");
      inner.push(`<polygon class="${cls}" points="${ptsStr}"/>`);
    } else if (zl.bounds !== null) {
      const [zx, zy, zw, zh] = zl.bounds;
      inner.push(
        `<rect class="${cls}" x="${fmt(zx)}" y="${fmt(zy)}" width="${fmt(zw)}" height="${fmt(zh)}" rx="14"/>`,
      );
    }
    if (zl.label !== null && zl.label.style !== "pill") {
      inner.push(
        renderMultilines(
          zl.label.text,
          zl.label.x,
          zl.label.y,
          "zone-tag",
          zl.label.anchor,
          "",
          zl.label.transform,
          zl.label.lineHeight,
          "zone-tag-halo",
        ),
      );
    }
    elems.push(`${gHead}${inner.join("")}</g>`);
  }
  return elems.join("");
}

function renderThreadsLayer(
  layout: ComputedLayout,
  tokens: Tokens,
  theme: ThemeMode,
  focusSets: FocusSets,
): string {
  const surf = tokens.surfaces[theme]!;
  const haloHex = surf.halo;
  const groups: string[] = [];

  for (const tl of layout.threads) {
    const th = tl.thread;
    const stCfg = tokens.styles[th.style]!;
    const sw = stCfg.strokeWidth;
    const dash = stCfg.dasharray ? ` stroke-dasharray="${stCfg.dasharray}"` : "";
    const opAttr = stCfg.opacity < 0.999 ? ` stroke-opacity="${fmt(stCfg.opacity)}"` : "";
    const fillOpAttr = stCfg.opacity < 0.999 ? ` fill-opacity="${fmt(stCfg.opacity)}"` : "";

    const dimmed = th.state === "dimmed" || (focusSets.active && !focusSets.threads.has(th.index));
    const gOp = dimmed ? ` opacity="${fmt(surf.dimmedOpacity)}"` : "";
    const bAttr = tl.bundleId ? ` data-bundle-id="${escapeXml(tl.bundleId)}"` : "";
    const idAttr = th.htmlId ? ` id="${escapeXml(th.htmlId)}"` : "";
    const clsStr = joinClasses(
      ["thread-edge", `family-${th.family}`, `style-${th.style}`, `state-${th.state}`],
      th.cssClasses,
    );
    const gHead =
      `<g${idAttr} class="${escapeXml(clsStr)}" data-edge-index="${th.index}" ` +
      `data-src="${escapeXml(th.src)}" data-tgt="${escapeXml(th.tgt)}" ` +
      `data-family="${escapeXml(th.family)}" data-style="${escapeXml(th.style)}" ` +
      `data-state="${escapeXml(th.state)}"${bAttr}${gOp}>`;

    const parts: string[] = [
      `<path class="thread-path" d="${tl.pathD}" stroke-width="${fmt(sw)}"${dash}${opAttr}/>`,
    ];
    for (const ch of tl.chevrons) {
      parts.push(renderChevron(ch.cx, ch.cy, ch.angleDeg, null, haloHex, ch.scale, stCfg.opacity));
    }
    parts.push(
      `<circle class="thread-dock" cx="${fmt(tl.dockPt[0])}" cy="${fmt(tl.dockPt[1])}" r="${fmt(Math.max(2.1, sw * 0.92))}"${fillOpAttr}/>`,
    );
    groups.push(`${gHead}${parts.join("")}</g>`);
  }
  return groups.join("");
}

function resolveIndicatorColor(tone: string | null, tokens: Tokens, theme: ThemeMode): string {
  const surf = tokens.surfaces[theme]!;
  if (tone === "muted") return surf.missingRim;
  if (tone === "ink") return surf.ink;
  if (tone === "ok") return familyColor(tokens.families.identity!, theme);
  if (tone === "warn") return familyColor(tokens.families.structure!, theme);
  if (tone === "danger") return familyColor(tokens.families.deprecated!, theme);
  if (tone && tone in tokens.families) return familyColor(tokens.families[tone]!, theme);
  return surf.ink;
}

function renderIndicatorGlyph(icon: string, mx: number, my: number, fgHex: string): string {
  const key = icon.trim().toLowerCase();
  if (key === "check" || key === "✓") {
    return (
      `<g transform="translate(${fmt(mx)}, ${fmt(my)})">` +
      `<path class="indicator-glyph-stroke" d="M -2.7 0.2 L -0.7 2.3 L 2.9 -2.1" fill="none" stroke="${fgHex}" ` +
      `stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></g>`
    );
  }
  if (key === "x" || key === "×" || key === "error") {
    return (
      `<g transform="translate(${fmt(mx)}, ${fmt(my)})">` +
      `<path class="indicator-glyph-stroke" d="M -2.2 -2.2 L 2.2 2.2 M 2.2 -2.2 L -2.2 2.2" fill="none" stroke="${fgHex}" ` +
      `stroke-width="1.65" stroke-linecap="round"/></g>`
    );
  }
  if (key === "lock") {
    return (
      `<g transform="translate(${fmt(mx)}, ${fmt(my)})">` +
      `<path class="indicator-glyph-stroke" d="M -1.8 -0.4 V -1.7 A 1.8 1.8 0 0 1 1.8 -1.7 V -0.4" fill="none" stroke="${fgHex}" ` +
      `stroke-width="1.25" stroke-linecap="round"/>` +
      `<rect class="indicator-glyph-fill" x="-2.6" y="-0.4" width="5.2" height="3.8" rx="0.9" fill="${fgHex}"/></g>`
    );
  }
  if (key === "clock") {
    return (
      `<g transform="translate(${fmt(mx)}, ${fmt(my)})">` +
      `<circle class="indicator-glyph-stroke" cx="0" cy="0" r="3.2" fill="none" stroke="${fgHex}" stroke-width="1.2"/>` +
      `<path class="indicator-glyph-stroke" d="M 0 -1.8 V 0.2 L 1.4 1.1" fill="none" stroke="${fgHex}" ` +
      `stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></g>`
    );
  }

  let disp: string;
  if (key === "info") disp = "i";
  else if (key === "question") disp = "?";
  else if (key === "warn" || key === "warning") disp = "!";
  else disp = icon.trim().slice(0, 2);

  const fsAttr = disp.length >= 2 ? ' style="font-size: 7.2px;"' : "";
  return (
    `<text class="indicator-text" x="${fmt(mx)}" y="${fmt(my)}" ` +
    `dominant-baseline="central"${fsAttr}>${escapeXml(disp)}</text>`
  );
}

function renderStationsLayer(
  layout: ComputedLayout,
  tokens: Tokens,
  theme: ThemeMode,
  icons: Record<string, string>,
  focusSets: FocusSets,
): string {
  const surf = tokens.surfaces[theme]!;
  const elems: string[] = [];

  for (const sl of Object.values(layout.stations)) {
    const st = sl.station;
    const dimmed = st.state === "dimmed" || (focusSets.active && !focusSets.stations.has(st.id));
    const gOp = dimmed ? ` opacity="${fmt(surf.dimmedOpacity)}"` : "";
    const parts: string[] = [];

    if (st.style === "hub") {
      const outerVerts = pointyHexVertices(sl.cx, sl.cy, sl.outerR);
      parts.push(
        `<polygon class="hub-ring" points="${outerVerts.map(([vx, vy]) => `${fmt(vx)},${fmt(vy)}`).join(" ")}"/>`,
      );
      for (const [vx, vy] of outerVerts) {
        parts.push(`<circle class="hub-pin" cx="${fmt(vx)}" cy="${fmt(vy)}" r="1.45"/>`);
      }
    }

    let hexCls: string;
    let iconOp: string;
    if (st.style === "deprecated") {
      hexCls = "node-hex-deprecated";
      iconOp = ' opacity="0.46"';
    } else if (st.style === "missing") {
      hexCls = "node-hex-missing";
      iconOp = ' opacity="0.42"';
    } else {
      hexCls = "node-hex";
      iconOp = "";
    }

    const innerVerts = pointyHexVertices(sl.cx, sl.cy, sl.innerR);
    parts.push(
      `<polygon class="${hexCls}" points="${innerVerts.map(([vx, vy]) => `${fmt(vx)},${fmt(vy)}`).join(" ")}"/>`,
    );
    parts.push(`<g transform="translate(${fmt(sl.cx)}, ${fmt(sl.cy)})"${iconOp}>${icons[st.nodeType] ?? ""}</g>`);

    if (st.badge && sl.badgeRect !== null) {
      const [rx, ry, bw, bh] = sl.badgeRect;
      const bx = rx + 0.5 * bw;
      const by = ry + 0.5 * bh;
      const rad = sl.badgePos === "N" || sl.badgePos === "S" ? 4.0 : 7.0;
      parts.push(
        `<rect class="node-badge-bg" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(bw)}" height="${fmt(bh)}" rx="${fmt(rad)}"/>` +
          `<text class="node-badge-text" x="${fmt(bx)}" y="${fmt(by)}" dominant-baseline="central">${escapeXml(st.badge)}</text>`,
      );
    }

    if (sl.indicatorCenter !== null && sl.indicatorIcon !== null) {
      const [mx, my] = sl.indicatorCenter;
      const bgHex = resolveIndicatorColor(sl.indicatorTone, tokens, theme);
      const glyph = renderIndicatorGlyph(sl.indicatorIcon, mx, my, surf.nodeFill);
      const indPos = st.indicator && typeof st.indicator === "object" ? st.indicator.pos : "NE";
      const toneCls = sl.indicatorTone ? ` indicator-tone-${sl.indicatorTone}` : "";
      parts.push(
        `<g class="station-indicator${escapeXml(toneCls)}" data-icon="${escapeXml(sl.indicatorIcon)}" ` +
          `data-tone="${escapeXml(sl.indicatorTone ?? "")}" data-pos="${escapeXml(indPos)}">` +
          `<circle class="indicator-bg" cx="${fmt(mx)}" cy="${fmt(my)}" r="6.5" fill="${bgHex}"/>` +
          `${glyph}</g>`,
      );
    } else if (st.style === "missing" && sl.missingBadgeCenter !== null) {
      const [mx, my] = sl.missingBadgeCenter;
      parts.push(
        `<circle class="missing-q-bg" cx="${fmt(mx)}" cy="${fmt(my)}" r="6.2"/>` +
          `<text class="missing-q-text" x="${fmt(mx)}" y="${fmt(my)}" dominant-baseline="central">?</text>`,
      );
    }

    const idAttr = st.htmlId ? ` id="${escapeXml(st.htmlId)}"` : "";
    const clsStr = joinClasses(
      ["station-node", `node-type-${st.nodeType}`, `node-style-${st.style}`, `state-${st.state}`],
      st.cssClasses,
    );
    elems.push(
      `<g${idAttr} class="${escapeXml(clsStr)}" data-station-id="${escapeXml(st.id)}" ` +
        `data-node-type="${escapeXml(st.nodeType)}" data-style="${escapeXml(st.style)}" ` +
        `data-state="${escapeXml(st.state)}"${gOp}>` +
        parts.join("") +
        "</g>",
    );
  }
  return elems.join("");
}

function renderLabelsLayer(
  layout: ComputedLayout,
  tokens: Tokens,
  theme: ThemeMode,
  rootId: string,
  focusSets: FocusSets,
): string {
  const surf = tokens.surfaces[theme]!;
  let pillSeq = 0;
  const edgeLabels: string[] = [];

  for (const tl of layout.threads) {
    if (tl.label === null) continue;
    const th = tl.thread;
    const stCfg = tokens.styles[th.style]!;
    const dimmed = th.state === "dimmed" || (focusSets.active && !focusSets.threads.has(th.index));
    const effOp = dimmed ? surf.dimmedOpacity : stCfg.labelOpacity;

    if (tl.label.style === "pill" && tl.label.pillRect !== null) {
      const clsStr = joinClasses(
        ["edge-label-pill", `family-${th.family}`, `style-${th.style}`, `state-${th.state}`],
        th.cssClasses,
      );
      const attrs =
        ` data-edge-index="${th.index}" ` +
        `data-src="${escapeXml(th.src)}" data-tgt="${escapeXml(th.tgt)}" ` +
        `data-family="${escapeXml(th.family)}" data-state="${escapeXml(th.state)}"`;
      edgeLabels.push(
        renderEdgePill(
          tl.label,
          rootId,
          pillSeq++,
          layout.textScale,
          surf.pillBorderWidth,
          stCfg.dasharray,
          effOp,
          clsStr,
          attrs,
        ),
      );
    } else {
      const clsStr = joinClasses(
        ["edge-label-group", `family-${th.family}`, `style-${th.style}`, `state-${th.state}`],
        th.cssClasses,
      );
      edgeLabels.push(
        `<g class="${escapeXml(clsStr)}" data-edge-index="${th.index}" data-family="${escapeXml(th.family)}">` +
          renderMultilines(
            tl.label.text,
            tl.label.x,
            tl.label.y,
            "rel-label",
            tl.label.anchor,
            "",
            tl.label.transform,
            tl.label.lineHeight,
            "rel-label-halo",
            effOp,
          ) +
          "</g>",
      );
    }
  }

  const bundleLabelsSvg: string[] = [];
  for (const bl of layout.bundleLabels) {
    const stCfg = tokens.styles[bl.style]!;
    const dimmed = bl.state === "dimmed" || (focusSets.active && !focusSets.bundles.has(bl.id));
    const effOp = dimmed ? surf.dimmedOpacity : stCfg.labelOpacity;
    const idAttr = bl.htmlId ? ` id="${escapeXml(bl.htmlId)}"` : "";

    if (bl.label.style === "pill" && bl.label.pillRect !== null) {
      const clsStr = joinClasses(
        ["bundle-label-pill", `family-${bl.family}`, `style-${bl.style}`, `state-${bl.state}`],
        bl.cssClasses,
      );
      const attrs =
        `${idAttr} data-bundle-id="${escapeXml(bl.id)}" ` +
        `data-count="${bl.count}" data-family="${escapeXml(bl.family)}" ` +
        `data-state="${escapeXml(bl.state)}"`;
      bundleLabelsSvg.push(
        renderEdgePill(
          bl.label,
          rootId,
          pillSeq++,
          layout.textScale,
          surf.pillBorderWidth,
          stCfg.dasharray,
          effOp,
          clsStr,
          attrs,
        ),
      );
    } else {
      const clsStr = joinClasses(
        ["bundle-label-group", `family-${bl.family}`, `style-${bl.style}`, `state-${bl.state}`],
        bl.cssClasses,
      );
      bundleLabelsSvg.push(
        `<g${idAttr} class="${escapeXml(clsStr)}" data-bundle-id="${escapeXml(bl.id)}" data-count="${bl.count}" data-family="${escapeXml(bl.family)}">` +
          renderMultilines(
            bl.label.text,
            bl.label.x,
            bl.label.y,
            "rel-label",
            bl.label.anchor,
            "",
            bl.label.transform,
            bl.label.lineHeight,
            "rel-label-halo",
            effOp,
          ) +
          "</g>",
      );
    }
  }

  const nodeLabels: string[] = [];
  Object.values(layout.stations).forEach((sl, sIdx) => {
    if (sl.label === null) return;
    const st = sl.station;
    const dimmed = st.state === "dimmed" || (focusSets.active && !focusSets.stations.has(st.id));
    let lblOp = 1.0;
    if (dimmed) lblOp = surf.dimmedOpacity;
    else if (st.style === "deprecated") lblOp = 0.72;
    else if (st.style === "missing") lblOp = 0.62;

    if (sl.label.style === "pill" && sl.label.pillRect !== null) {
      const [rx, ry, rw, rh] = sl.label.pillRect;
      const opAttr = lblOp < 0.999 ? ` opacity="${fmt(lblOp)}"` : "";
      const clsStr = joinClasses(["station-label-pill", `state-${st.state}`], st.cssClasses);
      if (sl.label.badgeText && sl.label.splitBadgeW > 0.0) {
        const bw = sl.label.splitBadgeW;
        const clipId = `station-pill-clip-${rootId}-${sIdx}`;
        const badgeCx = rx + 0.5 * bw;
        const textCx = rx + bw + 0.5 * (rw - bw);
        const cy = ry + 0.5 * rh;
        const bodySvg = sl.label.text
          ? renderMultilines(sl.label.text, textCx, cy, "uri-label", "middle", "", "", sl.label.lineHeight)
          : "";
        nodeLabels.push(
          `<g class="${escapeXml(clsStr)}" data-station-id="${escapeXml(st.id)}"${opAttr}>` +
            `<clipPath id="${clipId}"><rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/></clipPath>` +
            `<rect class="station-pill-rect" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5" stroke="none"/>` +
            `<g clip-path="url(#${clipId})"><rect class="station-pill-badge-bg" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(bw)}" height="${fmt(rh)}"/></g>` +
            `<rect class="station-pill-border" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/>` +
            `<text class="station-pill-badge-text" x="${fmt(badgeCx)}" y="${fmt(cy)}" dominant-baseline="central">${escapeXml(sl.label.badgeText)}</text>` +
            `${bodySvg}</g>`,
        );
      } else {
        nodeLabels.push(
          `<g class="${escapeXml(clsStr)}" data-station-id="${escapeXml(st.id)}"${opAttr}>` +
            `<rect class="station-pill-rect" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/>` +
            renderMultilines(sl.label.text, sl.label.x, sl.label.y, "uri-label", sl.label.anchor, "", "", sl.label.lineHeight) +
            "</g>",
        );
      }
    } else {
      const clsStr = joinClasses(["station-label-group", `state-${st.state}`], st.cssClasses);
      nodeLabels.push(
        `<g class="${escapeXml(clsStr)}" data-station-id="${escapeXml(st.id)}">` +
          renderMultilines(
            sl.label.text,
            sl.label.x,
            sl.label.y,
            "uri-label",
            sl.label.anchor,
            "",
            "",
            sl.label.lineHeight,
            "uri-label-halo",
            lblOp,
          ) +
          "</g>",
      );
    }
  });

  const zonePillLabels: string[] = [];
  layout.zones.forEach((zl, idx) => {
    if (zl.label === null || zl.label.style !== "pill" || zl.label.pillRect === null) return;
    const zid = String(zl.spec.id ?? `z${idx}`);
    const zfam = zl.spec.family != null ? String(zl.spec.family) : null;
    const zstate = String(zl.spec.state ?? "normal");
    const dimmed = zstate === "dimmed" || (focusSets.active && !focusSets.zones.has(zid));
    const opAttr = dimmed ? ` opacity="${fmt(surf.dimmedOpacity)}"` : "";
    const baseCls = ["zone-pill", `state-${zstate}`];
    if (zfam && zfam in tokens.families) baseCls.push(`family-${zfam}`);
    const clsStr = joinClasses(baseCls, zl.cssClasses);

    const [rx, ry, rw, rh] = zl.label.pillRect;
    const bw = zl.label.splitBadgeW;
    const cy = ry + 0.5 * rh;
    const rotOpen =
      Math.abs(zl.label.angleDeg) > 0.5
        ? `<g transform="rotate(${fmt(zl.label.angleDeg)}, ${fmt(zl.label.x)}, ${fmt(zl.label.y)})">`
        : "";
    const rotClose = rotOpen ? "</g>" : "";
    if (zl.label.badgeText && bw > 0.0) {
      const clipId = `zone-pill-clip-${rootId}-${idx}`;
      const badgeCx = rx + 0.5 * bw;
      const textCx = rx + bw + 0.5 * (rw - bw);
      zonePillLabels.push(
        `<g class="${escapeXml(clsStr)}" data-zone-id="${escapeXml(zid)}"${opAttr}>${rotOpen}` +
          `<clipPath id="${clipId}"><rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/></clipPath>` +
          `<rect class="zone-pill-bg" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/>` +
          `<g clip-path="url(#${clipId})"><rect class="zone-pill-badge-bg" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(bw)}" height="${fmt(rh)}"/></g>` +
          `<rect class="zone-pill-border" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/>` +
          `<text class="zone-pill-badge-text" x="${fmt(badgeCx)}" y="${fmt(cy)}" dominant-baseline="central">${escapeXml(zl.label.badgeText)}</text>` +
          (zl.label.text
            ? `<text class="zone-pill-label-text" x="${fmt(textCx)}" y="${fmt(cy)}" dominant-baseline="central">${escapeXml(zl.label.text)}</text>`
            : "") +
          `${rotClose}</g>`,
      );
    } else {
      const textCx = rx + 0.5 * rw;
      zonePillLabels.push(
        `<g class="${escapeXml(clsStr)}" data-zone-id="${escapeXml(zid)}"${opAttr}>${rotOpen}` +
          `<rect class="zone-pill-bg" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/>` +
          `<rect class="zone-pill-border" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/>` +
          `<text class="zone-pill-label-text" x="${fmt(textCx)}" y="${fmt(cy)}" dominant-baseline="central">${escapeXml(zl.label.text)}</text>` +
          `${rotClose}</g>`,
      );
    }
  });

  return edgeLabels.join("") + bundleLabelsSvg.join("") + nodeLabels.join("") + zonePillLabels.join("");
}

export function renderMapSvg(spec: MapSpec, options: RenderOptions = {}): string {
  const theme: ThemeMode = options.theme ?? "light";
  const baseTokens = options.tokens ?? DEFAULT_TOKENS;
  const effTokens = effectiveTokens(spec, baseTokens);
  const effIcons = options.icons ?? DEFAULT_ICONS;
  const computed = options.layout ?? computeLayout(spec, effTokens);
  const focusSets = resolveFocusSets(computed, options.focus);

  const rootId = sanitizeSvgId(options.svgId ?? `rt-plot-${spec.id}-${theme}`);
  const svgClasses = joinClasses(["rt-plot"], spec.cssClasses);

  const css = renderThemeCss(effTokens, theme, computed.textScale, rootId, spec.themeCss);
  const zonesSvg = renderZonesLayer(computed, effTokens, theme, focusSets);
  const [meshD, meshPins] = buildBackdropMesh(
    computed.width,
    computed.height,
    computed.originX,
    computed.originY,
    computed.gridR,
  );
  const threadsSvg = renderThreadsLayer(computed, effTokens, theme, focusSets);
  const stationsSvg = renderStationsLayer(computed, effTokens, theme, effIcons, focusSets);
  const labelsSvg = renderLabelsLayer(computed, effTokens, theme, rootId, focusSets);

  const w = computed.width;
  const h = computed.height;
  const vignetteId = `mesh-vignette-${rootId}`;
  const maskId = `mesh-fade-mask-${rootId}`;
  return `<svg id="${escapeXml(rootId)}" class="${escapeXml(svgClasses)}" data-map-id="${escapeXml(spec.id)}" data-theme="${escapeXml(theme)}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
  <style>
  ${css}
  </style>
  <defs>
    <radialGradient id="${vignetteId}" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#282828"/>
    </radialGradient>
    <mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">
      <rect x="0" y="0" width="${w}" height="${h}" fill="url(#${vignetteId})"/>
    </mask>
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="${w}" height="${h}" rx="10"/>
  <g id="layer-zones-${rootId}" class="rt-layer rt-layer-zones" data-layer="zones">
    ${zonesSvg}
  </g>
  <g id="layer-tullegrond-${rootId}" class="rt-layer rt-layer-tullegrond" data-layer="tullegrond" mask="url(#${maskId})">
    <path class="mesh-line" stroke-width="0.7" d="${meshD}"/>
    <g>${meshPins}</g>
  </g>
  <g id="layer-threads-${rootId}" class="rt-layer rt-layer-threads" data-layer="threads">
    ${threadsSvg}
  </g>
  <g id="layer-stations-${rootId}" class="rt-layer rt-layer-stations" data-layer="stations">
    ${stationsSvg}
  </g>
  <g id="layer-labels-${rootId}" class="rt-layer rt-layer-labels" data-layer="labels">
    ${labelsSvg}
  </g>
</svg>
`;
}
