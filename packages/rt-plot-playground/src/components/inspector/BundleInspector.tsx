import type { BundleLabelLayout, LabelStyle } from "@radical-transparency/rt-plot";
import { deleteBundleOverride, upsertBundleOverride } from "../../core/mutations.js";
import { CommitTextInput, parseCssClassInput, type InspectorPanelProps } from "./shared.js";

export function BundleInspector({
  spec,
  bundle,
  onSelect,
  onCommitSpec,
}: InspectorPanelProps & { bundle: BundleLabelLayout }) {
  const bOv = spec.bundles[bundle.id];
  return (
    <aside className="pane-right" aria-label="Bundle Inspector">
      <div className="pane-header">
        <span className="pane-title">Bundle ({bundle.count})</span>
        <button type="button" className="btn" onClick={() => onSelect(null)}>
          Done
        </button>
      </div>
      <div className="inspector-scroll">
        <div className="insp-section">
          <h4>{bundle.id}</h4>
          <div className="field">
            <label htmlFor="bundle-text">Override Base Text</label>
            <CommitTextInput
              id="bundle-text"
              value={bOv?.text ?? ""}
              placeholder={bundle.label.text}
              onCommit={(txt) =>
                onCommitSpec(upsertBundleOverride(spec, bundle.id, { text: txt ? txt : null }))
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
                  onCommitSpec(
                    upsertBundleOverride(spec, bundle.id, { at: Number(e.target.value) }),
                    { coalesceKey: `bundle-at-${bundle.id}` },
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
                  onCommitSpec(upsertBundleOverride(spec, bundle.id, { offset: val }))
                }
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="bundle-style">Style</label>
              <select
                id="bundle-style"
                value={bOv?.style ?? bundle.label.style}
                onChange={(e) =>
                  onCommitSpec(
                    upsertBundleOverride(spec, bundle.id, { style: e.target.value as LabelStyle }),
                  )
                }
              >
                <option value="pill">pill</option>
                <option value="normal">normal</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="bundle-dom-class">CSS `class`</label>
              <CommitTextInput
                id="bundle-dom-class"
                value={(bOv?.cssClasses ?? []).join(" ")}
                placeholder="optional"
                onCommit={(val) =>
                  onCommitSpec(
                    upsertBundleOverride(spec, bundle.id, { cssClasses: parseCssClassInput(val) }),
                  )
                }
              />
            </div>
          </div>
          <label className="check-row" htmlFor="bundle-rotate">
            <input
              id="bundle-rotate"
              type="checkbox"
              checked={bOv?.rotate ?? Math.abs(bundle.label.angleDeg) > 0.5}
              onChange={(e) =>
                onCommitSpec(upsertBundleOverride(spec, bundle.id, { rotate: e.target.checked }))
              }
            />
            Rotate along corridor
          </label>
          <div className="field">
            <label>Member Edges (click to edit)</label>
            <div className="chip-list">
              {bundle.threadIndices.map((idx) => {
                const th = spec.threads[idx];
                if (!th) return null;
                return (
                  <button
                    key={idx}
                    type="button"
                    className="chip"
                    onClick={() => onSelect({ kind: "edge", index: idx })}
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
              onClick={() => onCommitSpec(deleteBundleOverride(spec, bundle.id))}
            >
              Reset Bundle Override
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
