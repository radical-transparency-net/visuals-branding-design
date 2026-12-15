import {
  DEFAULT_TOKENS,
  type BundleOverride,
  type ComputedLayout,
  type FocusFilter,
  type MapSpec,
  type Point,
  type Station,
  type ThemeMode,
} from "@radical-transparency/rt-plot";
import { updateEdge, type ZoneMoveSnapshot } from "../../core/mutations.js";
import type { RectCompassPos } from "../../core/zoneLabelMath.js";
import type { Selection, ToolMode, ZoneDrawShape } from "../../types/selection.js";

export interface CommitOptions {
  coalesceKey?: string;
}

export interface InteractiveCanvasProps {
  spec: MapSpec;
  layout: ComputedLayout;
  svgMarkup: string;
  theme: ThemeMode;
  tool: ToolMode;
  onChangeTool: (t: ToolMode) => void;
  addStationType: string;
  onChangeAddStationType: (nt: string) => void;
  zoneDrawShape: ZoneDrawShape;
  onChangeZoneDrawShape: (shape: ZoneDrawShape) => void;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  focusFilter: FocusFilter | undefined;
  onChangeFocus: (f: FocusFilter | undefined) => void;
  onPreviewSpec: (spec: MapSpec) => void;
  onCommitSpec: (spec: MapSpec, opts?: CommitOptions) => void;
  onWrapSelectionInZone: (ids: string[]) => void;
  onAnnounce?: (msg: string) => void;
}

export type DragState =
  | null
  | { kind: "pan"; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
  | { kind: "station"; id: string; startCol: number; startRow: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "anchor"; id: string; startCol: number; startRow: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "waypoint"; edgeIndex: number; wpIndex: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "rect_corner"; zoneId: string; corner: "nw" | "se"; cells: [number, number, number, number]; moved: boolean }
  | { kind: "draw_zone"; startCol: number; startRow: number; curCol: number; curRow: number }
  | {
      kind: "zone";
      zoneId: string;
      baseSpec: MapSpec;
      snapshot: ZoneMoveSnapshot;
      startCol: number;
      startRow: number;
      curCol: number;
      curRow: number;
      moved: boolean;
    }
  | {
      kind: "zone_label";
      zoneId: string;
      moved: boolean;
      activeGhostKey?: string;
      guideFrom?: Point;
      guideTo?: Point;
      readout?: string;
      lastPatch?: Record<string, unknown>;
    }
  | {
      kind: "station_label";
      stationId: string;
      moved: boolean;
      activeGhostKey?: string;
      guideFrom?: Point;
      guideTo?: Point;
      readout?: string;
      lastPatch?: Partial<Pick<Station, "labelPos" | "labelOffsetXY" | "labelNudge">>;
    }
  | {
      kind: "edge_label";
      edgeIndex: number;
      moved: boolean;
      activeGhostKey?: string;
      guideFrom?: Point;
      guideTo?: Point;
      readout?: string;
      lastResult?: {
        seg: number;
        at: number;
        side: string;
        offset: string;
        dx: number;
        dy: number;
      };
    }
  | {
      kind: "bundle_label";
      bundleId: string;
      moved: boolean;
      activeGhostKey?: string;
      guideFrom?: Point;
      guideTo?: Point;
      readout?: string;
      lastOverride?: Partial<Omit<BundleOverride, "id">>;
    };

export type InlineEditState =
  | null
  | { kind: "station"; id: string; text: string; svgX: number; svgY: number }
  | { kind: "edge"; index: number; text: string; svgX: number; svgY: number }
  | { kind: "bundle"; id: string; text: string; svgX: number; svgY: number }
  | {
      kind: "zone";
      id: string;
      text: string;
      badge: string;
      isSplit: boolean;
      focusField: "badge" | "text";
      svgX: number;
      svgY: number;
    };

export const STATION_TYPES = Object.keys(DEFAULT_TOKENS.nodeTypes);
export const HEX_EDGES = ["E", "SE", "SW", "W", "NW", "NE"] as const;
export const COMPASS_KEYS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export const RECT_POSITIONS: RectCompassPos[] = ["NW", "N", "NE", "E", "SE", "S", "SW", "W"];

const LEGACY_RECT_POS_MAP: Record<string, RectCompassPos> = {
  TL: "NW",
  TR: "NE",
  BL: "SW",
  BR: "SE",
  TOP: "N",
  CORNER: "NE",
};

export function normalizeRectPos(raw: unknown): RectCompassPos {
  const key = String(raw ?? "SW").trim().toUpperCase();
  if (key in LEGACY_RECT_POS_MAP) return LEGACY_RECT_POS_MAP[key]!;
  if ((RECT_POSITIONS as readonly string[]).includes(key)) return key as RectCompassPos;
  return "SW";
}

export function applyEdgeLabelPosition(
  spec: MapSpec,
  edgeIndex: number,
  pos: { seg: number; at: number; side: string; offset: string; dx: number; dy: number },
): MapSpec {
  const th = spec.threads[edgeIndex];
  if (!th) return spec;
  const cleanedRoute = th.rawRoute.includes("$") ? th.rawRoute.filter((s) => s !== "$") : undefined;
  return updateEdge(spec, edgeIndex, {
    ...(cleanedRoute ? { rawRoute: cleanedRoute } : {}),
    labelSeg: pos.seg,
    labelAt: pos.at,
    labelSide: pos.side,
    labelOffset: pos.offset,
    labelDx: pos.dx,
    labelDy: pos.dy,
  });
}
