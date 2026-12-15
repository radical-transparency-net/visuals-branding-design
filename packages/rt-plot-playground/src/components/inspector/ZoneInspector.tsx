import { parseLength, type ComputedLayout, type LengthValue, type Zone } from "@radical-transparency/rt-plot";
import { deleteZone, renameZone, updateZone } from "../../core/mutations.js";
import { defaultZoneLabelOffsetPx } from "../../core/zoneLabelMath.js";
import {
  COMPASS_LIST,
  CommitTextInput,
  HEX_EDGES,
  parseCssClassInput,
  type InspectorPanelProps,
} from "./shared.js";

export function ZoneInspector({
  spec,
  layout,
  zone,
  stationIds,
  familyKeys,
  labelActive,
  onSelect,
  onCommitSpec,
}: InspectorPanelProps & {
  layout: ComputedLayout;
  zone: Zone;
  stationIds: string[];
  familyKeys: string[];
  labelActive: boolean;
}) {
  const zraw = zone.raw;
  const zShape = String(zraw.shape ?? "hex_hull") as "hex_hull" | "hex" | "rect";
  const zNodes = new Set((zraw.nodes as string[] | undefined) ?? []);
  const zStyle = String(zraw.label_style ?? (zraw.label_badge ? "split_pill" : "text"));
  const zSide = (String(zraw.label_side ?? "inside") === "outside" ? "outside" : "inside") as
    | "inside"
    | "outside";
  const dxCell = Math.sqrt(3) * layout.gridR;
  const defaultOff = Math.round(
    defaultZoneLabelOffsetPx(zStyle, zSide, layout.textScale, zShape === "rect" ? "rect" : "poly"),
  );
  const curOffPx =
    zraw.label_offset !== undefined
      ? Math.round(parseLength(zraw.label_offset as LengthValue, dxCell))
      : defaultOff;
  const curAt = Number(zraw.label_t ?? 0.5);
  const curRot = zraw.label_rotate !== undefined ? Boolean(zraw.label_rotate) : true;

  return (
    <aside className="pane-right" aria-label="Zone Inspector">
      <div className="pane-header">
        <span className="pane-title">Zone: {zone.id}</span>
        <button type="button" className="btn" onClick={() => onSelect(null)}>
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
              value={zone.id}
              onCommit={(nextId) => {
                const renamed = renameZone(spec, zone.id, nextId);
                if (renamed !== spec) {
                  onCommitSpec(renamed);
                  onSelect({ kind: "zone", id: nextId.trim(), labelActive });
                }
              }}
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="zone-dom-id">HTML/SVG `id`</label>
              <CommitTextInput
                id="zone-dom-id"
                value={zone.htmlId ?? ""}
                placeholder="optional"
                onCommit={(val) =>
                  onCommitSpec(updateZone(spec, zone.id, {}, { htmlId: val.trim() || null }))
                }
              />
            </div>
            <div className="field">
              <label htmlFor="zone-dom-class">CSS `class`</label>
              <CommitTextInput
                id="zone-dom-class"
                value={zone.cssClasses.join(" ")}
                placeholder="e.g. step-zone"
                onCommit={(val) =>
                  onCommitSpec(updateZone(spec, zone.id, {}, { cssClasses: parseCssClassInput(val) }))
                }
              />
            </div>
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
                    onCommitSpec(
                      updateZone(spec, zone.id, {
                        shape: "hex_hull",
                        nodes: stationIds.slice(0, 2),
                        pad: "0.9dx",
                        center: undefined,
                        radius: undefined,
                      }),
                    );
                  } else if (nextShape === "hex") {
                    onCommitSpec(
                      updateZone(spec, zone.id, {
                        shape: "hex",
                        center: [4, 4],
                        radius: "2dx",
                        nodes: undefined,
                      }),
                    );
                  } else {
                    onCommitSpec(
                      updateZone(spec, zone.id, {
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
                  onCommitSpec(updateZone(spec, zone.id, { shade: Number(e.target.value) }))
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
                  onCommit={(val) => onCommitSpec(updateZone(spec, zone.id, { pad: val }))}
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
                            onCommitSpec(updateZone(spec, zone.id, { nodes: Array.from(next) }));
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
                      onCommitSpec(updateZone(spec, zone.id, { center: pts }));
                    }
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="zone-radius">Radius</label>
                <CommitTextInput
                  id="zone-radius"
                  value={String(zraw.radius ?? "2dx")}
                  onCommit={(val) => onCommitSpec(updateZone(spec, zone.id, { radius: val }))}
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
                    onCommitSpec(updateZone(spec, zone.id, { cells: pts }));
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
              className={`btn ${labelActive ? "active" : ""}`}
              aria-pressed={labelActive}
              onClick={() =>
                onSelect({
                  kind: "zone",
                  id: zone.id,
                  labelActive: !labelActive,
                })
              }
              title="Show edge×side placement ghosts on canvas"
            >
              {labelActive ? "Hide Ghosts" : "Place on Canvas"}
            </button>
          </h4>
          <div className="field-row">
            <div className="field">
              <label htmlFor="zone-family">Family Tint</label>
              <select
                id="zone-family"
                value={String(zraw.family ?? "")}
                onChange={(e) =>
                  onCommitSpec(updateZone(spec, zone.id, { family: e.target.value || undefined }))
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
                onChange={(e) => onCommitSpec(updateZone(spec, zone.id, { state: e.target.value }))}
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
                  onCommitSpec(updateZone(spec, zone.id, { label: e.target.value }), {
                    coalesceKey: `z-lbl-${zone.id}`,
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
                  onCommitSpec(
                    updateZone(spec, zone.id, {
                      label_badge: e.target.value || undefined,
                      label_style: e.target.value ? "split_pill" : zraw.label_style,
                    }),
                    { coalesceKey: `z-badge-${zone.id}` },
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
                  onCommitSpec(updateZone(spec, zone.id, { label_style: e.target.value }))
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
                  onCommitSpec(updateZone(spec, zone.id, { label_side: e.target.value }))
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
                      onCommitSpec(updateZone(spec, zone.id, { label_edge: e.target.value }))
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
                      onCommitSpec(
                        updateZone(spec, zone.id, {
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
                    onCommitSpec(
                      updateZone(spec, zone.id, {
                        label_t: Math.abs(val - 0.5) < 0.01 ? undefined : val,
                      }),
                      { coalesceKey: `z-at-${zone.id}` },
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
                      onCommitSpec(
                        updateZone(spec, zone.id, {
                          label_offset: px === defaultOff ? undefined : `${px}px`,
                        }),
                        { coalesceKey: `z-off-${zone.id}` },
                      );
                    }}
                  />
                  <CommitTextInput
                    id="zone-lbl-offset-text"
                    value={zraw.label_offset != null ? String(zraw.label_offset) : ""}
                    placeholder="auto"
                    onCommit={(val) =>
                      onCommitSpec(
                        updateZone(spec, zone.id, { label_offset: val ? val : undefined }),
                      )
                    }
                  />
                </div>
              </div>

              <label className="check-row" htmlFor="zone-lbl-rotate">
                <input
                  id="zone-lbl-rotate"
                  type="checkbox"
                  checked={curRot}
                  onChange={(e) =>
                    onCommitSpec(
                      updateZone(spec, zone.id, { label_rotate: e.target.checked ? undefined : false }),
                    )
                  }
                />
                Rotate along hex edge
              </label>
            </>
          ) : (
            <div className="field-row">
              <div className="field">
                <label htmlFor="zone-rect-pos">Compass Pos</label>
                <select
                  id="zone-rect-pos"
                  value={String(zraw.label_pos ?? "SW")}
                  onChange={(e) =>
                    onCommitSpec(updateZone(spec, zone.id, { label_pos: e.target.value }))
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
                <label htmlFor="zone-rect-offset">Offset</label>
                <CommitTextInput
                  id="zone-rect-offset"
                  value={zraw.label_offset != null ? String(zraw.label_offset) : ""}
                  placeholder="auto"
                  onCommit={(val) =>
                    onCommitSpec(updateZone(spec, zone.id, { label_offset: val ? val : undefined }))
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
            onCommitSpec(deleteZone(spec, zone.id));
            onSelect(null);
          }}
        >
          Delete Zone
        </button>
      </div>
    </aside>
  );
}
