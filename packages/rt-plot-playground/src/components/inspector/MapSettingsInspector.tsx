import type { LabelStyle } from "@radical-transparency/rt-plot";
import { useState } from "react";
import {
  addAnchor,
  addZone,
  deleteCustomFamily,
  updateDiagramMeta,
  updateLayout,
  upsertCustomFamily,
} from "../../core/mutations.js";
import { CommitTextInput, parseCssClassInput, type InspectorPanelProps } from "./shared.js";

export function MapSettingsInspector({
  spec,
  stationIds,
  anchorIds,
  onSelect,
  onCommitSpec,
}: InspectorPanelProps & {
  stationIds: string[];
  anchorIds: string[];
}) {
  const [newFamKey, setNewFamKey] = useState("custom_rel");
  const [newFamType, setNewFamType] = useState("prov:wasDerivedFrom");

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
              onCommit={(id) => onCommitSpec(updateDiagramMeta(spec, { id }))}
            />
          </div>
          <div className="field">
            <label htmlFor="meta-title">Title</label>
            <CommitTextInput
              id="meta-title"
              value={spec.title}
              onCommit={(title) => onCommitSpec(updateDiagramMeta(spec, { title }))}
            />
          </div>
          <div className="field">
            <label htmlFor="meta-class">Root SVG `class`</label>
            <CommitTextInput
              id="meta-class"
              value={spec.cssClasses.join(" ")}
              placeholder="e.g. editorial-diagram"
              onCommit={(val) =>
                onCommitSpec(updateDiagramMeta(spec, { cssClasses: parseCssClassInput(val) }))
              }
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
                  onCommitSpec(updateLayout(spec, { spacing: Number(e.target.value) || 1.0 }), {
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
                  onCommitSpec(updateLayout(spec, { textScale: Number(e.target.value) || 1.0 }), {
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
                  onCommitSpec(updateLayout(spec, { labelStyle: e.target.value as LabelStyle }))
                }
              >
                <option value="pill">pill (default)</option>
                <option value="normal">normal</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="lay-bundle-labels">Bulk Bundle Labels</label>
              <select
                id="lay-bundle-labels"
                value={spec.layout.bundleLabels}
                onChange={(e) =>
                  onCommitSpec(
                    updateLayout(spec, { bundleLabels: e.target.value as "false" | "auto" }),
                  )
                }
              >
                <option value="false">false</option>
                <option value="auto">auto ([label | N])</option>
              </select>
            </div>
          </div>

          <label className="check-row" htmlFor="lay-label-rotate">
            <input
              id="lay-label-rotate"
              type="checkbox"
              checked={spec.layout.labelRotate}
              onChange={(e) =>
                onCommitSpec(updateLayout(spec, { labelRotate: e.target.checked }))
              }
            />
            Rotate edge labels by default
          </label>

          <div className="field">
            <label htmlFor="lay-margin">Margin (top, right, bottom, left)</label>
            <CommitTextInput
              id="lay-margin"
              value={spec.layout.margin.join(", ")}
              onCommit={(txt) => {
                const parts = txt
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean);
                if (parts.length === 1) {
                  onCommitSpec(
                    updateLayout(spec, { margin: [parts[0]!, parts[0]!, parts[0]!, parts[0]!] }),
                  );
                } else if (parts.length === 4) {
                  onCommitSpec(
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
                onCommitSpec(addAnchor(spec, aid, 2, 2));
                onSelect({ kind: "anchor", id: aid });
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
                onClick={() => onSelect({ kind: "anchor", id: aid })}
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
                onCommitSpec(res.spec);
                onSelect({ kind: "zone", id: res.zoneId });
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
                onClick={() => onSelect({ kind: "zone", id: zn.id })}
              >
                {zn.id}
              </button>
            ))}
          </div>
        </div>

        <div className="insp-section">
          <h4>Theme Families ({Object.keys(spec.customFamilies).length})</h4>
          {Object.entries(spec.customFamilies).map(([fk, fam]) => (
            <div key={fk} className="route-step-row">
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", flex: 1 }}>
                {fk} ({(fam.types ?? fam.relations ?? []).join(", ")})
              </span>
              <button
                type="button"
                className="btn danger"
                aria-label={`Remove custom family ${fk}`}
                onClick={() => onCommitSpec(deleteCustomFamily(spec, fk))}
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
              aria-label="Custom family edge type"
              value={newFamType}
              placeholder="edge type (e.g. prov:used)"
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.72rem",
                padding: "0.24rem",
                border: "1px solid var(--border)",
                borderRadius: 4,
                background: "var(--surface)",
                color: "var(--ink)",
              }}
              onChange={(e) => setNewFamType(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const fk = newFamKey.trim();
              const tp = newFamType.trim();
              if (!fk || !tp) return;
              onCommitSpec(
                upsertCustomFamily(spec, fk, {
                  label: fk,
                  types: [tp],
                  light: "#7a3b8c",
                  dark: "#c98bdb",
                }),
              );
            }}
          >
            + Register Theme Family
          </button>

          <div className="field" style={{ marginTop: "0.55rem" }}>
            <label htmlFor="theme-css">Scoped `theme.css` Overrides</label>
            <textarea
              id="theme-css"
              rows={3}
              placeholder=".focus-node .node-hex { stroke-width: 3; }"
              value={spec.themeCss ?? ""}
              onChange={(e) =>
                onCommitSpec(
                  updateDiagramMeta(spec, { themeCss: e.target.value || null }),
                  { coalesceKey: "theme-css" },
                )
              }
            />
          </div>
        </div>
      </div>
    </aside>
  );
}
