import { DEFAULT_TOKENS_RAW } from "./generated/tokens.js";
import type {
  GridSpec,
  LineStyle,
  LinkFamily,
  NodeStyleSpec,
  NodeTypeSpec,
  SurfacePalette,
  ThemeMode,
  TokenOverrides,
  Tokens,
} from "./types.js";

export function parseTokens(raw: Record<string, unknown>): Tokens {
  const g = raw.grid as Record<string, number>;
  const grid: GridSpec = {
    r: Number(g.r),
    nodeR: Number(g.node_r),
    hubR: Number(g.hub_r),
    hubOuterR: Number(g.hub_outer_r),
    laneStep: Number(g.lane_step),
    filletR: Number(g.fillet_r),
    chevronStep: Number(g.chevron_step),
  };

  const surfaces: Record<string, SurfacePalette> = {};
  for (const [theme, sObj] of Object.entries(raw.surfaces as Record<string, Record<string, unknown>>)) {
    surfaces[theme] = {
      bg: String(sObj.bg),
      cardBg: String(sObj.card_bg),
      ink: String(sObj.ink),
      muted: String(sObj.muted),
      meshStroke: String(sObj.mesh_stroke),
      meshOpacity: Number(sObj.mesh_opacity),
      meshPinOpacity: Number(sObj.mesh_pin_opacity),
      nodeFill: String(sObj.node_fill),
      nodeRim: String(sObj.node_rim),
      zoneFill: String(sObj.zone_fill),
      zoneOpacities: (sObj.zone_opacities as number[]).map(Number),
      zoneBorderOpacity: Number(sObj.zone_border_opacity),
      halo: String(sObj.halo),
      pillBg: String(sObj.pill_bg ?? sObj.bg),
      pillBorderWidth: Number(sObj.pill_border_width ?? 1.35),
      missingRim: String(sObj.missing_rim ?? (theme === "light" ? "#7d8b9e" : "#7386a1")),
      dimmedOpacity: Number(sObj.dimmed_opacity ?? 0.22),
      zoneTintOpacities: (
        (sObj.zone_tint_opacities as number[] | undefined) ??
        (theme === "light" ? [0.08, 0.14, 0.21] : [0.12, 0.19, 0.27])
      ).map(Number),
    };
  }

  const styles: Record<string, LineStyle> = {};
  for (const [stKey, stObj] of Object.entries(raw.styles as Record<string, Record<string, unknown>>)) {
    styles[stKey] = {
      label: String(stObj.label),
      strokeWidth: Number(stObj.stroke_width),
      dasharray: stObj.dasharray != null ? String(stObj.dasharray) : null,
      chevronScale: Number(stObj.chevron_scale),
      opacity: Number(stObj.opacity ?? 1.0),
      labelOpacity: Number(stObj.label_opacity ?? 1.0),
    };
  }

  const families: Record<string, LinkFamily> = {};
  for (const [famKey, famObj] of Object.entries(raw.families as Record<string, Record<string, unknown>>)) {
    const rawRels = (famObj.types ?? famObj.relations ?? []) as string[];
    families[famKey] = {
      key: famKey,
      label: String(famObj.label),
      relations: rawRels.map(String),
      light: String(famObj.light),
      dark: String(famObj.dark),
    };
  }

  const rawTypes = (raw.node_types ?? raw.node_kinds ?? {}) as Record<string, Record<string, unknown>>;
  const nodeTypes: Record<string, NodeTypeSpec> = {};
  for (const [ntKey, ntObj] of Object.entries(rawTypes)) {
    nodeTypes[ntKey] = {
      key: ntKey,
      label: String(ntObj.label),
      description: String(ntObj.description),
    };
  }

  const nodeStyles: Record<string, NodeStyleSpec> = {};
  for (const [nsKey, nsObj] of Object.entries((raw.node_styles ?? {}) as Record<string, Record<string, unknown>>)) {
    nodeStyles[nsKey] = {
      key: nsKey,
      label: String(nsObj.label),
      description: String(nsObj.description),
    };
  }

  return {
    version: String(raw.version),
    grid,
    surfaces,
    styles,
    families,
    nodeTypes,
    nodeStyles,
  };
}

export const DEFAULT_TOKENS: Tokens = parseTokens(DEFAULT_TOKENS_RAW as unknown as Record<string, unknown>);

export function familyColor(family: LinkFamily, theme: ThemeMode): string {
  return theme === "dark" ? family.dark : family.light;
}

export function resolveFamily(tokens: Tokens, rel: string): string {
  const clean = rel.split(";")[0]?.replace(/rel=/g, "").trim() ?? "";
  for (const [famKey, fam] of Object.entries(tokens.families)) {
    if (fam.relations.includes(clean)) {
      return famKey;
    }
  }
  if (rel in tokens.families) {
    return rel;
  }
  throw new Error(
    `Cannot resolve link family for rel=${JSON.stringify(rel)}. Specify a registered relation from tokens.json or set \`family\` explicitly.`,
  );
}

export function defaultStyleForFamily(family: string): string {
  if (family === "transport") return "transport";
  if (family === "deprecated") return "deprecated";
  return "declared";
}

export function mergeTokens(base: Tokens, overrides?: TokenOverrides | null): Tokens {
  if (!overrides) return base;

  const grid: GridSpec = overrides.grid ? { ...base.grid, ...overrides.grid } : base.grid;

  const surfaces: Record<string, SurfacePalette> = { ...base.surfaces };
  if (overrides.surfaces) {
    for (const [theme, ov] of Object.entries(overrides.surfaces)) {
      const b = surfaces[theme];
      if (b) {
        surfaces[theme] = { ...b, ...ov };
      }
    }
  }

  const styles: Record<string, LineStyle> = { ...base.styles };
  if (overrides.styles) {
    for (const [k, ov] of Object.entries(overrides.styles)) {
      const b = styles[k];
      styles[k] = {
        label: ov.label ?? b?.label ?? k,
        strokeWidth: ov.strokeWidth ?? b?.strokeWidth ?? 2.5,
        dasharray: ov.dasharray !== undefined ? ov.dasharray : (b?.dasharray ?? null),
        chevronScale: ov.chevronScale ?? b?.chevronScale ?? 1.0,
        opacity: ov.opacity ?? b?.opacity ?? 1.0,
        labelOpacity: ov.labelOpacity ?? b?.labelOpacity ?? 1.0,
      };
    }
  }

  const families: Record<string, LinkFamily> = { ...base.families };
  if (overrides.families) {
    for (const [k, ov] of Object.entries(overrides.families)) {
      const b = families[k];
      const rawRels = ov.types ?? ov.relations;
      families[k] = {
        key: k,
        label: ov.label ?? b?.label ?? k,
        relations: rawRels ? rawRels.map(String) : (b?.relations ?? []),
        light: ov.light ?? b?.light ?? "#1c4ed8",
        dark: ov.dark ?? b?.dark ?? "#729eff",
      };
    }
  }

  const nodeTypes: Record<string, NodeTypeSpec> = { ...base.nodeTypes };
  const ntOv = overrides.nodeTypes ?? overrides.node_types;
  if (ntOv) {
    for (const [k, ov] of Object.entries(ntOv)) {
      const b = nodeTypes[k];
      nodeTypes[k] = {
        key: k,
        label: ov.label ?? b?.label ?? k,
        description: ov.description ?? b?.description ?? "",
      };
    }
  }

  const nodeStyles: Record<string, NodeStyleSpec> = { ...base.nodeStyles };
  const nsOv = overrides.nodeStyles ?? overrides.node_styles;
  if (nsOv) {
    for (const [k, ov] of Object.entries(nsOv)) {
      const b = nodeStyles[k];
      nodeStyles[k] = {
        key: k,
        label: ov.label ?? b?.label ?? k,
        description: ov.description ?? b?.description ?? "",
      };
    }
  }

  return {
    version: overrides.version ?? base.version,
    grid,
    surfaces,
    styles,
    families,
    nodeTypes,
    nodeStyles,
  };
}
