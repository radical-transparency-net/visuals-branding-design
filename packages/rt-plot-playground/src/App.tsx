import {
  DEFAULT_TOKENS,
  computeLayout,
  parseMapYaml,
  renderMapSvg,
  validateMap,
  type FocusFilter,
  type MapSpec,
  type ThemeMode,
} from "@radical-transparency/rt-plot";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CodePane } from "./components/CodePane.js";
import { Inspector } from "./components/Inspector.js";
import { InteractiveCanvas } from "./components/InteractiveCanvas.js";
import { MermaidPreview } from "./components/MermaidPreview.js";
import { ShortcutsModal } from "./components/ShortcutsModal.js";
import { Toolbar } from "./components/Toolbar.js";
import {
  decodeMapFromHash,
  downloadPngFromSvg,
  downloadTextFile,
  encodeMapToHash,
} from "./core/exportUtils.js";
import { mermaidToYaml, yamlToMermaid, yamlToMermaidFence } from "./core/mermaidSync.js";
import {
  addZone,
  commitSpec,
  deleteAnchor,
  deleteEdge,
  deleteStation,
  deleteZone,
} from "./core/mutations.js";
import { PRESETS } from "./generated/presets.js";
import type {
  CanvasViewMode,
  CodeTab,
  Selection,
  ToolMode,
  ZoneDrawShape,
} from "./types/selection.js";

function getInitialState(): { presetId: string; yaml: string; theme: ThemeMode } {
  const fromHash = typeof window !== "undefined" ? decodeMapFromHash(window.location.hash) : null;
  if (fromHash) {
    return {
      presetId: "custom",
      yaml: fromHash.yamlText,
      theme: fromHash.theme ?? "light",
    };
  }
  const first = PRESETS[0]!;
  return { presetId: first.id, yaml: first.yaml, theme: "light" };
}

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  } catch {
    return fallback;
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function findSelectionFromDiagnostic(message: string, spec: MapSpec): Selection {
  const edgeIdxMatch = /Edge #(\d+)/.exec(message);
  if (edgeIdxMatch) {
    const idx = Number(edgeIdxMatch[1]);
    if (spec.threads[idx]) return { kind: "edge", index: idx };
  }

  const arrowMatch = /([A-Za-z0-9_.-]+)->([A-Za-z0-9_.-]+)/.exec(message);
  if (arrowMatch) {
    const found = spec.threads.find((t) => t.src === arrowMatch[1] && t.tgt === arrowMatch[2]);
    if (found) return { kind: "edge", index: found.index };
  }

  const stMatch = /(?:Station|station hex) ['"]([^'"]+)['"]/.exec(message);
  if (stMatch && stMatch[1]! in spec.stations) {
    return { kind: "station", id: stMatch[1]! };
  }

  const znMatch = /Zone ['"]([^'"]+)['"]/.exec(message);
  if (znMatch && spec.zones.some((z) => z.id === znMatch[1])) {
    return { kind: "zone", id: znMatch[1]! };
  }

  return null;
}

export function App() {
  const initial = useMemo(() => getInitialState(), []);
  const [presetId, setPresetId] = useState<string>(initial.presetId);
  const [yamlText, setYamlText] = useState<string>(initial.yaml);
  const [mermaidDraft, setMermaidDraft] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(initial.theme);
  const [codeTab, setCodeTab] = useState<CodeTab>("yaml");
  const [viewMode, setViewMode] = useState<CanvasViewMode>("canvas");
  const [tool, setTool] = useState<ToolMode>("select");
  const [addStationType, setAddStationType] = useState<string>("resource");
  const [zoneDrawShape, setZoneDrawShape] = useState<ZoneDrawShape>("hex_hull");
  const [selection, setSelection] = useState<Selection>(null);
  const [focusFilter, setFocusFilter] = useState<FocusFilter | undefined>(undefined);
  const [diagOpen, setDiagOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string>("");

  const [leftOpen, setLeftOpen] = useState(() => readStoredBool("rtplot_left_open", true));
  const [rightOpen, setRightOpen] = useState(() => readStoredBool("rtplot_right_open", true));
  const [leftWidth, setLeftWidth] = useState(() => readStoredNumber("rtplot_left_w", 380, 240, 640));
  const [rightWidth, setRightWidth] = useState(() => readStoredNumber("rtplot_right_w", 310, 260, 480));
  const [activeSplitter, setActiveSplitter] = useState<"left" | "right" | null>(null);

  const [past, setPast] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);
  const lastCoalesceRef = useRef<{ key: string; ts: number } | null>(null);

  const [lastValidSpec, setLastValidSpec] = useState<MapSpec>(() => parseMapYaml(initial.yaml, DEFAULT_TOKENS));
  const [previewSpec, setPreviewSpec] = useState<MapSpec | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const announce = useCallback((msg: string) => {
    setAnnouncement(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    document.body.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem("rtplot_left_open", String(leftOpen));
      window.localStorage.setItem("rtplot_right_open", String(rightOpen));
      window.localStorage.setItem("rtplot_left_w", String(leftWidth));
      window.localStorage.setItem("rtplot_right_w", String(rightWidth));
    } catch {
      // ignore storage quota errors
    }
  }, [leftOpen, rightOpen, leftWidth, rightWidth]);

  // Parse yamlText whenever edited
  useEffect(() => {
    try {
      const parsed = parseMapYaml(yamlText, DEFAULT_TOKENS);
      setLastValidSpec(parsed);
      setPreviewSpec(null);
      setParseError(null);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : String(err));
    }
  }, [yamlText]);

  const activeSpec = previewSpec ?? lastValidSpec;

  const { report, layout, svgMarkup } = useMemo(() => {
    const rep = validateMap(activeSpec, DEFAULT_TOKENS);
    const lay = rep.layout ?? computeLayout(activeSpec, DEFAULT_TOKENS);
    const svg = renderMapSvg(activeSpec, {
      theme,
      tokens: DEFAULT_TOKENS,
      layout: lay,
      focus: focusFilter,
    });
    return { report: rep, layout: lay, svgMarkup: svg };
  }, [activeSpec, theme, focusFilter]);

  const mermaidText = useMemo(
    () => mermaidDraft ?? yamlToMermaid(yamlText, theme),
    [mermaidDraft, yamlText, theme],
  );

  const handleCommitSpec = useCallback(
    (nextSpec: MapSpec, opts?: { coalesceKey?: string }) => {
      try {
        const res = commitSpec(nextSpec, DEFAULT_TOKENS);
        const now = Date.now();
        const key = opts?.coalesceKey;
        const shouldCoalesce =
          Boolean(key) &&
          lastCoalesceRef.current !== null &&
          lastCoalesceRef.current.key === key &&
          now - lastCoalesceRef.current.ts < 800;

        if (!shouldCoalesce) {
          setPast((p) => [...p.slice(-49), yamlText]);
        }
        lastCoalesceRef.current = key ? { key, ts: now } : null;

        setFuture([]);
        setPresetId("custom");
        setPreviewSpec(null);
        setLastValidSpec(res.spec);
        setYamlText(res.yaml);
        setMermaidDraft(null);
        setParseError(null);
      } catch (err) {
        setParseError(err instanceof Error ? err.message : String(err));
      }
    },
    [yamlText],
  );

  const handleCodeChange = useCallback(
    (nextText: string) => {
      lastCoalesceRef.current = null;
      setPast((p) => [...p.slice(-49), yamlText]);
      setFuture([]);
      setPresetId("custom");
      if (codeTab === "yaml") {
        setMermaidDraft(null);
        setYamlText(nextText);
      } else {
        setMermaidDraft(nextText);
        const extracted = mermaidToYaml(nextText);
        if (extracted.theme) setTheme(extracted.theme);
        setYamlText(extracted.yamlText);
      }
    },
    [codeTab, yamlText],
  );

  const handleSelectPreset = useCallback(
    (id: string) => {
      const found = PRESETS.find((p) => p.id === id);
      if (!found) return;
      lastCoalesceRef.current = null;
      setPast((p) => [...p.slice(-49), yamlText]);
      setFuture([]);
      setPresetId(found.id);
      setSelection(null);
      setFocusFilter(undefined);
      setMermaidDraft(null);
      setYamlText(found.yaml);
      announce(`Loaded preset ${found.id}`);
    },
    [yamlText, announce],
  );

  const handleUndo = useCallback(() => {
    lastCoalesceRef.current = null;
    setPast((p) => {
      if (p.length === 0) return p;
      const prev = p[p.length - 1]!;
      setFuture((f) => [yamlText, ...f]);
      setMermaidDraft(null);
      setYamlText(prev);
      setPresetId("custom");
      return p.slice(0, -1);
    });
  }, [yamlText]);

  const handleRedo = useCallback(() => {
    lastCoalesceRef.current = null;
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0]!;
      setPast((p) => [...p, yamlText]);
      setMermaidDraft(null);
      setYamlText(next);
      setPresetId("custom");
      return f.slice(1);
    });
  }, [yamlText]);

  // Pane splitter drag handling
  const startSplitterDrag = (side: "left" | "right", startX: number) => {
    const startW = side === "left" ? leftWidth : rightWidth;
    setActiveSplitter(side);
    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - startX;
      if (side === "left") {
        setLeftWidth(Math.max(240, Math.min(640, startW + dx)));
      } else {
        setRightWidth(Math.max(260, Math.min(480, startW - dx)));
      }
    };
    const onUp = () => {
      setActiveSplitter(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Global keyboard shortcuts (when focus is outside inputs and CodeMirror)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.closest(".cm-editor") !== null);

      if ((e.ctrlKey || e.metaKey) && !inEditable) {
        if (e.key.toLowerCase() === "z" && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
          return;
        }
        if (e.key.toLowerCase() === "b") {
          e.preventDefault();
          setLeftOpen((o) => !o);
          return;
        }
        if (e.key.toLowerCase() === "i") {
          e.preventDefault();
          setRightOpen((o) => !o);
          return;
        }
      }

      if (inEditable) return;

      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
        return;
      }

      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "n") setTool("add_station");
      else if (k === "e") setTool("add_edge");
      else if (k === "a") setTool("add_anchor");
      else if (k === "z") setTool("draw_zone");
      else if (k === "f") setTool("focus");
      else if (e.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else {
          setSelection(null);
          setFocusFilter(undefined);
        }
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection) {
        e.preventDefault();
        if (selection.kind === "station") {
          const ids = [selection.id, ...(selection.extraIds ?? [])];
          let next = activeSpec;
          for (const id of ids) next = deleteStation(next, id);
          handleCommitSpec(next);
          setSelection(null);
          announce(`Deleted station ${ids.join(", ")}`);
        } else if (selection.kind === "edge") {
          handleCommitSpec(deleteEdge(activeSpec, selection.index));
          setSelection(null);
          announce(`Deleted edge #${selection.index}`);
        } else if (selection.kind === "anchor") {
          handleCommitSpec(deleteAnchor(activeSpec, selection.id));
          setSelection(null);
          announce(`Deleted anchor @${selection.id}`);
        } else if (selection.kind === "zone") {
          handleCommitSpec(deleteZone(activeSpec, selection.id));
          setSelection(null);
          announce(`Deleted zone ${selection.id}`);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo, selection, activeSpec, handleCommitSpec, shortcutsOpen, announce]);

  const handleCopyYaml = async () => {
    await navigator.clipboard.writeText(yamlText);
    showToast("Copied YAML to clipboard");
  };

  const handleCopyMermaid = async () => {
    await navigator.clipboard.writeText(yamlToMermaidFence(yamlText, theme));
    showToast("Copied fenced Mermaid block");
  };

  const handleShareLink = async () => {
    const hash = encodeMapToHash(yamlText, theme);
    window.history.replaceState(null, "", hash);
    await navigator.clipboard.writeText(window.location.href);
    showToast("Shareable URL copied to clipboard");
  };

  const handleDownloadYaml = () => {
    downloadTextFile(`${activeSpec.id || "map"}.map.yaml`, yamlText, "text/yaml;charset=utf-8");
    showToast("Downloaded .map.yaml");
  };

  const handleDownloadSvg = () => {
    const suffix = theme === "dark" ? "-inverse" : "";
    downloadTextFile(`${activeSpec.id || "map"}${suffix}.svg`, svgMarkup, "image/svg+xml;charset=utf-8");
    showToast("Downloaded SVG");
  };

  const handleDownloadPng = async () => {
    const suffix = theme === "dark" ? "-inverse" : "";
    await downloadPngFromSvg(
      `${activeSpec.id || "map"}${suffix}.png`,
      svgMarkup,
      layout.width,
      layout.height,
      2,
    );
    showToast("Downloaded 2x PNG");
  };

  const handleChangeTab = (tab: CodeTab) => {
    setCodeTab(tab);
    if (tab === "yaml") {
      setMermaidDraft(null);
    }
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#interactive-canvas-region">
        Skip to interactive canvas
      </a>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <Toolbar
        presetId={presetId}
        onSelectPreset={handleSelectPreset}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        onToggleLeft={() => setLeftOpen((o) => !o)}
        onToggleRight={() => setRightOpen((o) => !o)}
        theme={theme}
        onChangeTheme={(t) => {
          setTheme(t);
          setMermaidDraft(null);
        }}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        onCopyYaml={() => void handleCopyYaml()}
        onCopyMermaid={() => void handleCopyMermaid()}
        onShareLink={() => void handleShareLink()}
        onDownloadYaml={handleDownloadYaml}
        onDownloadSvg={handleDownloadSvg}
        onDownloadPng={() => void handleDownloadPng()}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <main className="workspace">
        {leftOpen && (
          <>
            <div className="pane-slot" style={{ width: leftWidth }}>
              <CodePane
                activeTab={codeTab}
                onChangeTab={handleChangeTab}
                value={codeTab === "yaml" ? yamlText : mermaidText}
                onChange={handleCodeChange}
                theme={theme}
                parseError={parseError}
              />
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize specification source pane"
              aria-valuemin={240}
              aria-valuemax={640}
              aria-valuenow={leftWidth}
              tabIndex={0}
              className={`pane-splitter ${activeSplitter === "left" ? "dragging" : ""}`}
              onPointerDown={(e) => {
                e.preventDefault();
                startSplitterDrag("left", e.clientX);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") setLeftWidth((w) => Math.max(240, w - 20));
                else if (e.key === "ArrowRight") setLeftWidth((w) => Math.min(640, w + 20));
              }}
            />
          </>
        )}

        <section className="pane-center" aria-label="Visual Cartography Canvas">
          {viewMode === "canvas" ? (
            <InteractiveCanvas
              spec={activeSpec}
              layout={layout}
              svgMarkup={svgMarkup}
              theme={theme}
              tool={tool}
              onChangeTool={setTool}
              addStationType={addStationType}
              onChangeAddStationType={setAddStationType}
              zoneDrawShape={zoneDrawShape}
              onChangeZoneDrawShape={setZoneDrawShape}
              selection={selection}
              onSelect={setSelection}
              focusFilter={focusFilter}
              onChangeFocus={setFocusFilter}
              onPreviewSpec={setPreviewSpec}
              onCommitSpec={handleCommitSpec}
              onWrapSelectionInZone={(ids) => {
                const res = addZone(activeSpec, { shape: "hex_hull", nodes: ids });
                handleCommitSpec(res.spec);
                setSelection({ kind: "zone", id: res.zoneId });
              }}
              onAnnounce={announce}
            />
          ) : (
            <MermaidPreview mermaidText={mermaidText} />
          )}

          <div className="diag-bar">
            <button
              type="button"
              className="diag-summary"
              aria-expanded={diagOpen}
              aria-controls="diagnostics-panel"
              onClick={() => setDiagOpen((o) => !o)}
            >
              <span className="toolbar-group">
                <span
                  className={`status-pill ${
                    report.errors.length > 0 ? "err" : report.warnings.length > 0 ? "warn" : "ok"
                  }`}
                >
                  {report.strictOk
                    ? "PASS (0 errors, 0 warnings)"
                    : `${report.errors.length} error(s), ${report.warnings.length} warning(s)`}
                </span>
                <span style={{ color: "var(--muted)", fontWeight: 500 }}>
                  {Object.keys(activeSpec.stations).length} stations · {activeSpec.threads.length} edges ·{" "}
                  {layout.width}×{layout.height}px
                </span>
              </span>
              <span style={{ color: "var(--muted)" }}>{diagOpen ? "Hide ▲" : "Diagnostics ▼"}</span>
            </button>
            {diagOpen && (
              <div id="diagnostics-panel" className="diag-list">
                {report.issues.length === 0 ? (
                  <div className="diag-item">All lattice bearings, crossings, and label clearances passed.</div>
                ) : (
                  report.issues.map((iss, idx) => {
                    const targetSel = findSelectionFromDiagnostic(iss.message, activeSpec);
                    if (targetSel) {
                      return (
                        <button
                          key={idx}
                          type="button"
                          className="diag-item-btn"
                          onClick={() => {
                            setSelection(targetSel);
                            if (!rightOpen) setRightOpen(true);
                          }}
                          title="Click to select element in canvas & inspector"
                        >
                          [{iss.severity}/{iss.code}] {iss.message} → Select
                        </button>
                      );
                    }
                    return (
                      <div key={idx} className="diag-item">
                        [{iss.severity}/{iss.code}] {iss.message}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </section>

        {rightOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize property inspector pane"
              aria-valuemin={260}
              aria-valuemax={480}
              aria-valuenow={rightWidth}
              tabIndex={0}
              className={`pane-splitter ${activeSplitter === "right" ? "dragging" : ""}`}
              onPointerDown={(e) => {
                e.preventDefault();
                startSplitterDrag("right", e.clientX);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") setRightWidth((w) => Math.min(480, w + 20));
                else if (e.key === "ArrowRight") setRightWidth((w) => Math.max(260, w - 20));
              }}
            />
            <div className="pane-slot" style={{ width: rightWidth }}>
              <Inspector
                spec={activeSpec}
                layout={layout}
                selection={selection}
                onSelect={setSelection}
                onCommitSpec={handleCommitSpec}
              />
            </div>
          </>
        )}
      </main>

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
