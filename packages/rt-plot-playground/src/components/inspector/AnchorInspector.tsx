import type { Anchor } from "@radical-transparency/rt-plot";
import { deleteAnchor, renameAnchor, updateAnchorRaw } from "../../core/mutations.js";
import { CommitTextInput, type InspectorPanelProps } from "./shared.js";

export function AnchorInspector({
  spec,
  anchor,
  stationIds,
  onSelect,
  onCommitSpec,
}: InspectorPanelProps & {
  anchor: Anchor;
  stationIds: string[];
}) {
  const anc = anchor;
  const isRel =
    typeof anc.raw === "object" && anc.raw !== null && !Array.isArray(anc.raw) && "from" in anc.raw;
  const relObj = isRel ? (anc.raw as { from: string; step?: string; steps?: string[] }) : null;

  return (
    <aside className="pane-right" aria-label="Anchor Inspector">
      <div className="pane-header">
        <span className="pane-title">Anchor @{anc.id}</span>
        <button type="button" className="btn" onClick={() => onSelect(null)}>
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
                  onCommitSpec(renamed);
                  onSelect({ kind: "anchor", id: nextId.trim() });
                }
              }}
            />
          </div>

          <div className="segmented" role="group" aria-label="Anchor positioning mode">
            <button
              type="button"
              className={!isRel ? "active" : ""}
              aria-pressed={!isRel}
              onClick={() => onCommitSpec(updateAnchorRaw(spec, anc.id, [anc.col, anc.row]))}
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
                  onCommitSpec(updateAnchorRaw(spec, anc.id, { from: firstSt, step: "2E" }));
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
                    onCommitSpec(updateAnchorRaw(spec, anc.id, [Number(e.target.value), anc.row]), {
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
                    onCommitSpec(updateAnchorRaw(spec, anc.id, [anc.col, Number(e.target.value)]), {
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
                      onCommitSpec(updateAnchorRaw(spec, anc.id, { ...relObj, from: e.target.value }))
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
                        onCommitSpec(updateAnchorRaw(spec, anc.id, { from: relObj.from, step: steps[0] }));
                      } else if (steps.length > 1) {
                        onCommitSpec(updateAnchorRaw(spec, anc.id, { from: relObj.from, steps }));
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
            onCommitSpec(deleteAnchor(spec, anc.id));
            onSelect(null);
          }}
        >
          Delete Anchor (Inline Coordinates)
        </button>
      </div>
    </aside>
  );
}
