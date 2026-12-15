import type { ThemeMode } from "@radical-transparency/rt-plot";
import { useEffect, useRef, useState } from "react";
import { PRESETS } from "../generated/presets.js";
import type { CanvasViewMode } from "../types/selection.js";

interface ToolbarProps {
  presetId: string;
  onSelectPreset: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  leftOpen: boolean;
  rightOpen: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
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
  onOpenShortcuts: () => void;
}

export function Toolbar(props: ToolbarProps) {
  const groups = ["Examples", "Patterns", "Starter"] as const;
  const [exportOpen, setExportOpen] = useState(false);
  const exportWrapRef = useRef<HTMLDivElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!exportWrapRef.current?.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExportOpen(false);
        exportBtnRef.current?.focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const items = Array.from(
          exportWrapRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
        );
        if (items.length === 0) return;
        e.preventDefault();
        const curIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + items.length) % items.length;
        items[nextIdx]?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [exportOpen]);

  const runMenuAction = (fn: () => void) => {
    setExportOpen(false);
    fn();
  };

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

        <button
          type="button"
          className="btn"
          onClick={props.onUndo}
          disabled={!props.canUndo}
          title="Undo (Ctrl+Z)"
        >
          Undo
        </button>
        <button
          type="button"
          className="btn"
          onClick={props.onRedo}
          disabled={!props.canRedo}
          title="Redo (Ctrl+Y)"
        >
          Redo
        </button>

        <div className="segmented" role="group" aria-label="Workspace panels">
          <button
            type="button"
            className={props.leftOpen ? "active" : ""}
            aria-pressed={props.leftOpen}
            onClick={props.onToggleLeft}
            title="Toggle Specification Source pane (Ctrl+B)"
          >
            Code
          </button>
          <button
            type="button"
            className={props.rightOpen ? "active" : ""}
            aria-pressed={props.rightOpen}
            onClick={props.onToggleRight}
            title="Toggle Inspector pane (Ctrl+I)"
          >
            Inspector
          </button>
        </div>
      </div>

      <div className="toolbar-group">
        <div className="segmented" role="group" aria-label="Surface theme">
          <button
            type="button"
            className={props.theme === "light" ? "active" : ""}
            aria-pressed={props.theme === "light"}
            onClick={() => props.onChangeTheme("light")}
          >
            Light
          </button>
          <button
            type="button"
            className={props.theme === "dark" ? "active" : ""}
            aria-pressed={props.theme === "dark"}
            onClick={() => props.onChangeTheme("dark")}
          >
            Dark
          </button>
        </div>

        <div className="segmented" role="group" aria-label="Preview renderer">
          <button
            type="button"
            className={props.viewMode === "canvas" ? "active" : ""}
            aria-pressed={props.viewMode === "canvas"}
            onClick={() => props.onChangeViewMode("canvas")}
          >
            Interactive Canvas
          </button>
          <button
            type="button"
            className={props.viewMode === "mermaid" ? "active" : ""}
            aria-pressed={props.viewMode === "mermaid"}
            onClick={() => props.onChangeViewMode("mermaid")}
          >
            Mermaid Render
          </button>
        </div>
      </div>

      <div className="toolbar-group">
        <button
          type="button"
          className="btn"
          onClick={props.onShareLink}
          title="Copy shareable URL hash link"
        >
          Share
        </button>

        <button type="button" className="btn primary" onClick={props.onDownloadSvg}>
          Download SVG
        </button>

        <div className="dropdown-wrap" ref={exportWrapRef}>
          <button
            ref={exportBtnRef}
            type="button"
            className="btn"
            aria-haspopup="menu"
            aria-expanded={exportOpen}
            onClick={() => setExportOpen((o) => !o)}
          >
            Export ▾
          </button>
          {exportOpen && (
            <div className="dropdown-menu" role="menu" aria-label="Export options">
              <button
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => runMenuAction(props.onCopyYaml)}
              >
                <span>Copy YAML</span>
                <span className="dropdown-sub">clipboard</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => runMenuAction(props.onCopyMermaid)}
              >
                <span>Copy Mermaid</span>
                <span className="dropdown-sub">```mermaid</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => runMenuAction(props.onDownloadYaml)}
              >
                <span>Download YAML</span>
                <span className="dropdown-sub">.map.yaml</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => runMenuAction(props.onDownloadPng)}
              >
                <span>Download 2× PNG</span>
                <span className="dropdown-sub">.png</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="btn icon-only"
          onClick={props.onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
        >
          ?
        </button>
      </div>
    </header>
  );
}
