export type Point = [number, number];

export type ThemeMode = "light" | "dark";
export type VisualState = "normal" | "dimmed" | "highlighted";
export type LabelStyle = "normal" | "pill";
export type StationStyle = "normal" | "hub" | "deprecated" | "missing";
export type CompassPos = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";
export type BadgePos = CompassPos;
export type TextAnchor = "start" | "middle" | "end";

export interface GridSpec {
  r: number;
  nodeR: number;
  hubR: number;
  hubOuterR: number;
  laneStep: number;
  filletR: number;
  chevronStep: number;
}

export interface SurfacePalette {
  bg: string;
  cardBg: string;
  ink: string;
  muted: string;
  meshStroke: string;
  meshOpacity: number;
  meshPinOpacity: number;
  nodeFill: string;
  nodeRim: string;
  zoneFill: string;
  zoneOpacities: number[];
  zoneBorderOpacity: number;
  halo: string;
  pillBg: string;
  pillBorderWidth: number;
  missingRim: string;
  dimmedOpacity: number;
  zoneTintOpacities: number[];
}

export interface LineStyle {
  label: string;
  strokeWidth: number;
  dasharray: string | null;
  chevronScale: number;
  opacity: number;
  labelOpacity: number;
}

export interface LinkFamily {
  key: string;
  label: string;
  relations: string[];
  light: string;
  dark: string;
}

export interface NodeTypeSpec {
  key: string;
  label: string;
  description: string;
}

export interface NodeStyleSpec {
  key: string;
  label: string;
  description: string;
}

export interface Tokens {
  version: string;
  grid: GridSpec;
  surfaces: Record<string, SurfacePalette>;
  styles: Record<string, LineStyle>;
  families: Record<string, LinkFamily>;
  nodeTypes: Record<string, NodeTypeSpec>;
  nodeStyles: Record<string, NodeStyleSpec>;
}

export type LengthValue = string | number;

export interface LayoutConfig {
  spacing: number;
  textScale: number;
  margin: [LengthValue, LengthValue, LengthValue, LengthValue];
  labelStyle: LabelStyle;
  labelRotate: boolean;
  bundleLabels: "false" | "auto";
}

export interface Anchor {
  id: string;
  col: number;
  row: number;
  raw?: unknown;
}

export interface BundleOverride {
  id: string;
  text?: string | null;
  at?: number | null;
  side?: string | null;
  offset?: LengthValue | null;
  rotate?: boolean | null;
  style?: LabelStyle | null;
  count?: number | false | null;
  dx: number;
  dy: number;
  cssClasses: string[];
  htmlId: string | null;
}

export interface Indicator {
  icon: string;
  tone: string | null;
  pos: CompassPos;
}

export type InfoPill = Indicator;

export interface Station {
  id: string;
  col: number;
  row: number;
  nodeType: string;
  style: StationStyle;
  state: VisualState;
  badge: string | null;
  badgePos: BadgePos;
  badgePosExplicit: boolean;
  indicator: Indicator | false | null;
  label: string;
  labelPos: string | null;
  labelOffsetXY: [LengthValue, LengthValue] | null;
  labelNudge: [LengthValue, LengthValue];
  labelAnchor: TextAnchor | null;
  labelStyle: LabelStyle;
  labelMaxChars: number | null;
  cssClasses: string[];
  htmlId: string | null;
}

export interface Thread {
  index: number;
  src: string;
  tgt: string;
  rawType: string;
  family: string;
  style: string;
  label: string;
  state: VisualState;
  params: string | null;
  route: Point[];
  lane: number;
  laneEnd: number | null;
  labelSeg: number | null;
  labelAt: number;
  labelSide: string;
  labelOffset: LengthValue;
  labelRotate: boolean;
  labelAnchor: TextAnchor | null;
  labelDx: number;
  labelDy: number;
  labelStyle: LabelStyle;
  labelBundle: string | null;
  labelCount: number | false | null;
  firstAnchor: string | null;
  lastAnchor: string | null;
  rawRoute: unknown[];
  cssClasses: string[];
  htmlId: string | null;
}

export interface Zone {
  id: string;
  raw: Record<string, unknown>;
  cssClasses: string[];
  htmlId: string | null;
}

export interface CustomFamilyInput {
  label?: string;
  types?: string[];
  relations?: string[];
  light: string;
  dark: string;
}

export interface MapSpec {
  id: string;
  title: string;
  schema: string;
  layout: LayoutConfig;
  anchors: Record<string, Anchor>;
  bundles: Record<string, BundleOverride>;
  customFamilies: Record<string, CustomFamilyInput>;
  themeCss: string | null;
  cssClasses: string[];
  zones: Zone[];
  stations: Record<string, Station>;
  threads: Thread[];
}

export interface OrientedBoxData {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  angleDeg: number;
}

export interface LabelLayout {
  text: string;
  x: number;
  y: number;
  anchor: TextAnchor;
  angleDeg: number;
  transform: string;
  lineHeight: number;
  obb: OrientedBoxData;
  style: "normal" | "pill" | "split_pill";
  pillRect: [number, number, number, number] | null;
  badgeText: string | null;
  splitBadgeW: number;
  countText?: string | null;
  countCapW?: number;
}

export interface StationLayout {
  station: Station;
  cx: number;
  cy: number;
  innerR: number;
  outerR: number;
  badgeRect: [number, number, number, number] | null;
  label: LabelLayout | null;
  badgePos: BadgePos;
  missingBadgeCenter: Point | null;
  indicatorCenter: Point | null;
  indicatorIcon: string | null;
  indicatorTone: string | null;
}

export interface ChevronLayout {
  cx: number;
  cy: number;
  angleDeg: number;
  scale: number;
}

export interface BundleLabelLayout {
  id: string;
  threadIndices: number[];
  family: string;
  style: string;
  state: VisualState;
  count: number;
  label: LabelLayout;
  cssClasses: string[];
  htmlId: string | null;
}

export interface ThreadLayout {
  thread: Thread;
  rawGridPts: Point[];
  trimmedPts: Point[];
  pathD: string;
  spans: Array<[Point, Point]>;
  chevrons: ChevronLayout[];
  dockPt: Point;
  label: LabelLayout | null;
  bundleId: string | null;
}

export interface ZoneLayout {
  spec: Record<string, unknown>;
  shape: "poly" | "rect";
  points: Point[];
  bounds: [number, number, number, number] | null;
  label: LabelLayout | null;
  edgeMap?: Record<string, [Point, Point]> | null;
  cssClasses: string[];
  htmlId: string | null;
}

export interface ComputedLayout {
  spec: MapSpec;
  width: number;
  height: number;
  originX: number;
  originY: number;
  gridR: number;
  textScale: number;
  zones: ZoneLayout[];
  stations: Record<string, StationLayout>;
  threads: ThreadLayout[];
  bundleLabels: BundleLabelLayout[];
}

export interface ValidationIssue {
  severity: "error" | "warning";
  code: "semantic" | "off_lattice" | "crossing" | "label_overlap";
  message: string;
}

export interface ValidationReport {
  mapId: string;
  issues: ValidationIssue[];
  layout: ComputedLayout | null;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  ok: boolean;
  strictOk: boolean;
}

export interface FocusFilter {
  stations?: string[];
  zones?: string[];
  families?: string[];
  edges?: Array<string | number>;
}

export interface RenderOptions {
  theme?: ThemeMode;
  tokens?: Tokens;
  layout?: ComputedLayout;
  icons?: Record<string, string>;
  focus?: FocusFilter;
  svgId?: string;
}

export interface TokenOverrides {
  version?: string;
  grid?: Partial<GridSpec>;
  surfaces?: Record<string, Partial<SurfacePalette>>;
  styles?: Record<string, Partial<LineStyle>>;
  families?: Record<string, Partial<LinkFamily> & { types?: string[]; light?: string; dark?: string }>;
  nodeTypes?: Record<string, Partial<NodeTypeSpec>>;
  node_types?: Record<string, Partial<NodeTypeSpec>>;
  nodeStyles?: Record<string, Partial<NodeStyleSpec>>;
  node_styles?: Record<string, Partial<NodeStyleSpec>>;
}
