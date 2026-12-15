import { DEFAULT_ICONS } from "./icons.js";
import { fmt, pointyHexVertices } from "./lattice.js";
import { buildBackdropMesh, renderChevron, renderThemeCss } from "./renderSvg.js";
import { DEFAULT_TOKENS, familyColor } from "./tokens.js";
import type { ThemeMode, Tokens } from "./types.js";

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

function wrapTokens(text: string, maxChars = 41): string[] {
  const parts = text.split(",").map((p) => p.trim());
  const lines: string[] = [];
  let cur = "";
  parts.forEach((part, idx) => {
    const suffix = idx < parts.length - 1 ? "," : "";
    const token = part + suffix;
    if (!cur) cur = token;
    else if (cur.length + 1 + token.length <= maxChars) cur += ` ${token}`;
    else {
      lines.push(cur);
      cur = token;
    }
  });
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : [text];
}

export function renderLegendSvg(
  tokens: Tokens = DEFAULT_TOKENS,
  theme: ThemeMode = "light",
  icons: Record<string, string> = DEFAULT_ICONS,
): string {
  const gridR = tokens.grid.r;
  const hubR = tokens.grid.hubR;
  const hubOuterR = tokens.grid.hubOuterR;
  const width = 1010;
  const height = 612;

  const [meshD, meshPins] = buildBackdropMesh(width, height, 30.0, 30.0, gridR);
  const surf = tokens.surfaces[theme]!;
  const haloHex = surf.halo;
  const inkHex = surf.ink;

  const famElems: string[] = [];
  let yCursor = 70.0;
  for (const [famKey, fam] of Object.entries(tokens.families)) {
    const famHex = familyColor(fam, theme);
    const stName = famKey === "transport" || famKey === "deprecated" ? famKey : "declared";
    const st = tokens.styles[stName]!;
    const dash = st.dasharray ? ` stroke-dasharray="${st.dasharray}"` : "";
    const opAttr = st.opacity < 0.999 ? ` stroke-opacity="${fmt(st.opacity)}"` : "";
    const fillOpAttr = st.opacity < 0.999 ? ` fill-opacity="${fmt(st.opacity)}"` : "";
    const x0 = 36.0;
    const x1 = 146.0;
    famElems.push(
      `<line x1="${fmt(x0)}" y1="${fmt(yCursor)}" x2="${fmt(x1)}" y2="${fmt(yCursor)}" ` +
        `stroke="${famHex}" stroke-width="${fmt(st.strokeWidth)}" stroke-linecap="round"${dash}${opAttr}/>`,
    );
    famElems.push(renderChevron(0.5 * (x0 + x1) - 18.0, yCursor, 0.0, famHex, haloHex, st.chevronScale, st.opacity));
    famElems.push(renderChevron(0.5 * (x0 + x1) + 18.0, yCursor, 0.0, famHex, haloHex, st.chevronScale, st.opacity));
    famElems.push(`<circle cx="${fmt(x1)}" cy="${fmt(yCursor)}" r="2.5" fill="${famHex}"${fillOpAttr}/>`);

    const relLines = wrapTokens(fam.relations.join(", "), 41);
    const titleY = yCursor - (relLines.length > 1 ? 8.0 : 6.0);
    famElems.push(
      `<text class="legend-text" x="162" y="${fmt(titleY)}" dominant-baseline="central">${escapeXml(fam.label)}</text>`,
    );
    relLines.forEach((rline, li) => {
      const ry = yCursor + (relLines.length > 1 ? 6.0 : 8.0) + li * 11.5;
      famElems.push(
        `<text class="legend-sub" x="162" y="${fmt(ry)}" dominant-baseline="central">${escapeXml(rline)}</text>`,
      );
    });
    yCursor += relLines.length > 1 ? 46.0 : 41.0;
  }

  const statusY = 496.0;
  famElems.push('<text class="legend-title" x="36" y="474">LINE SEMANTICS &amp; ZONES</text>');
  (
    [
      ["declared", "Explicit link (solid)"],
      ["inferred", "Inferred / composed (dashed, muted)"],
      ["transport", "HTTP redirect / crawl (dotted)"],
    ] as const
  ).forEach(([stKey, stLabel], idx) => {
    const sy = statusY + idx * 22.0;
    const st = tokens.styles[stKey]!;
    const dash = st.dasharray ? ` stroke-dasharray="${st.dasharray}"` : "";
    const opAttr = st.opacity < 0.999 ? ` stroke-opacity="${fmt(st.opacity)}"` : "";
    famElems.push(
      `<line x1="36" y1="${fmt(sy)}" x2="110" y2="${fmt(sy)}" stroke="${inkHex}" ` +
        `stroke-width="${fmt(st.strokeWidth)}" stroke-linecap="round"${dash}${opAttr}/>`,
    );
    famElems.push(
      `<text class="legend-sub" x="122" y="${fmt(sy)}" dominant-baseline="central">${escapeXml(stLabel)}</text>`,
    );
  });

  const zy = statusY + 3 * 22.0 + 4.0;
  const zOp = surf.zoneOpacities[0]!;
  const outerPts = pointyHexVertices(73.0, zy, 12.5);
  const innerPts = pointyHexVertices(73.0, zy, 7.5);
  famElems.push(
    `<polygon class="zone-box" points="${outerPts.map(([px, py]) => `${fmt(px)},${fmt(py)}`).join(" ")}" style="fill-opacity: ${zOp}"/>`,
  );
  famElems.push(
    `<polygon class="zone-box" points="${innerPts.map(([px, py]) => `${fmt(px)},${fmt(py)}`).join(" ")}" style="fill-opacity: ${zOp}"/>`,
  );
  famElems.push(
    `<text class="legend-sub" x="122" y="${fmt(zy)}" dominant-baseline="central">Honeycomb zone (nested = cumulative)</text>`,
  );

  const iconElems: string[] = [];
  Object.entries(tokens.nodeTypes).forEach(([ntype, meta], idx) => {
    const colI = Math.floor(idx / 7);
    const rowI = idx % 7;
    const cx = 492.0 + colI * 258.0;
    const cy = 84.0 + rowI * 60.0;
    const verts = pointyHexVertices(cx, cy, 16.5);
    iconElems.push(
      `<polygon class="node-hex" points="${verts.map(([vx, vy]) => `${fmt(vx)},${fmt(vy)}`).join(" ")}"/>`,
    );
    iconElems.push(`<g transform="translate(${fmt(cx)}, ${fmt(cy)}) scale(0.92)">${icons[ntype] ?? ""}</g>`);
    iconElems.push(
      `<text class="legend-text" x="${fmt(cx + 26)}" y="${fmt(cy - 6)}" dominant-baseline="central">${escapeXml(meta.label)}</text>`,
    );
    iconElems.push(
      `<text class="legend-sub" x="${fmt(cx + 26)}" y="${fmt(cy + 8)}" dominant-baseline="central">${escapeXml(ntype)}</text>`,
    );
  });

  iconElems.push('<text class="legend-title" x="476" y="484">STATION MODIFIERS (type+ / type- / type?)</text>');

  const hx = 497.0;
  const hy = 520.0;
  const outerVerts = pointyHexVertices(hx, hy, hubOuterR * 0.85);
  const innerVerts = pointyHexVertices(hx, hy, hubR * 0.8);
  iconElems.push(
    `<polygon class="hub-ring" points="${outerVerts.map(([vx, vy]) => `${fmt(vx)},${fmt(vy)}`).join(" ")}"/>`,
  );
  for (const [vx, vy] of outerVerts) {
    iconElems.push(`<circle class="hub-pin" cx="${fmt(vx)}" cy="${fmt(vy)}" r="1.35"/>`);
  }
  iconElems.push(
    `<polygon class="node-hex" points="${innerVerts.map(([vx, vy]) => `${fmt(vx)},${fmt(vy)}`).join(" ")}"/>`,
  );
  iconElems.push(`<g transform="translate(${fmt(hx)}, ${fmt(hy)}) scale(0.88)">${icons.concept ?? ""}</g>`);
  iconElems.push(
    `<text class="legend-text" x="${fmt(hx + 30)}" y="${fmt(hy - 6)}" dominant-baseline="central">Interchange Hub (type+)</text>`,
  );
  iconElems.push(
    `<text class="legend-sub" x="${fmt(hx + 30)}" y="${fmt(hy + 9)}" dominant-baseline="central">Double lace rim (anchor)</text>`,
  );

  const dxDep = 750.0;
  const dyDep = 520.0;
  const depVerts = pointyHexVertices(dxDep, dyDep, 15.5);
  iconElems.push(
    `<polygon class="node-hex-deprecated" points="${depVerts.map(([vx, vy]) => `${fmt(vx)},${fmt(vy)}`).join(" ")}"/>`,
  );
  iconElems.push(
    `<g transform="translate(${fmt(dxDep)}, ${fmt(dyDep)}) scale(0.88)" opacity="0.46">${icons.representation ?? ""}</g>`,
  );
  iconElems.push(
    `<text class="legend-text" x="${fmt(dxDep + 25)}" y="${fmt(dyDep - 6)}" dominant-baseline="central">Deprecated (type-)</text>`,
  );
  iconElems.push(
    `<text class="legend-sub" x="${fmt(dxDep + 25)}" y="${fmt(dyDep + 9)}" dominant-baseline="central">Dashed crimson + muted</text>`,
  );

  const mxPos = 497.0;
  const myPos = 566.0;
  const missVerts = pointyHexVertices(mxPos, myPos, 15.5);
  iconElems.push(
    `<polygon class="node-hex-missing" points="${missVerts.map(([vx, vy]) => `${fmt(vx)},${fmt(vy)}`).join(" ")}"/>`,
  );
  iconElems.push(
    `<g transform="translate(${fmt(mxPos)}, ${fmt(myPos)}) scale(0.88)" opacity="0.42">${icons.pid ?? ""}</g>`,
  );
  const qx = mxPos + 11.5;
  const qy = myPos - 11.5;
  iconElems.push(`<circle class="missing-q-bg" cx="${fmt(qx)}" cy="${fmt(qy)}" r="5.5"/>`);
  iconElems.push(`<text class="missing-q-text" x="${fmt(qx)}" y="${fmt(qy)}" dominant-baseline="central">?</text>`);
  iconElems.push(
    `<text class="legend-text" x="${fmt(mxPos + 30)}" y="${fmt(myPos - 6)}" dominant-baseline="central">Missing / Expected (type?)</text>`,
  );
  iconElems.push(
    `<text class="legend-sub" x="${fmt(mxPos + 30)}" y="${fmt(myPos + 9)}" dominant-baseline="central">Dashed muted rim + ? corner badge</text>`,
  );

  const rootId = `rt-plot-legend-${theme}`;
  const css = renderThemeCss(tokens, theme, 1.0, rootId);
  const vignetteId = `mesh-vignette-${rootId}`;
  const maskId = `mesh-fade-mask-${rootId}`;
  return `<svg id="${rootId}" class="rt-plot rt-plot-legend" data-theme="${theme}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
  <style>
  ${css}
  </style>
  <defs>
    <radialGradient id="${vignetteId}" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#282828"/>
    </radialGradient>
    <mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">
      <rect x="0" y="0" width="${width}" height="${height}" fill="url(#${vignetteId})"/>
    </mask>
  </defs>
  <rect class="canvas-bg" x="0" y="0" width="${width}" height="${height}" rx="10"/>
  <g mask="url(#${maskId})">
    <path class="mesh-line" stroke-width="0.7" d="${meshD}"/>
    <g>${meshPins}</g>
  </g>
  <rect class="zone-box" x="18" y="18" width="424" height="576" rx="14" style="fill-opacity: 0.025"/>
  <rect class="zone-box" x="458" y="18" width="534" height="576" rx="14" style="fill-opacity: 0.025"/>
  <text class="legend-title" x="36" y="42">SEMANTIC LINK FAMILIES (TRANSIT LINES)</text>
  <text class="legend-title" x="476" y="42">HEXAGONAL STATION SYMBOLOGY (13 RESOURCE TYPES)</text>
  <g>${famElems.join("")}</g>
  <g>${iconElems.join("")}</g>
</svg>
`;
}
