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

export function renderThemeCss(tokens: Tokens, theme: ThemeMode, textScale = 1.0): string {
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

  const lines = [
    `.canvas-bg { fill: ${surf.bg}; }`,
    `.mesh-line { fill: none; stroke: ${surf.meshStroke}; stroke-opacity: ${surf.meshOpacity}; stroke-linecap: round; stroke-linejoin: round; }`,
    `.mesh-pin { fill: ${surf.meshStroke}; fill-opacity: ${surf.meshPinOpacity}; }`,
    `.zone-box { fill: ${surf.zoneFill}; stroke: ${surf.zoneFill}; stroke-opacity: ${surf.zoneBorderOpacity}; stroke-dasharray: 5 4; stroke-width: 1.15; stroke-linejoin: round; }`,
    `.zone-tag-halo { font-family: ${sansFont}; font-size: ${zoneFs}px; font-weight: 700; letter-spacing: 0.08em; fill: none; stroke: ${surf.halo}; stroke-width: ${zoneHalo}px; stroke-opacity: 0.72; stroke-linejoin: round; stroke-linecap: round; }`,
    `.zone-tag { font-family: ${sansFont}; font-size: ${zoneFs}px; font-weight: 700; letter-spacing: 0.08em; fill: ${surf.muted}; }`,
    `.node-hex { fill: ${surf.nodeFill}; stroke: ${surf.nodeRim}; stroke-width: 2.1; stroke-linejoin: round; }`,
    `.node-hex-deprecated { fill: ${surf.nodeFill}; stroke: ${deprecatedCol}; stroke-width: 2.1; stroke-dasharray: 4 3; stroke-linejoin: round; }`,
    `.node-hex-missing { fill: ${surf.nodeFill}; stroke: ${surf.missingRim}; stroke-width: 1.85; stroke-dasharray: 4 3; stroke-linejoin: round; }`,
    `.missing-q-bg { fill: ${surf.missingRim}; }`,
    `.missing-q-text { font-family: ${sansFont}; font-size: 8.5px; font-weight: 700; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `.hub-ring { fill: none; stroke: ${surf.nodeRim}; stroke-width: 1.1; stroke-opacity: 0.65; stroke-linejoin: round; }`,
    `.hub-pin { fill: ${surf.nodeRim}; fill-opacity: 0.75; }`,
    `.icon-stroke { fill: none; stroke: ${surf.nodeRim}; stroke-linecap: round; stroke-linejoin: round; }`,
    `.icon-fill { fill: ${surf.nodeRim}; }`,
    `.uri-label-halo { font-family: ${monoFont}; font-size: ${uriFs}px; font-weight: 600; fill: none; stroke: ${surf.halo}; stroke-width: ${uriHalo}px; stroke-linejoin: round; stroke-linecap: round; }`,
    `.uri-label { font-family: ${monoFont}; font-size: ${uriFs}px; font-weight: 600; fill: ${surf.ink}; }`,
    `.rel-label-halo { font-family: ${monoFont}; font-size: ${relFs}px; font-weight: 700; fill: none; stroke: ${surf.halo}; stroke-width: ${relHalo}px; stroke-linejoin: round; stroke-linecap: round; }`,
    `.rel-label { font-family: ${monoFont}; font-size: ${relFs}px; font-weight: 700; }`,
    `.pill-label-text { font-family: ${monoFont}; font-size: ${pillFs}px; font-weight: 700; }`,
    `.station-pill-rect { fill: ${surf.pillBg}; stroke: ${surf.ink}; stroke-width: 1.25; stroke-linejoin: round; }`,
    `.zone-split-badge-text { font-family: ${sansFont}; font-size: ${splitFs}px; font-weight: 700; letter-spacing: 0.04em; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `.zone-split-label-text { font-family: ${sansFont}; font-size: ${splitFs}px; font-weight: 600; text-anchor: middle; }`,
    `.node-badge-bg { fill: ${surf.ink}; }`,
    `.node-badge-text { font-family: ${monoFont}; font-size: 9px; font-weight: 700; fill: ${surf.nodeFill}; text-anchor: middle; }`,
    `.legend-title { font-family: ${sansFont}; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; fill: ${surf.ink}; }`,
    `.legend-text { font-family: ${sansFont}; font-size: 11px; font-weight: 600; fill: ${surf.ink}; }`,
    `.legend-sub { font-family: ${monoFont}; font-size: 9.5px; fill: ${surf.muted}; }`,
  ];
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
  colorHex: string,
  haloHex: string,
  scale: number,
  opacity = 1.0,
): string {
  const d = "M -4.2 -3.3 L 3.4 0 L -4.2 3.3 L -1.8 0 Z";
  const opAttr = opacity < 0.999 ? ` opacity="${fmt(opacity)}"` : "";
  return (
    `<g transform="translate(${fmt(cx)}, ${fmt(cy)}) rotate(${fmt(angleDeg)}) scale(${fmt(scale)})">` +
    `<path d="${d}" fill="${haloHex}" stroke="${haloHex}" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="${colorHex}"${opAttr}/>` +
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

function renderEdgePill(
  lbl: LabelLayout,
  famHex: string,
  surfPillBg: string,
  borderW: number,
  dasharray: string | null,
  opacity: number,
  extraAttrs = "",
): string {
  const [rx, ry, rw, rh] = lbl.pillRect!;
  const dashAttr = dasharray ? ` stroke-dasharray="${dasharray}"` : "";
  const opAttr = opacity < 0.999 ? ` opacity="${fmt(opacity)}"` : "";
  const textSvg = renderMultilines(
    lbl.text,
    lbl.x,
    lbl.y,
    "pill-label-text",
    lbl.anchor,
    famHex,
    lbl.transform,
    lbl.lineHeight,
  );
  return (
    `<g${extraAttrs}${opAttr}>` +
    `<rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" ` +
    `rx="${fmt(0.5 * rh)}" fill="${surfPillBg}" stroke="${famHex}" ` +
    `stroke-width="${fmt(borderW)}" stroke-linejoin="round"${dashAttr}/>` +
    `${textSvg}</g>`
  );
}

function renderZonesLayer(
  layout: ComputedLayout,
  tokens: Tokens,
  theme: ThemeMode,
  focusSets: FocusSets,
): string {
  const surf = tokens.surfaces[theme]!;
  const elems: string[] = [];
  for (const zl of layout.zones) {
    const zid = String(zl.spec.id ?? "");
    const zfam = zl.spec.family != null ? String(zl.spec.family) : null;
    const zstate = String(zl.spec.state ?? "normal");
    const dimmed = zstate === "dimmed" || (focusSets.active && !focusSets.zones.has(zid));
    const opAttr = dimmed ? ` opacity="${fmt(surf.dimmedOpacity)}"` : "";
    const famAttr = zfam ? ` data-family="${escapeXml(zfam)}"` : "";
    const gHead = `<g class="zone-group" data-zone-id="${escapeXml(zid)}"${famAttr} data-state="${escapeXml(zstate)}"${opAttr}>`;

    const shade = Number(zl.spec.shade ?? 0);
    let styleAttr: string;
    let cls: string;
    if (zfam && zfam in tokens.families) {
      const famHex = familyColor(tokens.families[zfam]!, theme);
      const zop = surf.zoneTintOpacities[shade % surf.zoneTintOpacities.length]!;
      styleAttr = `fill: ${famHex}; fill-opacity: ${zop}; stroke: ${famHex}; stroke-opacity: 0.72; stroke-width: 1.35; stroke-linejoin: round;`;
      cls = "zone-box-tinted";
    } else {
      const zop = surf.zoneOpacities[shade % surf.zoneOpacities.length]!;
      styleAttr = `fill-opacity: ${zop}`;
      cls = "zone-box";
    }

    const inner: string[] = [];
    if (zl.shape === "poly") {
      const ptsStr = zl.points.map(([px, py]) => `${fmt(px)},${fmt(py)}`).join(" ");
      inner.push(`<polygon class="${cls}" points="${ptsStr}" style="${styleAttr}"/>`);
    } else if (zl.bounds !== null) {
      const [zx, zy, zw, zh] = zl.bounds;
      inner.push(
        `<rect class="${cls}" x="${fmt(zx)}" y="${fmt(zy)}" width="${fmt(zw)}" height="${fmt(zh)}" rx="14" style="${styleAttr}"/>`,
      );
    }
    if (zl.label !== null && zl.label.style !== "split_pill") {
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
    const famHex = familyColor(tokens.families[th.family]!, theme);
    const stCfg = tokens.styles[th.style]!;
    const sw = stCfg.strokeWidth;
    const dash = stCfg.dasharray ? ` stroke-dasharray="${stCfg.dasharray}"` : "";
    const opAttr = stCfg.opacity < 0.999 ? ` stroke-opacity="${fmt(stCfg.opacity)}"` : "";
    const fillOpAttr = stCfg.opacity < 0.999 ? ` fill-opacity="${fmt(stCfg.opacity)}"` : "";

    const dimmed = th.state === "dimmed" || (focusSets.active && !focusSets.threads.has(th.index));
    const gOp = dimmed ? ` opacity="${fmt(surf.dimmedOpacity)}"` : "";
    const bAttr = tl.bundleId ? ` data-bundle-id="${escapeXml(tl.bundleId)}"` : "";
    const gHead =
      `<g class="thread-edge" data-edge-index="${th.index}" ` +
      `data-src="${escapeXml(th.src)}" data-tgt="${escapeXml(th.tgt)}" ` +
      `data-family="${escapeXml(th.family)}" data-style="${escapeXml(th.style)}" ` +
      `data-state="${escapeXml(th.state)}"${bAttr}${gOp}>`;

    const parts: string[] = [
      `<path d="${tl.pathD}" fill="none" stroke="${famHex}" stroke-width="${fmt(sw)}" stroke-linecap="round" stroke-linejoin="round"${dash}${opAttr}/>`,
    ];
    for (const ch of tl.chevrons) {
      parts.push(renderChevron(ch.cx, ch.cy, ch.angleDeg, famHex, haloHex, ch.scale, stCfg.opacity));
    }
    parts.push(
      `<circle cx="${fmt(tl.dockPt[0])}" cy="${fmt(tl.dockPt[1])}" r="${fmt(Math.max(2.1, sw * 0.92))}" fill="${famHex}"${fillOpAttr} stroke="${haloHex}" stroke-width="1.0"/>`,
    );
    groups.push(`${gHead}${parts.join("")}</g>`);
  }
  return groups.join("");
}

function resolveInfoPillColor(tone: string | null, tokens: Tokens, theme: ThemeMode): string {
  const surf = tokens.surfaces[theme]!;
  if (tone === "muted") return surf.missingRim;
  if (tone === "ink") return surf.ink;
  if (tone === "ok") return familyColor(tokens.families.identity!, theme);
  if (tone === "warn") return familyColor(tokens.families.structure!, theme);
  if (tone === "danger") return familyColor(tokens.families.deprecated!, theme);
  if (tone && tone in tokens.families) return familyColor(tokens.families[tone]!, theme);
  return surf.ink;
}

function renderInfoPillGlyph(icon: string, mx: number, my: number, fgHex: string): string {
  const key = icon.trim().toLowerCase();
  if (key === "check" || key === "✓") {
    return (
      `<g transform="translate(${fmt(mx)}, ${fmt(my)})">` +
      `<path d="M -2.7 0.2 L -0.7 2.3 L 2.9 -2.1" fill="none" stroke="${fgHex}" ` +
      `stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></g>`
    );
  }
  if (key === "x" || key === "×" || key === "error") {
    return (
      `<g transform="translate(${fmt(mx)}, ${fmt(my)})">` +
      `<path d="M -2.2 -2.2 L 2.2 2.2 M 2.2 -2.2 L -2.2 2.2" fill="none" stroke="${fgHex}" ` +
      `stroke-width="1.65" stroke-linecap="round"/></g>`
    );
  }
  if (key === "lock") {
    return (
      `<g transform="translate(${fmt(mx)}, ${fmt(my)})">` +
      `<path d="M -1.8 -0.4 V -1.7 A 1.8 1.8 0 0 1 1.8 -1.7 V -0.4" fill="none" stroke="${fgHex}" ` +
      `stroke-width="1.25" stroke-linecap="round"/>` +
      `<rect x="-2.6" y="-0.4" width="5.2" height="3.8" rx="0.9" fill="${fgHex}"/></g>`
    );
  }
  if (key === "clock") {
    return (
      `<g transform="translate(${fmt(mx)}, ${fmt(my)})">` +
      `<circle cx="0" cy="0" r="3.2" fill="none" stroke="${fgHex}" stroke-width="1.2"/>` +
      `<path d="M 0 -1.8 V 0.2 L 1.4 1.1" fill="none" stroke="${fgHex}" ` +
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
    `<text class="missing-q-text" x="${fmt(mx)}" y="${fmt(my)}" ` +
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
      const rad = sl.badgePos === "top" ? 4.0 : 7.0;
      parts.push(
        `<rect class="node-badge-bg" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(bw)}" height="${fmt(bh)}" rx="${fmt(rad)}"/>` +
          `<text class="node-badge-text" x="${fmt(bx)}" y="${fmt(by)}" dominant-baseline="central">${escapeXml(st.badge)}</text>`,
      );
    }

    if (sl.infoPillCenter !== null && sl.infoPillIcon !== null) {
      const [mx, my] = sl.infoPillCenter;
      const bgHex = resolveInfoPillColor(sl.infoPillTone, tokens, theme);
      const glyph = renderInfoPillGlyph(sl.infoPillIcon, mx, my, surf.nodeFill);
      parts.push(
        `<g class="station-info-pill" data-icon="${escapeXml(sl.infoPillIcon)}" ` +
          `data-tone="${escapeXml(sl.infoPillTone ?? "")}">` +
          `<circle cx="${fmt(mx)}" cy="${fmt(my)}" r="6.5" fill="${bgHex}"/>` +
          `${glyph}</g>`,
      );
    } else if (st.style === "missing" && sl.missingBadgeCenter !== null) {
      const [mx, my] = sl.missingBadgeCenter;
      parts.push(
        `<circle class="missing-q-bg" cx="${fmt(mx)}" cy="${fmt(my)}" r="6.2"/>` +
          `<text class="missing-q-text" x="${fmt(mx)}" y="${fmt(my)}" dominant-baseline="central">?</text>`,
      );
    }

    elems.push(
      `<g class="station-node" data-station-id="${escapeXml(st.id)}" ` +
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
  focusSets: FocusSets,
): string {
  const surf = tokens.surfaces[theme]!;
  const edgeLabels: string[] = [];

  for (const tl of layout.threads) {
    if (tl.label === null) continue;
    const th = tl.thread;
    const famHex = familyColor(tokens.families[th.family]!, theme);
    const stCfg = tokens.styles[th.style]!;
    const dimmed = th.state === "dimmed" || (focusSets.active && !focusSets.threads.has(th.index));
    const effOp = dimmed ? surf.dimmedOpacity : stCfg.labelOpacity;

    if (tl.label.style === "pill" && tl.label.pillRect !== null) {
      const attrs =
        ` class="edge-label-pill" data-edge-index="${th.index}" ` +
        `data-src="${escapeXml(th.src)}" data-tgt="${escapeXml(th.tgt)}" ` +
        `data-family="${escapeXml(th.family)}" data-state="${escapeXml(th.state)}"`;
      edgeLabels.push(
        renderEdgePill(tl.label, famHex, surf.pillBg, surf.pillBorderWidth, stCfg.dasharray, effOp, attrs),
      );
    } else {
      edgeLabels.push(
        renderMultilines(
          tl.label.text,
          tl.label.x,
          tl.label.y,
          "rel-label",
          tl.label.anchor,
          famHex,
          tl.label.transform,
          tl.label.lineHeight,
          "rel-label-halo",
          effOp,
        ),
      );
    }
  }

  const bundleLabelsSvg: string[] = [];
  for (const bl of layout.bundleLabels) {
    const famHex = familyColor(tokens.families[bl.family]!, theme);
    const stCfg = tokens.styles[bl.style]!;
    const dimmed = bl.state === "dimmed" || (focusSets.active && !focusSets.bundles.has(bl.id));
    const effOp = dimmed ? surf.dimmedOpacity : stCfg.labelOpacity;

    if (bl.label.style === "pill" && bl.label.pillRect !== null) {
      const attrs =
        ` class="bundle-label-pill" data-bundle-id="${escapeXml(bl.id)}" ` +
        `data-count="${bl.count}" data-family="${escapeXml(bl.family)}" ` +
        `data-state="${escapeXml(bl.state)}"`;
      bundleLabelsSvg.push(
        renderEdgePill(bl.label, famHex, surf.pillBg, surf.pillBorderWidth, stCfg.dasharray, effOp, attrs),
      );
    } else {
      bundleLabelsSvg.push(
        renderMultilines(
          bl.label.text,
          bl.label.x,
          bl.label.y,
          "rel-label",
          bl.label.anchor,
          famHex,
          bl.label.transform,
          bl.label.lineHeight,
          "rel-label-halo",
          effOp,
        ),
      );
    }
  }

  const nodeLabels: string[] = [];
  for (const sl of Object.values(layout.stations)) {
    if (sl.label === null) continue;
    const st = sl.station;
    const dimmed = st.state === "dimmed" || (focusSets.active && !focusSets.stations.has(st.id));
    let lblOp = 1.0;
    if (dimmed) lblOp = surf.dimmedOpacity;
    else if (st.style === "deprecated") lblOp = 0.72;
    else if (st.style === "missing") lblOp = 0.62;

    if (sl.label.style === "pill" && sl.label.pillRect !== null) {
      const [rx, ry, rw, rh] = sl.label.pillRect;
      const opAttr = lblOp < 0.999 ? ` opacity="${fmt(lblOp)}"` : "";
      nodeLabels.push(
        `<g class="station-label-pill" data-station-id="${escapeXml(st.id)}"${opAttr}>` +
          `<rect class="station-pill-rect" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/>` +
          renderMultilines(sl.label.text, sl.label.x, sl.label.y, "uri-label", sl.label.anchor, "", "", sl.label.lineHeight) +
          "</g>",
      );
    } else {
      nodeLabels.push(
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
        ),
      );
    }
  }

  const zoneSplitLabels: string[] = [];
  layout.zones.forEach((zl, idx) => {
    if (zl.label === null || zl.label.style !== "split_pill" || zl.label.pillRect === null) return;
    const zid = String(zl.spec.id ?? `z${idx}`);
    const zfam = zl.spec.family != null ? String(zl.spec.family) : null;
    const zstate = String(zl.spec.state ?? "normal");
    const dimmed = zstate === "dimmed" || (focusSets.active && !focusSets.zones.has(zid));
    const opAttr = dimmed ? ` opacity="${fmt(surf.dimmedOpacity)}"` : "";
    const accent = zfam && zfam in tokens.families ? familyColor(tokens.families[zfam]!, theme) : surf.ink;
    const [rx, ry, rw, rh] = zl.label.pillRect;
    const bw = zl.label.splitBadgeW;
    const clipId = `zone-split-clip-${idx}`;
    const badgeCx = rx + 0.5 * bw;
    const textCx = rx + bw + 0.5 * (rw - bw);
    const cy = ry + 0.5 * rh;
    zoneSplitLabels.push(
      `<g class="zone-split-pill" data-zone-id="${escapeXml(zid)}"${opAttr}>` +
        `<clipPath id="${clipId}"><rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5"/></clipPath>` +
        `<rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5" fill="${surf.pillBg}"/>` +
        `<g clip-path="url(#${clipId})"><rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(bw)}" height="${fmt(rh)}" fill="${accent}"/></g>` +
        `<rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" rx="5" fill="none" stroke="${accent}" stroke-width="1.25"/>` +
        `<text class="zone-split-badge-text" x="${fmt(badgeCx)}" y="${fmt(cy)}" dominant-baseline="central">${escapeXml(zl.label.badgeText ?? "")}</text>` +
        (zl.label.text
          ? `<text class="zone-split-label-text" x="${fmt(textCx)}" y="${fmt(cy)}" fill="${accent}" dominant-baseline="central">${escapeXml(zl.label.text)}</text>`
          : "") +
        "</g>",
    );
  });

  return edgeLabels.join("") + bundleLabelsSvg.join("") + nodeLabels.join("") + zoneSplitLabels.join("");
}

export function renderMapSvg(spec: MapSpec, options: RenderOptions = {}): string {
  const theme: ThemeMode = options.theme ?? "light";
  const baseTokens = options.tokens ?? DEFAULT_TOKENS;
  const effTokens = effectiveTokens(spec, baseTokens);
  const effIcons = options.icons ?? DEFAULT_ICONS;
  const computed = options.layout ?? computeLayout(spec, effTokens);
  const focusSets = resolveFocusSets(computed, options.focus);

  const css = renderThemeCss(effTokens, theme, computed.textScale);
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
  const labelsSvg = renderLabelsLayer(computed, effTokens, theme, focusSets);

  const w = computed.width;
  const h = computed.height;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
  <style>
  ${css}
  </style>
  <defs>
    <radialGradient id="mesh-vignette" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#282828"/>
    </radialGradient>
    <mask id="mesh-fade-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">
      <rect x="0" y="0" width="${w}" height="${h}" fill="url(#mesh-vignette)"/>
    </mask>
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="${w}" height="${h}" rx="10"/>
  <g id="layer-zones">
    ${zonesSvg}
  </g>
  <g id="layer-tullegrond" mask="url(#mesh-fade-mask)">
    <path class="mesh-line" stroke-width="0.7" d="${meshD}"/>
    <g>${meshPins}</g>
  </g>
  <g id="layer-threads">
    ${threadsSvg}
  </g>
  <g id="layer-stations">
    ${stationsSvg}
  </g>
  <g id="layer-labels">
    ${labelsSvg}
  </g>
</svg>
`;
}
