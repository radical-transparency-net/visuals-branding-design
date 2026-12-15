export type ToolMode = "select" | "add_station" | "add_edge" | "add_anchor" | "draw_zone" | "focus";
export type ZoneDrawShape = "hex_hull" | "hex" | "rect";
export type CodeTab = "yaml" | "mermaid";
export type CanvasViewMode = "canvas" | "mermaid";

export type Selection =
  | null
  | { kind: "station"; id: string; extraIds?: string[]; labelActive?: boolean }
  | { kind: "edge"; index: number; labelActive?: boolean }
  | { kind: "anchor"; id: string }
  | { kind: "zone"; id: string; labelActive?: boolean }
  | { kind: "bundle"; id: string; labelActive?: boolean };
