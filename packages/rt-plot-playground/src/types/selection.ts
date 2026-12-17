export type ToolMode = "select" | "add_station" | "add_edge" | "draw_zone" | "focus";
export type ZoneDrawShape = "hex_hull" | "hex" | "rect";
export type CodeTab = "yaml" | "mermaid";
export type CanvasViewMode = "canvas" | "mermaid";

export type Selection =
  | null
  | { kind: "station"; id: string; extraIds?: string[]; labelActive?: boolean }
  | { kind: "edge"; index: number; labelActive?: boolean }
  | { kind: "zone"; id: string; labelActive?: boolean };
