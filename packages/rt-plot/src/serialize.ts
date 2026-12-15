import { stringify } from "yaml";
import type { CustomFamilyInput, MapSpec, Station, Thread, Zone } from "./types.js";

const ANCHOR_TO_ALIGN: Record<string, string> = {
  start: "left",
  middle: "center",
  end: "right",
};

function numOrInt(val: number): number {
  return Math.abs(val - Math.round(val)) < 1e-9 ? Math.round(val) : val;
}

function serializeClasses(classes: string[]): string | string[] | null {
  if (classes.length === 0) return null;
  return classes.length === 1 ? classes[0]! : [...classes];
}

function serializeLayout(spec: MapSpec): Record<string, unknown> | null {
  const lay = spec.layout;
  const out: Record<string, unknown> = {};
  if (Math.abs(lay.spacing - 1.0) > 1e-9) out.spacing = lay.spacing;
  if (Math.abs(lay.textScale - 1.0) > 1e-9) out.text_scale = lay.textScale;
  const m = lay.margin;
  if (new Set(m.map(String)).size === 1) {
    if (m[0] !== "38px") out.margin = m[0];
  } else {
    out.margin = { top: m[0], right: m[1], bottom: m[2], left: m[3] };
  }
  const lblOut: Record<string, unknown> = {};
  if (lay.labelStyle !== "pill") lblOut.style = lay.labelStyle;
  if (lay.labelRotate !== true) lblOut.rotate = lay.labelRotate;
  if (lay.bundleLabels !== "false") lblOut.bundle = lay.bundleLabels;
  if (Object.keys(lblOut).length > 0) out.label = lblOut;
  return Object.keys(out).length > 0 ? out : null;
}

function serializeStation(st: Station): Record<string, unknown> {
  let typeStr = st.nodeType;
  if (st.style === "hub") typeStr += "+";
  else if (st.style === "deprecated") typeStr += "-";
  else if (st.style === "missing") typeStr += "?";

  const out: Record<string, unknown> = {
    at: [numOrInt(st.col), numOrInt(st.row)],
    type: typeStr,
  };
  if (st.htmlId) out.id = st.htmlId;
  const clsVal = serializeClasses(st.cssClasses);
  if (clsVal !== null) out.class = clsVal;
  if (st.state !== "normal") out.state = st.state;
  if (st.badge !== null) {
    out.badge =
      st.badgePos === "NE" && !st.badgePosExplicit ? st.badge : { text: st.badge, pos: st.badgePos };
  }
  if (st.indicator === false) {
    out.indicator = false;
  } else if (st.indicator !== null) {
    if (st.indicator.tone === null && st.indicator.pos === "NE") {
      out.indicator = st.indicator.icon;
    } else {
      const indD: Record<string, unknown> = { icon: st.indicator.icon };
      if (st.indicator.tone !== null) indD.tone = st.indicator.tone;
      if (st.indicator.pos !== "NE") indD.pos = st.indicator.pos;
      out.indicator = indD;
    }
  }

  if (st.label) {
    const isSimple =
      st.labelPos === "N" &&
      st.labelOffsetXY === null &&
      st.labelNudge[0] === "0px" &&
      st.labelNudge[1] === "0px" &&
      st.labelAnchor === null &&
      st.labelStyle === "normal" &&
      st.labelMaxChars === null;
    if (isSimple) {
      out.label = st.label;
    } else {
      const lbl: Record<string, unknown> = { text: st.label };
      if (st.labelOffsetXY !== null) {
        lbl.pos = [...st.labelOffsetXY];
      } else if (st.labelNudge[0] !== "0px" || st.labelNudge[1] !== "0px") {
        lbl.pos = [st.labelPos ?? "N", st.labelNudge[0], st.labelNudge[1]];
      } else if (st.labelPos && st.labelPos !== "N") {
        lbl.pos = st.labelPos;
      }
      if (st.labelAnchor && st.labelAnchor in ANCHOR_TO_ALIGN) {
        lbl.align = ANCHOR_TO_ALIGN[st.labelAnchor];
      }
      if (st.labelStyle !== "normal") lbl.style = st.labelStyle;
      if (st.labelMaxChars !== null) lbl.max_chars = st.labelMaxChars;
      out.label = lbl;
    }
  }
  return out;
}

function serializeZone(zn: Zone): Record<string, unknown> {
  const raw = zn.raw;
  const out: Record<string, unknown> = {};
  if (zn.htmlId) out.id = zn.htmlId;
  const clsVal = serializeClasses(zn.cssClasses);
  if (clsVal !== null) out.class = clsVal;
  for (const key of ["shape", "nodes", "cells", "center", "radius", "pad", "expand", "shade", "family"] as const) {
    if (key in raw && raw[key] !== undefined) {
      out[key] = raw[key];
    }
  }
  if ("state" in raw && raw.state !== "normal") out.state = raw.state;

  const zlabel = raw.label ?? "";
  if (zlabel || raw.label_badge) {
    const lbl: Record<string, unknown> = { text: String(zlabel) };
    if ("label_badge" in raw) lbl.badge = raw.label_badge;
    if ("label_style" in raw) lbl.style = raw.label_style;
    if ("label_edge" in raw) lbl.edge = raw.label_edge;
    if ("label_side" in raw) lbl.side = raw.label_side;
    if ("label_pos" in raw) lbl.pos = raw.label_pos;
    if ("label_t" in raw) lbl.at = raw.label_t;
    if ("label_offset" in raw) lbl.offset = raw.label_offset;
    if ("label_rotate" in raw && raw.label_rotate !== true) lbl.rotate = raw.label_rotate;
    if (typeof raw.label_anchor === "string" && raw.label_anchor in ANCHOR_TO_ALIGN) {
      lbl.align = ANCHOR_TO_ALIGN[raw.label_anchor];
    }
    out.label = lbl;
  }
  return out;
}

function serializeThread(th: Thread, layoutLabelStyle: string, layoutLabelRotate: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = { type: th.rawType };
  if (th.htmlId) out.id = th.htmlId;
  const clsVal = serializeClasses(th.cssClasses);
  if (clsVal !== null) out.class = clsVal;
  if (th.params !== null) out.params = th.params;
  if (th.state !== "normal") out.state = th.state;
  if (th.rawRoute.length > 0) {
    out.route = th.rawRoute.map((s) => (Array.isArray(s) ? [...s] : s));
  } else if (th.route.length > 0) {
    out.route = th.route.map(([c, r]) => [numOrInt(c), numOrInt(r)]);
  }

  const resolvedEnd = th.laneEnd === null ? th.lane : th.laneEnd;
  if (Math.abs(th.lane) > 1e-6 || Math.abs(resolvedEnd) > 1e-6) {
    if (Math.abs(th.lane - resolvedEnd) < 1e-6) {
      out.lane = th.lane;
    } else {
      out.lane = { "at-start": th.lane, "at-end": resolvedEnd };
    }
  }

  if (th.label === "") {
    out.label = false;
  } else {
    const lbl: Record<string, unknown> = { text: th.label };
    if (th.labelSeg !== null && !th.rawRoute.includes("$")) lbl.seg = th.labelSeg;
    if (Math.abs(th.labelAt - 0.5) > 1e-6) lbl.at = th.labelAt;
    if (th.labelSide !== "top") lbl.side = th.labelSide;
    const defaultOff = th.labelStyle === "pill" ? "0px" : "12.5px";
    if (th.labelOffset !== defaultOff) lbl.offset = th.labelOffset;
    if (th.labelRotate !== layoutLabelRotate) lbl.rotate = th.labelRotate;
    if (th.labelAnchor && th.labelAnchor in ANCHOR_TO_ALIGN) {
      lbl.align = ANCHOR_TO_ALIGN[th.labelAnchor];
    }
    if (Math.abs(th.labelDx) > 1e-6) lbl.dx = th.labelDx;
    if (Math.abs(th.labelDy) > 1e-6) lbl.dy = th.labelDy;
    if (th.labelStyle !== layoutLabelStyle) lbl.style = th.labelStyle;
    if (th.labelBundle === null) lbl.bundle = false;
    else if (th.labelBundle !== "auto") lbl.bundle = th.labelBundle;
    if (th.labelCount !== null) lbl.count = th.labelCount;
    out.label = lbl;
  }
  return out;
}

function serializeFamily(fam: CustomFamilyInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (fam.label !== undefined) out.label = fam.label;
  const typesVal = fam.types ?? fam.relations;
  if (typesVal !== undefined) out.types = [...typesVal];
  out.light = fam.light;
  out.dark = fam.dark;
  return out;
}

export function mapSpecToObject(spec: MapSpec): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    schema: spec.schema,
    id: spec.id,
    title: spec.title,
  };
  const clsVal = serializeClasses(spec.cssClasses);
  if (clsVal !== null) doc.class = clsVal;
  const lay = serializeLayout(spec);
  if (lay !== null) doc.layout = lay;
  if (Object.keys(spec.customFamilies).length > 0 || spec.themeCss) {
    const themeOut: Record<string, unknown> = {};
    if (Object.keys(spec.customFamilies).length > 0) {
      const fams: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(spec.customFamilies)) {
        fams[k] = serializeFamily(v);
      }
      themeOut.families = fams;
    }
    if (spec.themeCss) themeOut.css = spec.themeCss;
    doc.theme = themeOut;
  }
  if (Object.keys(spec.anchors).length > 0) {
    const aOut: Record<string, unknown> = {};
    for (const [aid, anc] of Object.entries(spec.anchors)) {
      aOut[aid] = anc.raw !== undefined ? anc.raw : [numOrInt(anc.col), numOrInt(anc.row)];
    }
    doc.anchors = aOut;
  }
  if (Object.keys(spec.bundles).length > 0) {
    const bOut: Record<string, unknown> = {};
    for (const [bid, b] of Object.entries(spec.bundles)) {
      const bd: Record<string, unknown> = {};
      if (b.htmlId) bd.id = b.htmlId;
      const bCls = serializeClasses(b.cssClasses);
      if (bCls !== null) bd.class = bCls;
      if (b.text != null) bd.text = b.text;
      if (b.at != null) bd.at = b.at;
      if (b.side != null) bd.side = b.side;
      if (b.offset != null) bd.offset = b.offset;
      if (b.rotate != null) bd.rotate = b.rotate;
      if (b.style != null) bd.style = b.style;
      if (b.count != null) bd.count = b.count;
      if (Math.abs(b.dx) > 1e-6) bd.dx = b.dx;
      if (Math.abs(b.dy) > 1e-6) bd.dy = b.dy;
      bOut[bid] = bd;
    }
    doc.bundles = bOut;
  }
  if (spec.zones.length > 0) {
    const zOut: Record<string, unknown> = {};
    for (const zn of spec.zones) zOut[zn.id] = serializeZone(zn);
    doc.zones = zOut;
  }
  const nOut: Record<string, unknown> = {};
  for (const [nid, st] of Object.entries(spec.stations)) {
    nOut[nid] = serializeStation(st);
  }
  doc.nodes = nOut;

  const eOut: Record<string, unknown> = {};
  for (const th of spec.threads) {
    const key = `${th.src}->${th.tgt}`;
    const ed = serializeThread(th, spec.layout.labelStyle, spec.layout.labelRotate);
    if (key in eOut) {
      const existing = eOut[key];
      if (Array.isArray(existing)) existing.push(ed);
      else eOut[key] = [existing, ed];
    } else {
      eOut[key] = ed;
    }
  }
  doc.edges = eOut;
  return doc;
}

export function serializeMapYaml(spec: MapSpec): string {
  return stringify(mapSpecToObject(spec), { lineWidth: 120 });
}
