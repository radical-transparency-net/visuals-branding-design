export type ToolMode = "select" | "add_station" | "add_edge" | "add_anchor" | "draw_zone" | "focus";
export type ZoneDrawShape = "hex_hull" | "hex" | "rect";
export type CodeTab = "yaml" | "mermaid";
export type CanvasViewMode = "canvas" | "mermaid";

export type Selection =
  | null
  | { kind: "station"; id: string; extraIds?: string[] }
  | { kind: "edge"; index: number }
  | { kind: "anchor"; id: string }
  | { kind: "zone"; id: string }
  | { kind: "bundle"; id: string };
