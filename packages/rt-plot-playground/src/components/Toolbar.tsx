import type { ThemeMode } from "@radical-transparency/rt-plot";
import { PRESETS } from "../generated/presets.js";
import type { CanvasViewMode } from "../types/selection.js";

interface ToolbarProps {
  presetId: string;
  onSelectPreset: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  theme: ThemeMode;
  onChangeTheme: (t: ThemeMode) => void;
  viewMode: CanvasViewMode;
  onChangeViewMode: (m: CanvasViewMode) => void;
  onCopyYaml: () => void;
  onCopyMermaid: () => void;
  onShareLink: () => void;
  onDownloadYaml: () => void;
  onDownloadSvg: () => void;
  onDownloadPng: () => void;
}

export function Toolbar(props: ToolbarProps) {
  const groups = ["Examples", "Patterns", "Starter"] as const;

  return (
    <header className="toolbar">
      <div className="toolbar-group">
        <div className="brand-badge">
          <span>rt-plot Playground</span>
          <span className="brand-pill">rt-linkmap/v1</span>
        </div>

        <select
          className="ctrl-select"
          aria-label="Preset map template"
          value={props.presetId}
          onChange={(e) => props.onSelectPreset(e.target.value)}
        >
          <option value="custom" disabled>
            Custom (Edited)
          </option>
          {groups.map((grp) => (
            <optgroup key={grp} label={grp}>
              {PRESETS.filter((p) => p.group === grp).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        <button className="btn" onClick={props.onUndo} disabled={!props.canUndo} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button className="btn" onClick={props.onRedo} disabled={!props.canRedo} title="Redo (Ctrl+Y)">
          Redo
        </button>
      </div>

      <div className="toolbar-group">
        <div className="segmented" role="group" aria-label="Surface theme">
          <button
            className={props.theme === "light" ? "active" : ""}
            onClick={() => props.onChangeTheme("light")}
          >
            Light
          </button>
          <button
            className={props.theme === "dark" ? "active" : ""}
            onClick={() => props.onChangeTheme("dark")}
          >
            Dark
          </button>
        </div>

        <div className="segmented" role="group" aria-label="Preview renderer">
          <button
            className={props.viewMode === "canvas" ? "active" : ""}
            onClick={() => props.onChangeViewMode("canvas")}
          >
            Interactive Canvas
          </button>
          <button
            className={props.viewMode === "mermaid" ? "active" : ""}
            onClick={() => props.onChangeViewMode("mermaid")}
          >
            Mermaid Render
          </button>
        </div>
      </div>

      <div className="toolbar-group">
        <button className="btn" onClick={props.onCopyYaml}>
          Copy YAML
        </button>
        <button className="btn" onClick={props.onCopyMermaid}>
          Copy Mermaid
        </button>
        <button className="btn" onClick={props.onShareLink} title="Copy shareable URL hash link">
          Share
        </button>
        <button className="btn" onClick={props.onDownloadYaml}>
          .yaml
        </button>
        <button className="btn primary" onClick={props.onDownloadSvg}>
          Download SVG
        </button>
        <button className="btn" onClick={props.onDownloadPng}>
          .png
        </button>
      </div>
    </header>
  );
}
