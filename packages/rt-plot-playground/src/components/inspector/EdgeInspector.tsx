import type {
  ComputedLayout,
  LabelStyle,
  LengthValue,
  Thread,
  VisualState,
} from "@radical-transparency/rt-plot";
import { useState } from "react";
import {
  compactifyEdgeRoute,
  deleteEdge,
  deleteEdgeWaypoint,
  setEdgeDollarSpan,
  updateEdge,
} from "../../core/mutations.js";
import {
  CommitTextInput,
  EDGE_TYPE_PRESETS,
  parseCssClassInput,
  type InspectorPanelProps,
} from "./shared.js";

export function EdgeInspector({
  spec,
  layout,
  thread,
  stationIds,
  familyKeys,
  labelActive,
  onSelect,
  onCommitSpec,
}: InspectorPanelProps & {
  layout: ComputedLayout;
  thread: Thread;
  stationIds: string[];
  familyKeys: string[];
  labelActive: boolean;
}) {
  const [newStepStr, setNewStepStr] = useState("2E");
  const th = thread;
  const tl = layout.threads[th.index];
  const activeBundle = tl?.bundleId ? layout.bundleLabels.find((b) => b.id === tl.bundleId) : undefined;
  const isBundleLead = activeBundle ? activeBundle.threadIndices[0] === th.index : false;
  const rawRoute = th.rawRoute.length > 0 ? th.rawRoute : th.route.map(([c, r]) => [c, r]);
  let wpCounter = -1;

  return (
    <aside className="pane-right" aria-label="Edge Inspector">
      <div className="pane-header">
        <span className="pane-title">Edge #{th.index}</span>
        <button type="button" className="btn" onClick={() => onSelect(null)}>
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
                onChange={(e) => onCommitSpec(updateEdge(spec, th.index, { src: e.target.value }))}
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
                onChange={(e) => onCommitSpec(updateEdge(spec, th.index, { tgt: e.target.value }))}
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
                  onCommitSpec(updateEdge(spec, th.index, { rawType: e.target.value }), {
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
                onChange={(e) => onCommitSpec(updateEdge(spec, th.index, { style: e.target.value }))}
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
                  onCommitSpec(updateEdge(spec, th.index, { state: e.target.value as VisualState }))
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
                onChange={(e) => onCommitSpec(updateEdge(spec, th.index, { family: e.target.value }))}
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
                  onCommitSpec(
                    updateEdge(spec, th.index, { params: e.target.value || null }),
                    { coalesceKey: `edge-params-${th.index}` },
                  )
                }
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="edge-dom-id">HTML/SVG `id`</label>
              <CommitTextInput
                id="edge-dom-id"
                value={th.htmlId ?? ""}
                placeholder="optional"
                onCommit={(val) =>
                  onCommitSpec(updateEdge(spec, th.index, { htmlId: val.trim() || null }))
                }
              />
            </div>
            <div className="field">
              <label htmlFor="edge-dom-class">CSS `class`</label>
              <CommitTextInput
                id="edge-dom-class"
                value={th.cssClasses.join(" ")}
                placeholder="e.g. critical-edge"
                onCommit={(val) =>
                  onCommitSpec(updateEdge(spec, th.index, { cssClasses: parseCssClassInput(val) }))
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
              onClick={() => onCommitSpec(compactifyEdgeRoute(spec, th.index, layout.gridR))}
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
                  onCommitSpec(updateEdge(spec, th.index, { lane: Number(e.target.value) }), {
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
                  onCommitSpec(updateEdge(spec, th.index, { laneEnd: Number(e.target.value) }), {
                    coalesceKey: `edge-lane-end-${th.index}`,
                  })
                }
              />
            </div>
          </div>

          {rawRoute.map((step, rIdx) => {
            const isDollar = step === "$";
            const isGap = step === "..";
            const isMarker = isDollar || isGap;
            if (!isMarker) wpCounter++;
            const curWp = wpCounter;
            const stepText = Array.isArray(step) ? `${step[0]}, ${step[1]}` : String(step);

            return (
              <div key={rIdx} className="route-step-row">
                <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", minWidth: 22 }}>
                  {isDollar ? "$" : isGap ? ".." : `#${curWp}`}
                </span>
                <input
                  type="text"
                  aria-label={
                    isDollar
                      ? "Inline label span marker"
                      : isGap
                        ? "Bridge marker"
                        : `Route step ${curWp}`
                  }
                  value={stepText}
                  readOnly={isMarker}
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
                    if (isMarker) return;
                    const v = e.target.value.trim();
                    if (v === stepText) return;
                    const nextRaw = [...rawRoute];
                    if (v.includes(",")) {
                      const parts = v.split(",").map((p) => Number(p.trim()));
                      if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
                        nextRaw[rIdx] = [parts[0], parts[1]];
                        onCommitSpec(updateEdge(spec, th.index, { rawRoute: nextRaw }));
                      }
                    } else if (v) {
                      nextRaw[rIdx] = v;
                      try {
                        onCommitSpec(updateEdge(spec, th.index, { rawRoute: nextRaw }));
                      } catch {
                        // ignore invalid intermediate token
                      }
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn danger"
                  aria-label={`Remove route step ${isDollar ? "$" : isGap ? ".." : curWp}`}
                  title="Remove step"
                  onClick={() => {
                    if (isDollar) {
                      onCommitSpec(setEdgeDollarSpan(spec, th.index, null));
                    } else if (isGap) {
                      const nextRaw = [...rawRoute];
                      nextRaw.splice(rIdx, 1);
                      onCommitSpec(updateEdge(spec, th.index, { rawRoute: nextRaw }));
                    } else {
                      onCommitSpec(deleteEdgeWaypoint(spec, th.index, curWp));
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
              placeholder="e.g. 2NE, .., or $"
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
                  const nextStep = v.includes(",") ? v.split(",").map((p) => Number(p.trim())) : v;
                  onCommitSpec(updateEdge(spec, th.index, { rawRoute: [...rawRoute, nextStep] }));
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
              className={`btn ${labelActive ? "active" : ""}`}
              aria-pressed={labelActive}
              onClick={() =>
                onSelect({
                  kind: "edge",
                  index: th.index,
                  labelActive: !labelActive,
                })
              }
              title="Show span & side ghosts on canvas"
            >
              {labelActive ? "Hide Ghosts" : "Place on Canvas"}
            </button>
          </h4>
          {activeBundle && (
            <div className="field" style={{ fontSize: "0.75rem", color: "var(--muted)", marginBottom: "0.5rem" }}>
              Bundled ({activeBundle.count} edges) ·{" "}
              {isBundleLead ? (
                <span>Lead edge controls shared bundle placement, style &amp; count.</span>
              ) : (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    onSelect({ kind: "edge", index: activeBundle.threadIndices[0]!, labelActive })
                  }
                >
                  Select lead edge #{activeBundle.threadIndices[0]}
                </button>
              )}
            </div>
          )}
          <label className="check-row" htmlFor="edge-lbl-suppress">
            <input
              id="edge-lbl-suppress"
              type="checkbox"
              checked={th.label === "" && th.labelBadge === null}
              onChange={(e) =>
                onCommitSpec(
                  updateEdge(spec, th.index, {
                    label: e.target.checked ? "" : th.rawType.replace("/", "="),
                    ...(e.target.checked ? { labelBadge: null } : {}),
                  }),
                )
              }
            />
            Suppress label (`label: false`)
          </label>
          {(th.label !== "" || th.labelBadge !== null) && (
            <>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="edge-lbl-text">Text</label>
                  <input
                    id="edge-lbl-text"
                    type="text"
                    value={th.label}
                    onChange={(e) =>
                      onCommitSpec(updateEdge(spec, th.index, { label: e.target.value }), {
                        coalesceKey: `edge-lbl-${th.index}`,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="edge-lbl-badge">Badge</label>
                  <input
                    id="edge-lbl-badge"
                    type="text"
                    value={th.labelBadge ?? ""}
                    placeholder="optional"
                    onChange={(e) =>
                      onCommitSpec(
                        updateEdge(spec, th.index, {
                          labelBadge: e.target.value.trim() ? e.target.value : null,
                        }),
                        { coalesceKey: `edge-badge-${th.index}` },
                      )
                    }
                  />
                </div>
              </div>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="edge-lbl-style">Style</label>
                  <select
                    id="edge-lbl-style"
                    value={th.labelStyle}
                    onChange={(e) =>
                      onCommitSpec(
                        updateEdge(spec, th.index, { labelStyle: e.target.value as LabelStyle }),
                      )
                    }
                  >
                    <option value="pill">pill</option>
                    <option value="normal">normal</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="edge-lbl-side">Side</label>
                  <select
                    id="edge-lbl-side"
                    value={th.labelSide}
                    onChange={(e) =>
                      onCommitSpec(updateEdge(spec, th.index, { labelSide: e.target.value }))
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
                      onCommitSpec(updateEdge(spec, th.index, { labelAt: Number(e.target.value) }), {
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
                      onCommitSpec(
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
                      onCommitSpec(
                        updateEdge(spec, th.index, {
                          labelBundle: v === "false" ? null : v || "auto",
                        }),
                        { coalesceKey: `edge-bundle-${th.index}` },
                      );
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="edge-lbl-count">Bundle Count</label>
                  <input
                    id="edge-lbl-count"
                    type="text"
                    value={th.labelCount === false ? "false" : th.labelCount === null ? "" : String(th.labelCount)}
                    placeholder="auto (or false)"
                    onChange={(e) => {
                      const v = e.target.value.trim();
                      let nextCount: number | false | null = null;
                      if (v === "false") nextCount = false;
                      else if (v !== "" && Number.isFinite(Number(v))) nextCount = Number(v);
                      onCommitSpec(
                        updateEdge(spec, th.index, { labelCount: nextCount }),
                        { coalesceKey: `edge-count-${th.index}` },
                      );
                    }}
                  />
                </div>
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
                    onCommitSpec(
                      setEdgeDollarSpan(
                        spec,
                        th.index,
                        e.target.value === "" ? null : Number(e.target.value),
                      ),
                    )
                  }
                />
              </div>
              <label className="check-row" htmlFor="edge-lbl-rotate">
                <input
                  id="edge-lbl-rotate"
                  type="checkbox"
                  checked={th.labelRotate}
                  onChange={(e) =>
                    onCommitSpec(updateEdge(spec, th.index, { labelRotate: e.target.checked }))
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
            onCommitSpec(deleteEdge(spec, th.index));
            onSelect(null);
          }}
        >
          Delete Edge
        </button>
      </div>
    </aside>
  );
}
