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
import { useCallback, useEffect, useMemo, useState } from "react";
import { CodePane } from "./components/CodePane.js";
import { Inspector } from "./components/Inspector.js";
import { InteractiveCanvas } from "./components/InteractiveCanvas.js";
import { MermaidPreview } from "./components/MermaidPreview.js";
import { Toolbar } from "./components/Toolbar.js";
import {
  decodeMapFromHash,
  downloadPngFromSvg,
  downloadTextFile,
  encodeMapToHash,
} from "./core/exportUtils.js";
import { mermaidToYaml, yamlToMermaid, yamlToMermaidFence } from "./core/mermaidSync.js";
import { addZone, commitSpec, deleteEdge, deleteStation, deleteZone } from "./core/mutations.js";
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
  const [toast, setToast] = useState<string | null>(null);

  const [past, setPast] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);

  const [lastValidSpec, setLastValidSpec] = useState<MapSpec>(() => parseMapYaml(initial.yaml, DEFAULT_TOKENS));
  const [previewSpec, setPreviewSpec] = useState<MapSpec | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    document.body.setAttribute("data-theme", theme);
  }, [theme]);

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
    (nextSpec: MapSpec) => {
      try {
        const res = commitSpec(nextSpec, DEFAULT_TOKENS);
        setPast((p) => [...p.slice(-49), yamlText]);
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
      setPast((p) => [...p.slice(-49), yamlText]);
      setFuture([]);
      setPresetId(found.id);
      setSelection(null);
      setFocusFilter(undefined);
      setMermaidDraft(null);
      setYamlText(found.yaml);
    },
    [yamlText],
  );

  const handleUndo = useCallback(() => {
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
      }

      if (inEditable) return;

      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "n") setTool("add_station");
      else if (k === "e") setTool("add_edge");
      else if (k === "a") setTool("add_anchor");
      else if (k === "z") setTool("draw_zone");
      else if (k === "f") setTool("focus");
      else if (e.key === "Escape") {
        setSelection(null);
        setFocusFilter(undefined);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection) {
        e.preventDefault();
        if (selection.kind === "station") {
          handleCommitSpec(deleteStation(activeSpec, selection.id));
          setSelection(null);
        } else if (selection.kind === "edge") {
          handleCommitSpec(deleteEdge(activeSpec, selection.index));
          setSelection(null);
        } else if (selection.kind === "zone") {
          handleCommitSpec(deleteZone(activeSpec, selection.id));
          setSelection(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo, selection, activeSpec, handleCommitSpec]);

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
      <Toolbar
        presetId={presetId}
        onSelectPreset={handleSelectPreset}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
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
      />

      <main className="workspace">
        <CodePane
          activeTab={codeTab}
          onChangeTab={handleChangeTab}
          value={codeTab === "yaml" ? yamlText : mermaidText}
          onChange={handleCodeChange}
          theme={theme}
          parseError={parseError}
        />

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
            />
          ) : (
            <MermaidPreview mermaidText={mermaidText} />
          )}

          <div className="diag-bar">
            <div
              className="diag-summary"
              role="button"
              tabIndex={0}
              onClick={() => setDiagOpen((o) => !o)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") setDiagOpen((o) => !o);
              }}
            >
              <div className="toolbar-group">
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
              </div>
              <span style={{ color: "var(--muted)" }}>{diagOpen ? "Hide ▲" : "Diagnostics ▼"}</span>
            </div>
            {diagOpen && (
              <div className="diag-list">
                {report.issues.length === 0 ? (
                  <div className="diag-item">All lattice bearings, crossings, and label clearances passed.</div>
                ) : (
                  report.issues.map((iss, idx) => (
                    <div key={idx} className="diag-item">
                      [{iss.severity}/{iss.code}] {iss.message}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>

        <Inspector
          spec={activeSpec}
          layout={layout}
          selection={selection}
          onSelect={setSelection}
          onCommitSpec={handleCommitSpec}
        />
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
