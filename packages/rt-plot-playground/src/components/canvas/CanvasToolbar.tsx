import type { FocusFilter } from "@radical-transparency/rt-plot";
import type React from "react";
import type { ToolMode, ZoneDrawShape } from "../../types/selection.js";
import { STATION_TYPES } from "./types.js";

interface CanvasToolbarProps {
  tool: ToolMode;
  onChangeTool: (t: ToolMode) => void;
  addStationType: string;
  onChangeAddStationType: (nt: string) => void;
  zoneDrawShape: ZoneDrawShape;
  onChangeZoneDrawShape: (shape: ZoneDrawShape) => void;
  focusFilter: FocusFilter | undefined;
  onChangeFocus: (f: FocusFilter | undefined) => void;
  zoom: number;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  fitToViewport: () => void;
}

export function CanvasToolbar(props: CanvasToolbarProps) {
  const { tool } = props;
  return (
    <div className="canvas-tools-bar">
      <div className="toolbar-group">
        <div className="segmented" role="toolbar" aria-label="Canvas interaction tools">
          <button
            type="button"
            className={tool === "select" ? "active" : ""}
            aria-pressed={tool === "select"}
            onClick={() => props.onChangeTool("select")}
            title="Select / Drag (V)"
          >
            Select
          </button>
          <button
            type="button"
            className={tool === "add_station" ? "active" : ""}
            aria-pressed={tool === "add_station"}
            onClick={() => props.onChangeTool("add_station")}
            title="Add Station (N)"
          >
            + Station
          </button>
          <button
            type="button"
            className={tool === "add_edge" ? "active" : ""}
            aria-pressed={tool === "add_edge"}
            onClick={() => props.onChangeTool("add_edge")}
            title="Connect Edge (E)"
          >
            + Edge
          </button>
          <button
            type="button"
            className={tool === "add_anchor" ? "active" : ""}
            aria-pressed={tool === "add_anchor"}
            onClick={() => props.onChangeTool("add_anchor")}
            title="Place Anchor (A)"
          >
            + @Anchor
          </button>
          <button
            type="button"
            className={tool === "draw_zone" ? "active" : ""}
            aria-pressed={tool === "draw_zone"}
            onClick={() => props.onChangeTool("draw_zone")}
            title="Draw Zone (Z)"
          >
            + Zone
          </button>
          <button
            type="button"
            className={tool === "focus" ? "active" : ""}
            aria-pressed={tool === "focus"}
            onClick={() => props.onChangeTool("focus")}
            title="Focus Preview (F)"
          >
            Focus
          </button>
        </div>

        {tool === "add_station" && (
          <select
            className="ctrl-select"
            aria-label="New station type"
            value={props.addStationType}
            onChange={(e) => props.onChangeAddStationType(e.target.value)}
          >
            {STATION_TYPES.map((nt) => (
              <option key={nt} value={nt}>
                type: {nt}
              </option>
            ))}
          </select>
        )}

        {tool === "draw_zone" && (
          <select
            className="ctrl-select"
            aria-label="New zone shape"
            value={props.zoneDrawShape}
            onChange={(e) => props.onChangeZoneDrawShape(e.target.value as ZoneDrawShape)}
          >
            <option value="hex_hull">hex_hull</option>
            <option value="hex">hex</option>
            <option value="rect">rect</option>
          </select>
        )}

        {props.focusFilter && (
          <button type="button" className="btn" onClick={() => props.onChangeFocus(undefined)}>
            Clear Focus
          </button>
        )}
      </div>

      <div className="toolbar-group">
        <button
          type="button"
          className="btn icon-only"
          aria-label="Zoom out"
          title="Zoom out (-)"
          onClick={() => props.setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}
        >
          −
        </button>
        <span
          aria-label="Zoom percentage"
          style={{ fontFamily: "var(--font-mono)", fontSize: "0.74rem", minWidth: 42, textAlign: "center" }}
        >
          {Math.round(props.zoom * 100)}%
        </span>
        <button
          type="button"
          className="btn icon-only"
          aria-label="Zoom in"
          title="Zoom in (+)"
          onClick={() => props.setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
        >
          +
        </button>
        <button
          type="button"
          className="btn"
          aria-label="Fit diagram to viewport"
          title="Fit diagram to viewport (0)"
          onClick={props.fitToViewport}
        >
          Fit
        </button>
      </div>
    </div>
  );
}
