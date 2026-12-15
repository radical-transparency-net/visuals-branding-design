import {
  DEFAULT_ICONS,
  DEFAULT_TOKENS,
  effectiveTokens,
  parseLength,
  type Anchor,
  type ComputedLayout,
  type LabelStyle,
  type LengthValue,
  type MapSpec,
  type StationStyle,
  type TextAnchor,
  type VisualState,
} from "@radical-transparency/rt-plot";
import { useEffect, useState } from "react";
import {
  addAnchor,
  addZone,
  compactifyEdgeRoute,
  deleteAnchor,
  deleteBundleOverride,
  deleteCustomFamily,
  deleteEdge,
  deleteEdgeWaypoint,
  deleteStation,
  deleteZone,
  promoteWaypointToAnchor,
  renameAnchor,
  renameStation,
  renameZone,
  setEdgeDollarSpan,
  updateAnchorRaw,
  updateDiagramMeta,
  updateEdge,
  updateLayout,
  updateStation,
  updateZone,
  upsertBundleOverride,
  upsertCustomFamily,
} from "../core/mutations.js";
import { defaultZoneLabelOffsetPx } from "../core/zoneLabelMath.js";
import type { Selection } from "../types/selection.js";

interface CommitOptions {
  coalesceKey?: string;
}

interface InspectorProps {
  spec: MapSpec;
  layout: ComputedLayout;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  onCommitSpec: (spec: MapSpec, opts?: CommitOptions) => void;
}

const NODE_TYPE_KEYS = Object.keys(DEFAULT_TOKENS.nodeTypes);
const COMPASS_LIST = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const HEX_EDGES = ["E", "SE", "SW", "W", "NW", "NE"] as const;
const INFO_PILL_PRESETS: Array<{ icon: string; label: string; glyph: string }> = [
  { icon: "i", label: "Info (i)", glyph: "i" },
  { icon: "?", label: "Question (?)", glyph: "?" },
  { icon: "!", label: "Warning (!)", glyph: "!" },
  { icon: "check", label: "Verified (check)", glyph: "✓" },
  { icon: "x", label: "Error (x)", glyph: "×" },
  { icon: "lock", label: "Locked (lock)", glyph: "🔒" },
  { icon: "clock", label: "Pending (clock)", glyph: "◷" },
];
const EDGE_TYPE_PRESETS = [
  "rel/profile",
  "rel/type",
  "rel/schema:hasPart",
  "rel/alternate",
  "rel/self",
  "rel/canonical",
  "rel/cite-as",
  "rel/describedby",
  "rel/describes",
  "rel/service-desc",
  "rel/service-doc",
  "rel/collection",
  "rel/item",
  "rel/linkset",
  "rel/api-catalog",
  "rel/latest-version",
  "rel/version-history",
  "redirect/303",
  "robots/sitemap",
  "sitemap/loc",
  "rs/ln",
  "prov:wasInformedBy",
  "prov:wasAssociatedWith",
  "prov:used",
];

function CommitTextInput({
  id,
  value,
  onCommit,
  placeholder,
  maxLength,
}: {
  id?: string;
  value: string;
  onCommit: (next: string) => void;
  placeholder?: string;
  maxLength?: number;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <input
      id={id}
      type="text"
      value={draft}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function Inspector(props: InspectorProps) {
  const { spec, layout, selection } = props;
  const effTokens = effectiveTokens(spec, DEFAULT_TOKENS);
  const familyKeys = Object.keys(effTokens.families);
  const stationIds = Object.keys(spec.stations);
  const anchorIds = Object.keys(spec.anchors);

  const [newFamKey, setNewFamKey] = useState("custom_rel");
  const [newFamRel, setNewFamRel] = useState("prov:wasDerivedFrom");
  const [newStepStr, setNewStepStr] = useState("2E");

  // 1. Multi-station selection
  if (selection?.kind === "station" && selection.extraIds && selection.extraIds.length > 0) {
    const selectedIds = [selection.id, ...selection.extraIds];
    return (
      <aside className="pane-right" aria-label="Property Inspector">
        <div className="pane-header">
          <span className="pane-title">Multi-Station ({selectedIds.length})</span>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Selected Stations</h4>
            <div className="chip-list">
              {selectedIds.map((nid) => (
                <span key={nid} className="chip active">
                  {nid}
                </span>
              ))}
            </div>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                const res = addZone(spec, { shape: "hex_hull", nodes: selectedIds });
                props.onCommitSpec(res.spec);
                props.onSelect({ kind: "zone", id: res.zoneId });
              }}
            >
              Wrap in hex_hull Zone
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                let next = spec;
                for (const nid of selectedIds) next = deleteStation(next, nid);
                props.onCommitSpec(next);
                props.onSelect(null);
              }}
            >
              Delete Selected Stations
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // 2. Single Station Inspector
  if (selection?.kind === "station" && spec.stations[selection.id]) {
    const st = spec.stations[selection.id]!;
    const activeInfoPillIcon =
      st.infoPill !== null && st.infoPill !== false ? st.infoPill.icon : null;
    const activeInfoPillTone =
      st.infoPill !== null && st.infoPill !== false ? st.infoPill.tone ?? "" : "";

    return (
      <aside className="pane-right" aria-label="Station Inspector">
        <div className="pane-header">
          <span className="pane-title">Station: {st.id}</span>
          <button type="button" className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Identity &amp; Lattice</h4>
            <div className="field">
              <label htmlFor="st-id">Station ID</label>
              <CommitTextInput
                id="st-id"
                value={st.id}
                onCommit={(nextId) => {
                  const renamed = renameStation(spec, st.id, nextId);
                  if (renamed !== spec) {
                    props.onCommitSpec(renamed);
                    props.onSelect({ kind: "station", id: nextId.trim() });
                  }
                }}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="st-col">Col (X)</label>
                <input
                  id="st-col"
                  type="number"
                  step={1}
                  value={st.col}
                  onChange={(e) =>
                    props.onCommitSpec(updateStation(spec, st.id, { col: Number(e.target.value) }), {
                      coalesceKey: `st-pos-${st.id}`,
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="st-row">Row (Y)</label>
                <input
                  id="st-row"
                  type="number"
                  step={1}
                  value={st.row}
                  onChange={(e) =>
                    props.onCommitSpec(updateStation(spec, st.id, { row: Number(e.target.value) }), {
                      coalesceKey: `st-pos-${st.id}`,
                    })
                  }
                />
              </div>
            </div>
          </div>

          <div className="insp-section">
            <h4>Resource Type ({st.nodeType})</h4>
            <div className="icon-grid" role="group" aria-label="Resource type">
              {NODE_TYPE_KEYS.map((nt) => (
                <button
                  key={nt}
                  type="button"
                  className={`icon-btn ${st.nodeType === nt ? "active" : ""}`}
                  aria-pressed={st.nodeType === nt}
                  title={DEFAULT_TOKENS.nodeTypes[nt]?.label ?? nt}
                  onClick={() => props.onCommitSpec(updateStation(spec, st.id, { nodeType: nt }))}
                >
                  <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true">
                    <g
                      style={{ stroke: "currentColor", fill: "currentColor" }}
                      dangerouslySetInnerHTML={{
                        __html: (DEFAULT_ICONS[nt] ?? "")
                          .replaceAll('class="icon-stroke"', 'fill="none" stroke="currentColor"')
                          .replaceAll('class="icon-fill"', 'fill="currentColor"'),
                      }}
                    />
                  </svg>
                  <span>{nt}</span>
                </button>
              ))}
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="st-style">Modifier Style</label>
                <select
                  id="st-style"
                  value={st.style}
                  onChange={(e) =>
                    props.onCommitSpec(updateStation(spec, st.id, { style: e.target.value as StationStyle }))
                  }
                >
                  <option value="normal">normal</option>
                  <option value="hub">hub (+)</option>
                  <option value="deprecated">deprecated (-)</option>
                  <option value="missing">missing (?)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="st-state">Visual State</label>
                <select
                  id="st-state"
                  value={st.state}
                  onChange={(e) =>
                    props.onCommitSpec(updateStation(spec, st.id, { state: e.target.value as VisualState }))
                  }
                >
                  <option value="normal">normal</option>
                  <option value="dimmed">dimmed</option>
                  <option value="highlighted">highlighted</option>
                </select>
              </div>
            </div>
          </div>

          <div className="insp-section">
            <h4>Top-Right Info Pill (`info_pill`)</h4>
            <div className="info-pill-grid" role="group" aria-label="Info pill icon presets">
              <button
                type="button"
                className={`info-pill-btn ${st.infoPill === null ? "active" : ""}`}
                aria-pressed={st.infoPill === null}
                title={st.style === "missing" ? "Auto (? on missing)" : "None (auto)"}
                onClick={() => props.onCommitSpec(updateStation(spec, st.id, { infoPill: null }))}
              >
                {st.style === "missing" ? "Auto ?" : "None"}
              </button>
              {(st.style === "missing" || st.infoPill === false) && (
                <button
                  type="button"
                  className={`info-pill-btn ${st.infoPill === false ? "active" : ""}`}
                  aria-pressed={st.infoPill === false}
                  title="Hide default missing '?' pill (info_pill: false)"
                  onClick={() => props.onCommitSpec(updateStation(spec, st.id, { infoPill: false }))}
                >
                  Hide
                </button>
              )}
              {INFO_PILL_PRESETS.map((p) => {
                const active = activeInfoPillIcon === p.icon;
                return (
                  <button
                    key={p.icon}
                    type="button"
                    className={`info-pill-btn ${active ? "active" : ""}`}
                    aria-pressed={active}
                    aria-label={p.label}
                    title={p.label}
                    onClick={() =>
                      props.onCommitSpec(
                        updateStation(spec, st.id, {
                          infoPill: { icon: p.icon, tone: activeInfoPillTone || null },
                        }),
                      )
                    }
                  >
                    {p.glyph}
                  </button>
                );
              })}
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="st-ip-custom">Custom Symbol (1-2 chars)</label>
                <input
                  id="st-ip-custom"
                  type="text"
                  maxLength={8}
                  placeholder="e.g. i, v2, 1"
                  value={activeInfoPillIcon ?? ""}
                  onChange={(e) => {
                    const icon = e.target.value.trim();
                    props.onCommitSpec(
                      updateStation(spec, st.id, {
                        infoPill: icon ? { icon, tone: activeInfoPillTone || null } : null,
                      }),
                      { coalesceKey: `st-ip-${st.id}` },
                    );
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="st-ip-tone">Pill Tone</label>
                <select
                  id="st-ip-tone"
                  disabled={st.infoPill === null || st.infoPill === false}
                  value={activeInfoPillTone}
                  onChange={(e) => {
                    if (!activeInfoPillIcon) return;
                    props.onCommitSpec(
                      updateStation(spec, st.id, {
                        infoPill: {
                          icon: activeInfoPillIcon,
                          tone: e.target.value || null,
                        },
                      }),
                    );
                  }}
                >
                  <option value="">auto ({st.style === "missing" ? "muted" : "ink"})</option>
                  <option value="ink">ink (primary)</option>
                  <option value="muted">muted</option>
                  <option value="ok">ok (green)</option>
                  <option value="warn">warn (amber)</option>
                  <option value="danger">danger (red)</option>
                  {familyKeys.map((fk) => (
                    <option key={fk} value={fk}>
                      family: {fk}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="insp-section">
            <h4>
              Badge &amp; Label
              <button
                type="button"
                className={`btn ${selection.labelActive ? "active" : ""}`}
                aria-pressed={Boolean(selection.labelActive)}
                onClick={() =>
                  props.onSelect({
                    kind: "station",
                    id: st.id,
                    labelActive: !selection.labelActive,
                  })
                }
                title="Show 8 compass ghosts on canvas"
              >
                {selection.labelActive ? "Hide Ghosts" : "Place on Canvas"}
              </button>
            </h4>
            <div className="field-row">
              <div className="field">
                <label htmlFor="st-badge-text">Badge Text</label>
                <input
                  id="st-badge-text"
                  type="text"
                  value={st.badge ?? ""}
                  placeholder="none"
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateStation(spec, st.id, { badge: e.target.value ? e.target.value : null }),
                      { coalesceKey: `st-badge-${st.id}` },
                    )
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="st-badge-pos">Badge Position</label>
                <select
                  id="st-badge-pos"
                  value={st.badgePos}
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateStation(spec, st.id, { badgePos: e.target.value as "corner" | "top" }),
                    )
                  }
                >
                  <option value="corner">corner</option>
                  <option value="top">top (apex)</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="st-label-text">Label Text (newline for multi-line)</label>
              <textarea
                id="st-label-text"
                value={st.label}
                onChange={(e) =>
                  props.onCommitSpec(updateStation(spec, st.id, { label: e.target.value }), {
                    coalesceKey: `st-lbl-${st.id}`,
                  })
                }
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="st-label-pos">Compass Pos</label>
                <select
                  id="st-label-pos"
                  value={st.labelPos ?? "N"}
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateStation(spec, st.id, { labelPos: e.target.value, labelOffsetXY: null }),
                    )
                  }
                >
                  {COMPASS_LIST.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="st-label-style">Label Style</label>
                <select
                  id="st-label-style"
                  value={st.labelStyle}
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateStation(spec, st.id, { labelStyle: e.target.value as LabelStyle }),
                    )
                  }
                >
                  <option value="halo">halo</option>
                  <option value="pill">pill</option>
                </select>
              </div>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="st-label-align">Align</label>
                <select
                  id="st-label-align"
                  value={st.labelAnchor ?? ""}
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateStation(spec, st.id, {
                        labelAnchor: e.target.value ? (e.target.value as TextAnchor) : null,
                      }),
                    )
                  }
                >
                  <option value="">auto</option>
                  <option value="start">left</option>
                  <option value="middle">center</option>
                  <option value="end">right</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="st-label-max">Max Chars</label>
                <input
                  id="st-label-max"
                  type="number"
                  min={4}
                  placeholder="none"
                  value={st.labelMaxChars ?? ""}
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateStation(spec, st.id, {
                        labelMaxChars: e.target.value ? Number(e.target.value) : null,
                      }),
                    )
                  }
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn danger"
            onClick={() => {
              props.onCommitSpec(deleteStation(spec, st.id));
              props.onSelect(null);
            }}
          >
            Delete Station
          </button>
        </div>
      </aside>
    );
  }

  // 3. Edge Inspector
  if (selection?.kind === "edge" && spec.threads[selection.index]) {
    const th = spec.threads[selection.index]!;
    const rawRoute = th.rawRoute.length > 0 ? th.rawRoute : th.route.map(([c, r]) => [c, r]);
    let wpCounter = -1;

    return (
      <aside className="pane-right" aria-label="Edge Inspector">
        <div className="pane-header">
          <span className="pane-title">Edge #{th.index}</span>
          <button type="button" className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Endpoints &amp; Semantics</h4>
            <div className="field-row">
              <div className="field">
                <label htmlFor="edge-src">Source</label>
                <select
                  id="edge-src"
                  value={th.src}
                  onChange={(e) => props.onCommitSpec(updateEdge(spec, th.index, { src: e.target.value }))}
                >
                  {stationIds.map((nid) => (
                    <option key={nid} value={nid}>
                      {nid}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="edge-tgt">Target</label>
                <select
                  id="edge-tgt"
                  value={th.tgt}
                  onChange={(e) => props.onCommitSpec(updateEdge(spec, th.index, { tgt: e.target.value }))}
                >
                  {stationIds.map((nid) => (
                    <option key={nid} value={nid}>
                      {nid}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="edge-type">Edge Type (rel/..., CURIE, or ?/- suffix)</label>
              <input
                id="edge-type"
                type="text"
                list="edge-type-presets"
                value={th.rawType}
                onChange={(e) => {
                  try {
                    props.onCommitSpec(updateEdge(spec, th.index, { rawType: e.target.value }), {
                      coalesceKey: `edge-type-${th.index}`,
                    });
                  } catch {
                    // Wait until valid or family set
                  }
                }}
              />
              <datalist id="edge-type-presets">
                {EDGE_TYPE_PRESETS.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="edge-style">Line Style</label>
                <select
                  id="edge-style"
                  value={th.style}
                  onChange={(e) => props.onCommitSpec(updateEdge(spec, th.index, { style: e.target.value }))}
                >
                  <option value="declared">declared</option>
                  <option value="inferred">inferred (?)</option>
                  <option value="transport">transport</option>
                  <option value="deprecated">deprecated (-)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="edge-state">Visual State</label>
                <select
                  id="edge-state"
                  value={th.state}
                  onChange={(e) =>
                    props.onCommitSpec(updateEdge(spec, th.index, { state: e.target.value as VisualState }))
                  }
                >
                  <option value="normal">normal</option>
                  <option value="dimmed">dimmed</option>
                  <option value="highlighted">highlighted</option>
                </select>
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="edge-family">Family Override</label>
                <select
                  id="edge-family"
                  value={th.family}
                  onChange={(e) => props.onCommitSpec(updateEdge(spec, th.index, { family: e.target.value }))}
                >
                  {familyKeys.map((fk) => (
                    <option key={fk} value={fk}>
                      {fk}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="edge-params">Params</label>
                <input
                  id="edge-params"
                  type="text"
                  value={th.params ?? ""}
                  placeholder="e.g. type=text/html"
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateEdge(spec, th.index, { params: e.target.value || null }),
                      { coalesceKey: `edge-params-${th.index}` },
                    )
                  }
                />
              </div>
            </div>
          </div>

          <div className="insp-section">
            <h4>
              Route &amp; Lanes
              <button
                type="button"
                className="btn"
                onClick={() => props.onCommitSpec(compactifyEdgeRoute(spec, th.index, layout.gridR))}
                title="Convert coordinates to compact compass steps"
              >
                Compact
              </button>
            </h4>

            <div className="field-row">
              <div className="field">
                <label htmlFor="edge-lane-start">Lane Start</label>
                <input
                  id="edge-lane-start"
                  type="number"
                  step={0.25}
                  value={th.lane}
                  onChange={(e) =>
                    props.onCommitSpec(updateEdge(spec, th.index, { lane: Number(e.target.value) }), {
                      coalesceKey: `edge-lane-${th.index}`,
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="edge-lane-end">Lane End</label>
                <input
                  id="edge-lane-end"
                  type="number"
                  step={0.25}
                  value={th.laneEnd ?? th.lane}
                  onChange={(e) =>
                    props.onCommitSpec(updateEdge(spec, th.index, { laneEnd: Number(e.target.value) }), {
                      coalesceKey: `edge-lane-end-${th.index}`,
                    })
                  }
                />
              </div>
            </div>

            {rawRoute.map((step, rIdx) => {
              const isDollar = step === "$";
              if (!isDollar) wpCounter++;
              const curWp = wpCounter;
              const isAnchorRef = typeof step === "string" && step.startsWith("@");
              const stepText = Array.isArray(step) ? `${step[0]}, ${step[1]}` : String(step);

              return (
                <div key={rIdx} className="route-step-row">
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", minWidth: 22 }}>
                    {isDollar ? "$" : `#${curWp}`}
                  </span>
                  <input
                    type="text"
                    aria-label={isDollar ? "Inline label span marker" : `Route step ${curWp}`}
                    value={stepText}
                    readOnly={isDollar}
                    style={{
                      flex: 1,
                      fontFamily: "var(--font-mono)",
                      fontSize: "0.72rem",
                      padding: "0.22rem 0.35rem",
                      border: "1px solid var(--border)",
                      borderRadius: 4,
                      background: "var(--surface)",
                      color: "var(--ink)",
                    }}
                    onBlur={(e) => {
                      if (isDollar) return;
                      const v = e.target.value.trim();
                      if (v === stepText) return;
                      const nextRaw = [...rawRoute];
                      if (v.includes(",")) {
                        const parts = v.split(",").map((p) => Number(p.trim()));
                        if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
                          nextRaw[rIdx] = [parts[0], parts[1]];
                          props.onCommitSpec(updateEdge(spec, th.index, { rawRoute: nextRaw }));
                        }
                      } else if (v) {
                        nextRaw[rIdx] = v;
                        try {
                          props.onCommitSpec(updateEdge(spec, th.index, { rawRoute: nextRaw }));
                        } catch {
                          // ignore invalid intermediate token
                        }
                      }
                    }}
                  />
                  {!isDollar && !isAnchorRef && (
                    <button
                      type="button"
                      className="btn"
                      aria-label={`Promote waypoint ${curWp} to anchor`}
                      title="Promote waypoint to reusable @anchor"
                      onClick={() => {
                        const res = promoteWaypointToAnchor(spec, th.index, curWp);
                        props.onCommitSpec(res.spec);
                      }}
                    >
                      @
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn danger"
                    aria-label={`Remove route step ${isDollar ? "$" : curWp}`}
                    title="Remove step"
                    onClick={() => {
                      if (isDollar) {
                        props.onCommitSpec(setEdgeDollarSpan(spec, th.index, null));
                      } else {
                        props.onCommitSpec(deleteEdgeWaypoint(spec, th.index, curWp));
                      }
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}

            <div className="route-step-row">
              <input
                type="text"
                aria-label="New route step"
                value={newStepStr}
                placeholder="e.g. 2NE, @anchor, or $"
                style={{
                  flex: 1,
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.72rem",
                  padding: "0.22rem 0.35rem",
                  border: "1px solid var(--border)",
                  borderRadius: 4,
                  background: "var(--surface)",
                  color: "var(--ink)",
                }}
                onChange={(e) => setNewStepStr(e.target.value)}
              />
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const v = newStepStr.trim();
                  if (!v) return;
                  try {
                    const nextStep = v.includes(",")
                      ? v.split(",").map((p) => Number(p.trim()))
                      : v;
                    props.onCommitSpec(updateEdge(spec, th.index, { rawRoute: [...rawRoute, nextStep] }));
                  } catch {
                    // ignore invalid
                  }
                }}
              >
                + Step
              </button>
            </div>
          </div>

          <div className="insp-section">
            <h4>
              Edge Label &amp; Bundling
              <button
                type="button"
                className={`btn ${selection.labelActive ? "active" : ""}`}
                aria-pressed={Boolean(selection.labelActive)}
                onClick={() =>
                  props.onSelect({
                    kind: "edge",
                    index: th.index,
                    labelActive: !selection.labelActive,
                  })
                }
                title="Show span & side ghosts on canvas"
              >
                {selection.labelActive ? "Hide Ghosts" : "Place on Canvas"}
              </button>
            </h4>
            <label className="check-row" htmlFor="edge-lbl-suppress">
              <input
                id="edge-lbl-suppress"
                type="checkbox"
                checked={th.label === ""}
                onChange={(e) =>
                  props.onCommitSpec(
                    updateEdge(spec, th.index, {
                      label: e.target.checked ? "" : th.rawType.replace("/", "="),
                    }),
                  )
                }
              />
              Suppress label (`label: false`)
            </label>
            {th.label !== "" && (
              <>
                <div className="field">
                  <label htmlFor="edge-lbl-text">Text</label>
                  <input
                    id="edge-lbl-text"
                    type="text"
                    value={th.label}
                    onChange={(e) =>
                      props.onCommitSpec(updateEdge(spec, th.index, { label: e.target.value }), {
                        coalesceKey: `edge-lbl-${th.index}`,
                      })
                    }
                  />
                </div>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="edge-lbl-style">Style</label>
                    <select
                      id="edge-lbl-style"
                      value={th.labelStyle}
                      onChange={(e) =>
                        props.onCommitSpec(
                          updateEdge(spec, th.index, { labelStyle: e.target.value as LabelStyle }),
                        )
                      }
                    >
                      <option value="halo">halo</option>
                      <option value="pill">pill</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="edge-lbl-side">Side</label>
                    <select
                      id="edge-lbl-side"
                      value={th.labelSide}
                      onChange={(e) =>
                        props.onCommitSpec(updateEdge(spec, th.index, { labelSide: e.target.value }))
                      }
                    >
                      <option value="top">top</option>
                      <option value="bottom">bottom</option>
                      <option value="left">left</option>
                      <option value="right">right</option>
                    </select>
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="edge-lbl-at">At (0..1)</label>
                    <input
                      id="edge-lbl-at"
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={th.labelAt}
                      onChange={(e) =>
                        props.onCommitSpec(updateEdge(spec, th.index, { labelAt: Number(e.target.value) }), {
                          coalesceKey: `edge-at-${th.index}`,
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edge-lbl-offset">Offset</label>
                    <input
                      id="edge-lbl-offset"
                      type="text"
                      value={String(th.labelOffset)}
                      onChange={(e) =>
                        props.onCommitSpec(
                          updateEdge(spec, th.index, { labelOffset: e.target.value as LengthValue }),
                          { coalesceKey: `edge-off-${th.index}` },
                        )
                      }
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="edge-lbl-bundle">Bundle Group</label>
                    <input
                      id="edge-lbl-bundle"
                      type="text"
                      value={th.labelBundle === null ? "false" : th.labelBundle}
                      placeholder="auto | false | group_id"
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        props.onCommitSpec(
                          updateEdge(spec, th.index, {
                            labelBundle: v === "false" ? null : v || "auto",
                          }),
                          { coalesceKey: `edge-bundle-${th.index}` },
                        );
                      }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edge-lbl-seg">Span ($) Index</label>
                    <input
                      id="edge-lbl-seg"
                      type="number"
                      min={0}
                      placeholder="auto"
                      value={th.labelSeg ?? ""}
                      onChange={(e) =>
                        props.onCommitSpec(
                          setEdgeDollarSpan(
                            spec,
                            th.index,
                            e.target.value === "" ? null : Number(e.target.value),
                          ),
                        )
                      }
                    />
                  </div>
                </div>
                <label className="check-row" htmlFor="edge-lbl-rotate">
                  <input
                    id="edge-lbl-rotate"
                    type="checkbox"
                    checked={th.labelRotate}
                    onChange={(e) =>
                      props.onCommitSpec(updateEdge(spec, th.index, { labelRotate: e.target.checked }))
                    }
                  />
                  Rotate along span bearing
                </label>
              </>
            )}
          </div>

          <button
            type="button"
            className="btn danger"
            onClick={() => {
              props.onCommitSpec(deleteEdge(spec, th.index));
              props.onSelect(null);
            }}
          >
            Delete Edge
          </button>
        </div>
      </aside>
    );
  }

  // 4. Anchor Inspector
  if (selection?.kind === "anchor" && spec.anchors[selection.id]) {
    const anc: Anchor = spec.anchors[selection.id]!;
    const isRel =
      typeof anc.raw === "object" && anc.raw !== null && !Array.isArray(anc.raw) && "from" in anc.raw;
    const relObj = isRel ? (anc.raw as { from: string; step?: string; steps?: string[] }) : null;

    return (
      <aside className="pane-right" aria-label="Anchor Inspector">
        <div className="pane-header">
          <span className="pane-title">Anchor @{anc.id}</span>
          <button type="button" className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Routing Anchor</h4>
            <div className="field">
              <label htmlFor="anc-id">Anchor ID</label>
              <CommitTextInput
                id="anc-id"
                value={anc.id}
                onCommit={(nextId) => {
                  const renamed = renameAnchor(spec, anc.id, nextId);
                  if (renamed !== spec) {
                    props.onCommitSpec(renamed);
                    props.onSelect({ kind: "anchor", id: nextId.trim() });
                  }
                }}
              />
            </div>

            <div className="segmented" role="group" aria-label="Anchor positioning mode">
              <button
                type="button"
                className={!isRel ? "active" : ""}
                aria-pressed={!isRel}
                onClick={() => props.onCommitSpec(updateAnchorRaw(spec, anc.id, [anc.col, anc.row]))}
              >
                Absolute [col, row]
              </button>
              <button
                type="button"
                className={isRel ? "active" : ""}
                aria-pressed={isRel}
                onClick={() => {
                  const firstSt = stationIds[0];
                  if (firstSt) {
                    props.onCommitSpec(
                      updateAnchorRaw(spec, anc.id, { from: firstSt, step: "2E" }),
                    );
                  }
                }}
              >
                Relative from station
              </button>
            </div>

            {!isRel ? (
              <div className="field-row">
                <div className="field">
                  <label htmlFor="anc-col">Col</label>
                  <input
                    id="anc-col"
                    type="number"
                    value={anc.col}
                    onChange={(e) =>
                      props.onCommitSpec(updateAnchorRaw(spec, anc.id, [Number(e.target.value), anc.row]), {
                        coalesceKey: `anc-pos-${anc.id}`,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="anc-row">Row</label>
                  <input
                    id="anc-row"
                    type="number"
                    value={anc.row}
                    onChange={(e) =>
                      props.onCommitSpec(updateAnchorRaw(spec, anc.id, [anc.col, Number(e.target.value)]), {
                        coalesceKey: `anc-pos-${anc.id}`,
                      })
                    }
                  />
                </div>
              </div>
            ) : (
              relObj && (
                <>
                  <div className="field">
                    <label htmlFor="anc-from">From Station</label>
                    <select
                      id="anc-from"
                      value={relObj.from}
                      onChange={(e) =>
                        props.onCommitSpec(updateAnchorRaw(spec, anc.id, { ...relObj, from: e.target.value }))
                      }
                    >
                      {stationIds.map((nid) => (
                        <option key={nid} value={nid}>
                          {nid}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="anc-steps">Steps (comma-separated, e.g. 3NW)</label>
                    <CommitTextInput
                      id="anc-steps"
                      value={(relObj.steps ?? (relObj.step ? [relObj.step] : [])).join(", ")}
                      onCommit={(txt) => {
                        const steps = txt
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean);
                        if (steps.length === 1) {
                          props.onCommitSpec(updateAnchorRaw(spec, anc.id, { from: relObj.from, step: steps[0] }));
                        } else if (steps.length > 1) {
                          props.onCommitSpec(updateAnchorRaw(spec, anc.id, { from: relObj.from, steps }));
                        }
                      }}
                    />
                  </div>
                </>
              )
            )}
          </div>

          <button
            type="button"
            className="btn danger"
            onClick={() => {
              props.onCommitSpec(deleteAnchor(spec, anc.id));
              props.onSelect(null);
            }}
          >
            Delete Anchor (Inline Coordinates)
          </button>
        </div>
      </aside>
    );
  }

  // 5. Zone Inspector
  const foundZone = selection?.kind === "zone" ? spec.zones.find((z) => z.id === selection.id) : undefined;
  if (selection?.kind === "zone" && foundZone) {
    const zraw = foundZone.raw;
    const zShape = String(zraw.shape ?? "hex_hull") as "hex_hull" | "hex" | "rect";
    const zNodes = new Set((zraw.nodes as string[] | undefined) ?? []);
    const zStyle = String(zraw.label_style ?? (zraw.label_badge ? "split_pill" : "text"));
    const zSide = (String(zraw.label_side ?? "inside") === "outside" ? "outside" : "inside") as "inside" | "outside";
    const dxCell = Math.sqrt(3) * layout.gridR;
    const defaultOff = Math.round(
      defaultZoneLabelOffsetPx(zStyle, zSide, layout.textScale, zShape === "rect" ? "rect" : "poly"),
    );
    const curOffPx =
      zraw.label_offset !== undefined
        ? Math.round(parseLength(zraw.label_offset as LengthValue, dxCell))
        : defaultOff;
    const curAt = Number(zraw.label_t ?? 0.5);

    return (
      <aside className="pane-right" aria-label="Zone Inspector">
        <div className="pane-header">
          <span className="pane-title">Zone: {foundZone.id}</span>
          <button type="button" className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Geometry</h4>
            <div className="field">
              <label htmlFor="zone-id">Zone ID</label>
              <CommitTextInput
                id="zone-id"
                value={foundZone.id}
                onCommit={(nextId) => {
                  const renamed = renameZone(spec, foundZone.id, nextId);
                  if (renamed !== spec) {
                    props.onCommitSpec(renamed);
                    props.onSelect({ kind: "zone", id: nextId.trim(), labelActive: selection.labelActive });
                  }
                }}
              />
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="zone-shape">Shape</label>
                <select
                  id="zone-shape"
                  value={zShape}
                  onChange={(e) => {
                    const nextShape = e.target.value as "hex_hull" | "hex" | "rect";
                    if (nextShape === "hex_hull") {
                      props.onCommitSpec(
                        updateZone(spec, foundZone.id, {
                          shape: "hex_hull",
                          nodes: stationIds.slice(0, 2),
                          pad: "0.9dx",
                          center: undefined,
                          radius: undefined,
                        }),
                      );
                    } else if (nextShape === "hex") {
                      props.onCommitSpec(
                        updateZone(spec, foundZone.id, {
                          shape: "hex",
                          center: [4, 4],
                          radius: "2dx",
                          nodes: undefined,
                        }),
                      );
                    } else {
                      props.onCommitSpec(
                        updateZone(spec, foundZone.id, {
                          shape: "rect",
                          cells: [2, 2, 6, 6],
                          nodes: undefined,
                          center: undefined,
                        }),
                      );
                    }
                  }}
                >
                  <option value="hex_hull">hex_hull</option>
                  <option value="hex">hex</option>
                  <option value="rect">rect</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="zone-shade">Shade Tier</label>
                <select
                  id="zone-shade"
                  value={Number(zraw.shade ?? 0)}
                  onChange={(e) =>
                    props.onCommitSpec(updateZone(spec, foundZone.id, { shade: Number(e.target.value) }))
                  }
                >
                  <option value={0}>0 (subtle)</option>
                  <option value={1}>1 (medium)</option>
                  <option value={2}>2 (strong)</option>
                </select>
              </div>
            </div>

            {zShape === "hex_hull" && (
              <>
                <div className="field">
                  <label htmlFor="zone-pad">Padding (`px` or `dx`)</label>
                  <CommitTextInput
                    id="zone-pad"
                    value={String(zraw.pad ?? "1dx")}
                    onCommit={(val) => props.onCommitSpec(updateZone(spec, foundZone.id, { pad: val }))}
                  />
                </div>
                <div className="field">
                  <label>Enclosed Stations</label>
                  <div className="chip-list" role="group" aria-label="Enclosed stations">
                    {stationIds.map((nid) => {
                      const active = zNodes.has(nid);
                      return (
                        <button
                          key={nid}
                          type="button"
                          className={`chip ${active ? "active" : ""}`}
                          aria-pressed={active}
                          onClick={() => {
                            const next = new Set(zNodes);
                            if (active) next.delete(nid);
                            else next.add(nid);
                            if (next.size > 0) {
                              props.onCommitSpec(
                                updateZone(spec, foundZone.id, { nodes: Array.from(next) }),
                              );
                            }
                          }}
                        >
                          {nid}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {zShape === "hex" && (
              <div className="field-row">
                <div className="field">
                  <label htmlFor="zone-center">Center [c, r]</label>
                  <CommitTextInput
                    id="zone-center"
                    value={((zraw.center as number[] | undefined) ?? [0, 0]).join(", ")}
                    onCommit={(txt) => {
                      const pts = txt.split(",").map((s) => Number(s.trim()));
                      if (pts.length === 2 && pts.every(Number.isFinite)) {
                        props.onCommitSpec(updateZone(spec, foundZone.id, { center: pts }));
                      }
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="zone-radius">Radius</label>
                  <CommitTextInput
                    id="zone-radius"
                    value={String(zraw.radius ?? "2dx")}
                    onCommit={(val) => props.onCommitSpec(updateZone(spec, foundZone.id, { radius: val }))}
                  />
                </div>
              </div>
            )}

            {zShape === "rect" && (
              <div className="field">
                <label htmlFor="zone-cells">Cells [c0, r0, c1, r1]</label>
                <CommitTextInput
                  id="zone-cells"
                  value={((zraw.cells as number[] | undefined) ?? [0, 0, 4, 4]).join(", ")}
                  onCommit={(txt) => {
                    const pts = txt.split(",").map((s) => Number(s.trim()));
                    if (pts.length === 4 && pts.every(Number.isFinite)) {
                      props.onCommitSpec(updateZone(spec, foundZone.id, { cells: pts }));
                    }
                  }}
                />
              </div>
            )}
          </div>

          <div className="insp-section">
            <h4>
              Tint, State &amp; Header
              <button
                type="button"
                className={`btn ${selection.labelActive ? "active" : ""}`}
                aria-pressed={Boolean(selection.labelActive)}
                onClick={() =>
                  props.onSelect({
                    kind: "zone",
                    id: foundZone.id,
                    labelActive: !selection.labelActive,
                  })
                }
                title="Show edge×side placement ghosts on canvas"
              >
                {selection.labelActive ? "Hide Ghosts" : "Place on Canvas"}
              </button>
            </h4>
            <div className="field-row">
              <div className="field">
                <label htmlFor="zone-family">Family Tint</label>
                <select
                  id="zone-family"
                  value={String(zraw.family ?? "")}
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateZone(spec, foundZone.id, { family: e.target.value || undefined }),
                    )
                  }
                >
                  <option value="">monochrome</option>
                  {familyKeys.map((fk) => (
                    <option key={fk} value={fk}>
                      {fk}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="zone-state">State</label>
                <select
                  id="zone-state"
                  value={String(zraw.state ?? "normal")}
                  onChange={(e) => props.onCommitSpec(updateZone(spec, foundZone.id, { state: e.target.value }))}
                >
                  <option value="normal">normal</option>
                  <option value="dimmed">dimmed</option>
                  <option value="highlighted">highlighted</option>
                </select>
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="zone-lbl-text">Label Text</label>
                <input
                  id="zone-lbl-text"
                  type="text"
                  value={String(zraw.label ?? "")}
                  onChange={(e) =>
                    props.onCommitSpec(updateZone(spec, foundZone.id, { label: e.target.value }), {
                      coalesceKey: `z-lbl-${foundZone.id}`,
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="zone-lbl-badge">Split Badge</label>
                <input
                  id="zone-lbl-badge"
                  type="text"
                  value={String(zraw.label_badge ?? "")}
                  placeholder="e.g. RT-P03"
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateZone(spec, foundZone.id, {
                        label_badge: e.target.value || undefined,
                        label_style: e.target.value ? "split_pill" : zraw.label_style,
                      }),
                      { coalesceKey: `z-badge-${foundZone.id}` },
                    )
                  }
                />
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="zone-lbl-style">Label Style</label>
                <select
                  id="zone-lbl-style"
                  value={String(zraw.label_style ?? "text")}
                  onChange={(e) =>
                    props.onCommitSpec(updateZone(spec, foundZone.id, { label_style: e.target.value }))
                  }
                >
                  <option value="text">text</option>
                  <option value="split_pill">split_pill</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="zone-lbl-side">Side</label>
                <select
                  id="zone-lbl-side"
                  value={zSide}
                  onChange={(e) =>
                    props.onCommitSpec(updateZone(spec, foundZone.id, { label_side: e.target.value }))
                  }
                >
                  <option value="inside">inside</option>
                  <option value="outside">outside</option>
                </select>
              </div>
            </div>

            {zShape !== "rect" ? (
              <>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="zone-lbl-edge">Hex Edge</label>
                    <select
                      id="zone-lbl-edge"
                      value={String(zraw.label_edge ?? "NE")}
                      onChange={(e) =>
                        props.onCommitSpec(updateZone(spec, foundZone.id, { label_edge: e.target.value }))
                      }
                    >
                      {HEX_EDGES.map((ed) => (
                        <option key={ed} value={ed}>
                          {ed}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="zone-lbl-align">Align</label>
                    <select
                      id="zone-lbl-align"
                      value={String(zraw.label_anchor ?? "middle")}
                      onChange={(e) =>
                        props.onCommitSpec(
                          updateZone(spec, foundZone.id, {
                            label_anchor: e.target.value === "middle" ? undefined : e.target.value,
                          }),
                        )
                      }
                    >
                      <option value="middle">center</option>
                      <option value="start">left</option>
                      <option value="end">right</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="zone-lbl-at-range">Along Edge (`at`: {curAt.toFixed(2)})</label>
                  <input
                    id="zone-lbl-at-range"
                    type="range"
                    min={0.05}
                    max={0.95}
                    step={0.05}
                    value={curAt}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      props.onCommitSpec(
                        updateZone(spec, foundZone.id, {
                          label_t: Math.abs(val - 0.5) < 0.01 ? undefined : val,
                        }),
                        { coalesceKey: `z-at-${foundZone.id}` },
                      );
                    }}
                  />
                </div>

                <div className="field">
                  <label htmlFor="zone-lbl-offset-range">Offset ({curOffPx}px)</label>
                  <div className="field-row">
                    <input
                      id="zone-lbl-offset-range"
                      type="range"
                      min={0}
                      max={80}
                      step={1}
                      value={Math.max(0, Math.min(80, curOffPx))}
                      onChange={(e) => {
                        const px = Number(e.target.value);
                        props.onCommitSpec(
                          updateZone(spec, foundZone.id, {
                            label_offset: px === defaultOff ? undefined : `${px}px`,
                          }),
                          { coalesceKey: `z-off-${foundZone.id}` },
                        );
                      }}
                    />
                    <CommitTextInput
                      id="zone-lbl-offset-text"
                      value={zraw.label_offset != null ? String(zraw.label_offset) : ""}
                      placeholder="auto"
                      onCommit={(val) =>
                        props.onCommitSpec(
                          updateZone(spec, foundZone.id, { label_offset: val ? val : undefined }),
                        )
                      }
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="field-row">
                <div className="field">
                  <label htmlFor="zone-rect-pos">Corner</label>
                  <select
                    id="zone-rect-pos"
                    value={String(zraw.label_pos ?? "BL")}
                    onChange={(e) =>
                      props.onCommitSpec(updateZone(spec, foundZone.id, { label_pos: e.target.value }))
                    }
                  >
                    <option value="TL">TL (top-left)</option>
                    <option value="TR">TR (top-right)</option>
                    <option value="BL">BL (bottom-left)</option>
                    <option value="BR">BR (bottom-right)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="zone-rect-offset">Offset</label>
                  <CommitTextInput
                    id="zone-rect-offset"
                    value={zraw.label_offset != null ? String(zraw.label_offset) : ""}
                    placeholder="auto"
                    onCommit={(val) =>
                      props.onCommitSpec(
                        updateZone(spec, foundZone.id, { label_offset: val ? val : undefined }),
                      )
                    }
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn danger"
            onClick={() => {
              props.onCommitSpec(deleteZone(spec, foundZone.id));
              props.onSelect(null);
            }}
          >
            Delete Zone
          </button>
        </div>
      </aside>
    );
  }

  // 6. Bundle Override Inspector
  const foundBundle =
    selection?.kind === "bundle" ? layout.bundleLabels.find((b) => b.id === selection.id) : undefined;
  if (selection?.kind === "bundle" && foundBundle) {
    const bOv = spec.bundles[foundBundle.id];
    return (
      <aside className="pane-right" aria-label="Bundle Inspector">
        <div className="pane-header">
          <span className="pane-title">Bundle ({foundBundle.count})</span>
          <button type="button" className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>{foundBundle.id}</h4>
            <div className="field">
              <label htmlFor="bundle-text">Override Base Text</label>
              <CommitTextInput
                id="bundle-text"
                value={bOv?.text ?? ""}
                placeholder={foundBundle.label.text}
                onCommit={(txt) =>
                  props.onCommitSpec(
                    upsertBundleOverride(spec, foundBundle.id, { text: txt ? txt : null }),
                  )
                }
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="bundle-at">At (0..1)</label>
                <input
                  id="bundle-at"
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={bOv?.at ?? 0.5}
                  onChange={(e) =>
                    props.onCommitSpec(
                      upsertBundleOverride(spec, foundBundle.id, { at: Number(e.target.value) }),
                      { coalesceKey: `bundle-at-${foundBundle.id}` },
                    )
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="bundle-offset">Offset</label>
                <CommitTextInput
                  id="bundle-offset"
                  value={bOv?.offset != null ? String(bOv.offset) : "0px"}
                  onCommit={(val) =>
                    props.onCommitSpec(upsertBundleOverride(spec, foundBundle.id, { offset: val }))
                  }
                />
              </div>
            </div>
            <div className="field">
              <label>Member Edges (click to edit)</label>
              <div className="chip-list">
                {foundBundle.threadIndices.map((idx) => {
                  const th = spec.threads[idx];
                  if (!th) return null;
                  return (
                    <button
                      key={idx}
                      type="button"
                      className="chip"
                      onClick={() => props.onSelect({ kind: "edge", index: idx })}
                    >
                      #{idx} {th.src}→{th.tgt}
                    </button>
                  );
                })}
              </div>
            </div>
            {bOv && (
              <button
                type="button"
                className="btn danger"
                onClick={() => props.onCommitSpec(deleteBundleOverride(spec, foundBundle.id))}
              >
                Reset Bundle Override
              </button>
            )}
          </div>
        </div>
      </aside>
    );
  }

  // 7. Default Diagram / Layout / Families / Anchors / Zones Inspector
  return (
    <aside className="pane-right" aria-label="Diagram Inspector">
      <div className="pane-header">
        <span className="pane-title">Diagram &amp; Layout</span>
      </div>
      <div className="inspector-scroll">
        <div className="insp-section">
          <h4>Metadata</h4>
          <div className="field">
            <label htmlFor="meta-id">Map ID</label>
            <CommitTextInput
              id="meta-id"
              value={spec.id}
              onCommit={(id) => props.onCommitSpec(updateDiagramMeta(spec, { id }))}
            />
          </div>
          <div className="field">
            <label htmlFor="meta-title">Title</label>
            <CommitTextInput
              id="meta-title"
              value={spec.title}
              onCommit={(title) => props.onCommitSpec(updateDiagramMeta(spec, { title }))}
            />
          </div>
        </div>

        <div className="insp-section">
          <h4>Layout &amp; Labeling</h4>
          <div className="field-row">
            <div className="field">
              <label htmlFor="lay-spacing">Spacing</label>
              <input
                id="lay-spacing"
                type="number"
                min={0.5}
                max={2.5}
                step={0.05}
                value={spec.layout.spacing}
                onChange={(e) =>
                  props.onCommitSpec(updateLayout(spec, { spacing: Number(e.target.value) || 1.0 }), {
                    coalesceKey: "lay-spacing",
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="lay-text-scale">Text Scale</label>
              <input
                id="lay-text-scale"
                type="number"
                min={0.6}
                max={2.0}
                step={0.05}
                value={spec.layout.textScale}
                onChange={(e) =>
                  props.onCommitSpec(updateLayout(spec, { textScale: Number(e.target.value) || 1.0 }), {
                    coalesceKey: "lay-text-scale",
                  })
                }
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="lay-label-style">Default Label Style</label>
              <select
                id="lay-label-style"
                value={spec.layout.labelStyle}
                onChange={(e) =>
                  props.onCommitSpec(updateLayout(spec, { labelStyle: e.target.value as LabelStyle }))
                }
              >
                <option value="halo">halo</option>
                <option value="pill">pill</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="lay-bundle-labels">Bulk Bundle Labels</label>
              <select
                id="lay-bundle-labels"
                value={spec.layout.bundleLabels}
                onChange={(e) =>
                  props.onCommitSpec(
                    updateLayout(spec, { bundleLabels: e.target.value as "false" | "auto" }),
                  )
                }
              >
                <option value="false">false</option>
                <option value="auto">auto (×N)</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="lay-margin">Margin (top, right, bottom, left)</label>
            <CommitTextInput
              id="lay-margin"
              value={spec.layout.margin.join(", ")}
              onCommit={(txt) => {
                const parts = txt.split(",").map((s) => s.trim()).filter(Boolean);
                if (parts.length === 1) {
                  props.onCommitSpec(
                    updateLayout(spec, { margin: [parts[0]!, parts[0]!, parts[0]!, parts[0]!] }),
                  );
                } else if (parts.length === 4) {
                  props.onCommitSpec(
                    updateLayout(spec, { margin: [parts[0]!, parts[1]!, parts[2]!, parts[3]!] }),
                  );
                }
              }}
            />
          </div>
        </div>

        <div className="insp-section">
          <h4>
            Anchors ({anchorIds.length})
            <button
              type="button"
              className="btn"
              onClick={() => {
                let i = 1;
                while (`anchor_${i}` in spec.anchors) i++;
                const aid = `anchor_${i}`;
                props.onCommitSpec(addAnchor(spec, aid, 2, 2));
                props.onSelect({ kind: "anchor", id: aid });
              }}
            >
              + Add
            </button>
          </h4>
          <div className="chip-list">
            {anchorIds.map((aid) => (
              <button
                key={aid}
                type="button"
                className="chip"
                onClick={() => props.onSelect({ kind: "anchor", id: aid })}
              >
                @{aid}
              </button>
            ))}
          </div>
        </div>

        <div className="insp-section">
          <h4>
            Zones ({spec.zones.length})
            <button
              type="button"
              className="btn"
              onClick={() => {
                const res = addZone(spec, {
                  shape: stationIds.length > 0 ? "hex_hull" : "rect",
                  nodes: stationIds.slice(0, 2),
                });
                props.onCommitSpec(res.spec);
                props.onSelect({ kind: "zone", id: res.zoneId });
              }}
            >
              + Add
            </button>
          </h4>
          <div className="chip-list">
            {spec.zones.map((zn) => (
              <button
                key={zn.id}
                type="button"
                className="chip"
                onClick={() => props.onSelect({ kind: "zone", id: zn.id })}
              >
                {zn.id}
              </button>
            ))}
          </div>
        </div>

        <div className="insp-section">
          <h4>Custom Families ({Object.keys(spec.customFamilies).length})</h4>
          {Object.entries(spec.customFamilies).map(([fk, fam]) => (
            <div key={fk} className="route-step-row">
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", flex: 1 }}>
                {fk} ({(fam.relations ?? []).join(", ")})
              </span>
              <button
                type="button"
                className="btn danger"
                aria-label={`Remove custom family ${fk}`}
                onClick={() => props.onCommitSpec(deleteCustomFamily(spec, fk))}
              >
                ×
              </button>
            </div>
          ))}
          <div className="field-row">
            <input
              type="text"
              aria-label="Custom family key"
              value={newFamKey}
              placeholder="family key"
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.72rem",
                padding: "0.24rem",
                border: "1px solid var(--border)",
                borderRadius: 4,
                background: "var(--surface)",
                color: "var(--ink)",
              }}
              onChange={(e) => setNewFamKey(e.target.value)}
            />
            <input
              type="text"
              aria-label="Custom family relation"
              value={newFamRel}
              placeholder="relation"
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.72rem",
                padding: "0.24rem",
                border: "1px solid var(--border)",
                borderRadius: 4,
                background: "var(--surface)",
                color: "var(--ink)",
              }}
              onChange={(e) => setNewFamRel(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const fk = newFamKey.trim();
              const rel = newFamRel.trim();
              if (!fk || !rel) return;
              props.onCommitSpec(
                upsertCustomFamily(spec, fk, {
                  label: fk,
                  relations: [rel],
                  light: "#7a3b8c",
                  dark: "#c98bdb",
                }),
              );
            }}
          >
            + Register Custom Family
          </button>
        </div>
      </div>
    </aside>
  );
}
