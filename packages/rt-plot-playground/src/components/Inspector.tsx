import {
  DEFAULT_ICONS,
  DEFAULT_TOKENS,
  effectiveTokens,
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
import type { Selection } from "../types/selection.js";

interface InspectorProps {
  spec: MapSpec;
  layout: ComputedLayout;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  onCommitSpec: (spec: MapSpec) => void;
}

const NODE_TYPE_KEYS = Object.keys(DEFAULT_TOKENS.nodeTypes);
const COMPASS_LIST = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const HEX_EDGES = ["E", "SE", "SW", "W", "NW", "NE"] as const;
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
  value,
  onCommit,
  placeholder,
}: {
  value: string;
  onCommit: (next: string) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <input
      type="text"
      value={draft}
      placeholder={placeholder}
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
    return (
      <aside className="pane-right" aria-label="Station Inspector">
        <div className="pane-header">
          <span className="pane-title">Station: {st.id}</span>
          <button className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Identity &amp; Lattice</h4>
            <div className="field">
              <label>Station ID</label>
              <CommitTextInput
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
                <label>Col (X)</label>
                <input
                  type="number"
                  step={1}
                  value={st.col}
                  onChange={(e) =>
                    props.onCommitSpec(updateStation(spec, st.id, { col: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="field">
                <label>Row (Y)</label>
                <input
                  type="number"
                  step={1}
                  value={st.row}
                  onChange={(e) =>
                    props.onCommitSpec(updateStation(spec, st.id, { row: Number(e.target.value) }))
                  }
                />
              </div>
            </div>
          </div>

          <div className="insp-section">
            <h4>Resource Type ({st.nodeType})</h4>
            <div className="icon-grid">
              {NODE_TYPE_KEYS.map((nt) => (
                <button
                  key={nt}
                  className={`icon-btn ${st.nodeType === nt ? "active" : ""}`}
                  title={DEFAULT_TOKENS.nodeTypes[nt]?.label ?? nt}
                  onClick={() => props.onCommitSpec(updateStation(spec, st.id, { nodeType: nt }))}
                >
                  <svg width="20" height="20" viewBox="-10 -10 20 20">
                    <g
                      style={{ stroke: "currentColor", fill: "currentColor" }}
                      dangerouslySetInnerHTML={{
                        __html: (DEFAULT_ICONS[nt] ?? "")
                          .replaceAll('class="icon-stroke"', 'fill="none" stroke="currentColor"')
                          .replaceAll('class="icon-fill"', 'fill="currentColor"'),
                      }}
                    />
                  </svg>
                  <span>{nt.slice(0, 6)}</span>
                </button>
              ))}
            </div>
            <div className="field-row">
              <div className="field">
                <label>Modifier Style</label>
                <select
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
                <label>Visual State</label>
                <select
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
            <h4>Badge &amp; Label</h4>
            <div className="field-row">
              <div className="field">
                <label>Badge Text</label>
                <input
                  type="text"
                  value={st.badge ?? ""}
                  placeholder="none"
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateStation(spec, st.id, { badge: e.target.value ? e.target.value : null }),
                    )
                  }
                />
              </div>
              <div className="field">
                <label>Badge Position</label>
                <select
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
              <label>Label Text (use Shift+Enter / newline for multi-line)</label>
              <textarea
                value={st.label}
                onChange={(e) => props.onCommitSpec(updateStation(spec, st.id, { label: e.target.value }))}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label>Compass Pos</label>
                <select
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
                <label>Label Style</label>
                <select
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
                <label>Align</label>
                <select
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
                <label>Max Chars</label>
                <input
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
          <button className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Endpoints &amp; Semantics</h4>
            <div className="field-row">
              <div className="field">
                <label>Source</label>
                <select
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
                <label>Target</label>
                <select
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
              <label>Edge Type (rel/..., CURIE, or ?/- suffix)</label>
              <input
                type="text"
                list="edge-type-presets"
                value={th.rawType}
                onChange={(e) => {
                  try {
                    props.onCommitSpec(updateEdge(spec, th.index, { rawType: e.target.value }));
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
                <label>Line Style</label>
                <select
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
                <label>Visual State</label>
                <select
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
                <label>Family Override</label>
                <select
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
                <label>Params</label>
                <input
                  type="text"
                  value={th.params ?? ""}
                  placeholder="e.g. type=text/html"
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateEdge(spec, th.index, { params: e.target.value || null }),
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
                className="btn"
                onClick={() => props.onCommitSpec(compactifyEdgeRoute(spec, th.index, layout.gridR))}
                title="Convert coordinates to compact compass steps"
              >
                Compact
              </button>
            </h4>

            <div className="field-row">
              <div className="field">
                <label>Lane Start</label>
                <input
                  type="number"
                  step={0.25}
                  value={th.lane}
                  onChange={(e) => props.onCommitSpec(updateEdge(spec, th.index, { lane: Number(e.target.value) }))}
                />
              </div>
              <div className="field">
                <label>Lane End</label>
                <input
                  type="number"
                  step={0.25}
                  value={th.laneEnd ?? th.lane}
                  onChange={(e) =>
                    props.onCommitSpec(updateEdge(spec, th.index, { laneEnd: Number(e.target.value) }))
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
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.7rem", minWidth: 20 }}>
                    {isDollar ? "$" : `#${curWp}`}
                  </span>
                  <input
                    type="text"
                    value={stepText}
                    readOnly={isDollar}
                    style={{
                      flex: 1,
                      fontFamily: "var(--font-mono)",
                      fontSize: "0.72rem",
                      padding: "0.2rem 0.35rem",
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
                      className="btn"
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
                    className="btn danger"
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
            <h4>Edge Label &amp; Bundling</h4>
            <label className="check-row">
              <input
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
                  <label>Text</label>
                  <input
                    type="text"
                    value={th.label}
                    onChange={(e) => props.onCommitSpec(updateEdge(spec, th.index, { label: e.target.value }))}
                  />
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>Style</label>
                    <select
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
                    <label>Side</label>
                    <select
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
                    <label>At (0..1)</label>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={th.labelAt}
                      onChange={(e) =>
                        props.onCommitSpec(updateEdge(spec, th.index, { labelAt: Number(e.target.value) }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Offset</label>
                    <input
                      type="text"
                      value={String(th.labelOffset)}
                      onChange={(e) =>
                        props.onCommitSpec(
                          updateEdge(spec, th.index, { labelOffset: e.target.value as LengthValue }),
                        )
                      }
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>Bundle Group</label>
                    <input
                      type="text"
                      value={th.labelBundle === null ? "false" : th.labelBundle}
                      placeholder="auto | false | group_id"
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        props.onCommitSpec(
                          updateEdge(spec, th.index, {
                            labelBundle: v === "false" ? null : v || "auto",
                          }),
                        );
                      }}
                    />
                  </div>
                  <div className="field">
                    <label>Span ($) Index</label>
                    <input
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
                <label className="check-row">
                  <input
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
          <button className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Routing Anchor</h4>
            <div className="field">
              <label>Anchor ID</label>
              <CommitTextInput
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

            <div className="segmented">
              <button
                className={!isRel ? "active" : ""}
                onClick={() => props.onCommitSpec(updateAnchorRaw(spec, anc.id, [anc.col, anc.row]))}
              >
                Absolute [col, row]
              </button>
              <button
                className={isRel ? "active" : ""}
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
                  <label>Col</label>
                  <input
                    type="number"
                    value={anc.col}
                    onChange={(e) =>
                      props.onCommitSpec(updateAnchorRaw(spec, anc.id, [Number(e.target.value), anc.row]))
                    }
                  />
                </div>
                <div className="field">
                  <label>Row</label>
                  <input
                    type="number"
                    value={anc.row}
                    onChange={(e) =>
                      props.onCommitSpec(updateAnchorRaw(spec, anc.id, [anc.col, Number(e.target.value)]))
                    }
                  />
                </div>
              </div>
            ) : (
              relObj && (
                <>
                  <div className="field">
                    <label>From Station</label>
                    <select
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
                    <label>Steps (comma-separated, e.g. 3NW)</label>
                    <CommitTextInput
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

    return (
      <aside className="pane-right" aria-label="Zone Inspector">
        <div className="pane-header">
          <span className="pane-title">Zone: {foundZone.id}</span>
          <button className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>Geometry</h4>
            <div className="field">
              <label>Zone ID</label>
              <CommitTextInput
                value={foundZone.id}
                onCommit={(nextId) => {
                  const renamed = renameZone(spec, foundZone.id, nextId);
                  if (renamed !== spec) {
                    props.onCommitSpec(renamed);
                    props.onSelect({ kind: "zone", id: nextId.trim() });
                  }
                }}
              />
            </div>

            <div className="field-row">
              <div className="field">
                <label>Shape</label>
                <select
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
                <label>Shade Tier</label>
                <select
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
                  <label>Padding (`px` or `dx`)</label>
                  <CommitTextInput
                    value={String(zraw.pad ?? "1dx")}
                    onCommit={(val) => props.onCommitSpec(updateZone(spec, foundZone.id, { pad: val }))}
                  />
                </div>
                <div className="field">
                  <label>Enclosed Stations</label>
                  <div className="chip-list">
                    {stationIds.map((nid) => {
                      const active = zNodes.has(nid);
                      return (
                        <button
                          key={nid}
                          className={`chip ${active ? "active" : ""}`}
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
                  <label>Center [c, r]</label>
                  <CommitTextInput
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
                  <label>Radius</label>
                  <CommitTextInput
                    value={String(zraw.radius ?? "2dx")}
                    onCommit={(val) => props.onCommitSpec(updateZone(spec, foundZone.id, { radius: val }))}
                  />
                </div>
              </div>
            )}

            {zShape === "rect" && (
              <div className="field">
                <label>Cells [c0, r0, c1, r1]</label>
                <CommitTextInput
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
            <h4>Tint, State &amp; Header</h4>
            <div className="field-row">
              <div className="field">
                <label>Family Tint</label>
                <select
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
                <label>State</label>
                <select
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
                <label>Label Text</label>
                <input
                  type="text"
                  value={String(zraw.label ?? "")}
                  onChange={(e) => props.onCommitSpec(updateZone(spec, foundZone.id, { label: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>Split Badge</label>
                <input
                  type="text"
                  value={String(zraw.label_badge ?? "")}
                  placeholder="e.g. RT-P03"
                  onChange={(e) =>
                    props.onCommitSpec(
                      updateZone(spec, foundZone.id, {
                        label_badge: e.target.value || undefined,
                        label_style: e.target.value ? "split_pill" : zraw.label_style,
                      }),
                    )
                  }
                />
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label>Label Style</label>
                <select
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
                <label>Side</label>
                <select
                  value={String(zraw.label_side ?? "inside")}
                  onChange={(e) =>
                    props.onCommitSpec(updateZone(spec, foundZone.id, { label_side: e.target.value }))
                  }
                >
                  <option value="inside">inside</option>
                  <option value="outside">outside</option>
                </select>
              </div>
            </div>

            {zShape !== "rect" && (
              <div className="field-row">
                <div className="field">
                  <label>Hex Edge</label>
                  <select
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
                  <label>Offset</label>
                  <CommitTextInput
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
          <button className="btn" onClick={() => props.onSelect(null)}>
            Done
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="insp-section">
            <h4>{foundBundle.id}</h4>
            <div className="field">
              <label>Override Base Text</label>
              <CommitTextInput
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
                <label>At (0..1)</label>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={bOv?.at ?? 0.5}
                  onChange={(e) =>
                    props.onCommitSpec(
                      upsertBundleOverride(spec, foundBundle.id, { at: Number(e.target.value) }),
                    )
                  }
                />
              </div>
              <div className="field">
                <label>Offset</label>
                <CommitTextInput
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
            <label>Map ID</label>
            <CommitTextInput
              value={spec.id}
              onCommit={(id) => props.onCommitSpec(updateDiagramMeta(spec, { id }))}
            />
          </div>
          <div className="field">
            <label>Title</label>
            <CommitTextInput
              value={spec.title}
              onCommit={(title) => props.onCommitSpec(updateDiagramMeta(spec, { title }))}
            />
          </div>
        </div>

        <div className="insp-section">
          <h4>Layout &amp; Labeling</h4>
          <div className="field-row">
            <div className="field">
              <label>Spacing</label>
              <input
                type="number"
                min={0.5}
                max={2.5}
                step={0.05}
                value={spec.layout.spacing}
                onChange={(e) =>
                  props.onCommitSpec(updateLayout(spec, { spacing: Number(e.target.value) || 1.0 }))
                }
              />
            </div>
            <div className="field">
              <label>Text Scale</label>
              <input
                type="number"
                min={0.6}
                max={2.0}
                step={0.05}
                value={spec.layout.textScale}
                onChange={(e) =>
                  props.onCommitSpec(updateLayout(spec, { textScale: Number(e.target.value) || 1.0 }))
                }
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label>Default Label Style</label>
              <select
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
              <label>Bulk Bundle Labels</label>
              <select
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
            <label>Margin (top, right, bottom, left)</label>
            <CommitTextInput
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
                className="btn danger"
                onClick={() => props.onCommitSpec(deleteCustomFamily(spec, fk))}
              >
                ×
              </button>
            </div>
          ))}
          <div className="field-row">
            <input
              type="text"
              value={newFamKey}
              placeholder="family key"
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.72rem",
                padding: "0.22rem",
                border: "1px solid var(--border)",
                borderRadius: 4,
                background: "var(--surface)",
                color: "var(--ink)",
              }}
              onChange={(e) => setNewFamKey(e.target.value)}
            />
            <input
              type="text"
              value={newFamRel}
              placeholder="relation"
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.72rem",
                padding: "0.22rem",
                border: "1px solid var(--border)",
                borderRadius: 4,
                background: "var(--surface)",
                color: "var(--ink)",
              }}
              onChange={(e) => setNewFamRel(e.target.value)}
            />
          </div>
          <button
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
