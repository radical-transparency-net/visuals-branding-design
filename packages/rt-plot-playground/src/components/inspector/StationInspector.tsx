import {
  DEFAULT_ICONS,
  DEFAULT_TOKENS,
  type CompassPos,
  type LabelStyle,
  type Station,
  type StationStyle,
  type TextAnchor,
  type VisualState,
} from "@radical-transparency/rt-plot";
import { addZone, deleteStation, renameStation, updateStation } from "../../core/mutations.js";
import {
  COMPASS_LIST,
  CommitTextInput,
  INDICATOR_PRESETS,
  NODE_TYPE_KEYS,
  parseCssClassInput,
  type InspectorPanelProps,
} from "./shared.js";

export function MultiStationInspector({
  spec,
  selectedIds,
  onSelect,
  onCommitSpec,
}: InspectorPanelProps & { selectedIds: string[] }) {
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
              onCommitSpec(res.spec);
              onSelect({ kind: "zone", id: res.zoneId });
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
              onCommitSpec(next);
              onSelect(null);
            }}
          >
            Delete Selected Stations
          </button>
        </div>
      </div>
    </aside>
  );
}

export function StationInspector({
  spec,
  station,
  familyKeys,
  labelActive,
  onSelect,
  onCommitSpec,
}: InspectorPanelProps & {
  station: Station;
  familyKeys: string[];
  labelActive: boolean;
}) {
  const st = station;
  const activeIndicator = st.indicator !== null && st.indicator !== false ? st.indicator : null;
  const activeIndIcon = activeIndicator?.icon ?? null;
  const activeIndTone = activeIndicator?.tone ?? "";
  const activeIndPos: CompassPos = activeIndicator?.pos ?? "NE";

  return (
    <aside className="pane-right" aria-label="Station Inspector">
      <div className="pane-header">
        <span className="pane-title">Station: {st.id}</span>
        <button type="button" className="btn" onClick={() => onSelect(null)}>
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
                  onCommitSpec(renamed);
                  onSelect({ kind: "station", id: nextId.trim() });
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
                  onCommitSpec(updateStation(spec, st.id, { col: Number(e.target.value) }), {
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
                  onCommitSpec(updateStation(spec, st.id, { row: Number(e.target.value) }), {
                    coalesceKey: `st-pos-${st.id}`,
                  })
                }
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="st-dom-id">HTML/SVG `id`</label>
              <CommitTextInput
                id="st-dom-id"
                value={st.htmlId ?? ""}
                placeholder="optional"
                onCommit={(val) =>
                  onCommitSpec(updateStation(spec, st.id, { htmlId: val.trim() || null }))
                }
              />
            </div>
            <div className="field">
              <label htmlFor="st-dom-class">CSS `class`</label>
              <CommitTextInput
                id="st-dom-class"
                value={st.cssClasses.join(" ")}
                placeholder="e.g. focus-node"
                onCommit={(val) =>
                  onCommitSpec(updateStation(spec, st.id, { cssClasses: parseCssClassInput(val) }))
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
                onClick={() => onCommitSpec(updateStation(spec, st.id, { nodeType: nt }))}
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
                  onCommitSpec(updateStation(spec, st.id, { style: e.target.value as StationStyle }))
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
                  onCommitSpec(updateStation(spec, st.id, { state: e.target.value as VisualState }))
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
          <h4>Status Indicator (`indicator`)</h4>
          <div className="indicator-grid" role="group" aria-label="Indicator icon presets">
            <button
              type="button"
              className={`indicator-btn ${st.indicator === null ? "active" : ""}`}
              aria-pressed={st.indicator === null}
              title={st.style === "missing" ? "Auto (? on missing)" : "None (auto)"}
              onClick={() => onCommitSpec(updateStation(spec, st.id, { indicator: null }))}
            >
              {st.style === "missing" ? "Auto ?" : "None"}
            </button>
            {(st.style === "missing" || st.indicator === false) && (
              <button
                type="button"
                className={`indicator-btn ${st.indicator === false ? "active" : ""}`}
                aria-pressed={st.indicator === false}
                title="Hide default missing '?' indicator (indicator: false)"
                onClick={() => onCommitSpec(updateStation(spec, st.id, { indicator: false }))}
              >
                Hide
              </button>
            )}
            {INDICATOR_PRESETS.map((p) => {
              const active = activeIndIcon === p.icon;
              return (
                <button
                  key={p.icon}
                  type="button"
                  className={`indicator-btn ${active ? "active" : ""}`}
                  aria-pressed={active}
                  aria-label={p.label}
                  title={p.label}
                  onClick={() =>
                    onCommitSpec(
                      updateStation(spec, st.id, {
                        indicator: { icon: p.icon, tone: activeIndTone || null, pos: activeIndPos },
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
                value={activeIndIcon ?? ""}
                onChange={(e) => {
                  const icon = e.target.value.trim();
                  onCommitSpec(
                    updateStation(spec, st.id, {
                      indicator: icon ? { icon, tone: activeIndTone || null, pos: activeIndPos } : null,
                    }),
                    { coalesceKey: `st-ip-${st.id}` },
                  );
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="st-ip-pos">Indicator Pos</label>
              <select
                id="st-ip-pos"
                disabled={st.indicator === null || st.indicator === false}
                value={activeIndPos}
                onChange={(e) => {
                  if (!activeIndIcon) return;
                  onCommitSpec(
                    updateStation(spec, st.id, {
                      indicator: {
                        icon: activeIndIcon,
                        tone: activeIndTone || null,
                        pos: e.target.value as CompassPos,
                      },
                    }),
                  );
                }}
              >
                {COMPASS_LIST.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="st-ip-tone">Indicator Tone</label>
            <select
              id="st-ip-tone"
              disabled={st.indicator === null || st.indicator === false}
              value={activeIndTone}
              onChange={(e) => {
                if (!activeIndIcon) return;
                onCommitSpec(
                  updateStation(spec, st.id, {
                    indicator: {
                      icon: activeIndIcon,
                      tone: e.target.value || null,
                      pos: activeIndPos,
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

        <div className="insp-section">
          <h4>
            Badge &amp; Label
            <button
              type="button"
              className={`btn ${labelActive ? "active" : ""}`}
              aria-pressed={labelActive}
              onClick={() =>
                onSelect({
                  kind: "station",
                  id: st.id,
                  labelActive: !labelActive,
                })
              }
              title="Show 8 compass ghosts on canvas"
            >
              {labelActive ? "Hide Ghosts" : "Place on Canvas"}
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
                  onCommitSpec(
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
                  onCommitSpec(
                    updateStation(spec, st.id, {
                      badgePos: e.target.value as CompassPos,
                      badgePosExplicit: true,
                    }),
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
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="st-label-text">Label Text (newline for multi-line)</label>
              <textarea
                id="st-label-text"
                value={st.label}
                onChange={(e) =>
                  onCommitSpec(updateStation(spec, st.id, { label: e.target.value }), {
                    coalesceKey: `st-lbl-${st.id}`,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="st-label-badge">Label Badge</label>
              <input
                id="st-label-badge"
                type="text"
                value={st.labelBadge ?? ""}
                placeholder="optional"
                onChange={(e) =>
                  onCommitSpec(
                    updateStation(spec, st.id, {
                      labelBadge: e.target.value.trim() ? e.target.value : null,
                    }),
                    { coalesceKey: `st-lbadge-${st.id}` },
                  )
                }
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="st-label-pos">Compass Pos</label>
              <select
                id="st-label-pos"
                value={st.labelPos ?? "N"}
                onChange={(e) =>
                  onCommitSpec(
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
                  onCommitSpec(
                    updateStation(spec, st.id, { labelStyle: e.target.value as LabelStyle }),
                  )
                }
              >
                <option value="normal">normal</option>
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
                  onCommitSpec(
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
                  onCommitSpec(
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
            onCommitSpec(deleteStation(spec, st.id));
            onSelect(null);
          }}
        >
          Delete Station
        </button>
      </div>
    </aside>
  );
}
