import type { Point } from "@radical-transparency/rt-plot";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  computeBundleLabelGhosts,
  computeEdgeLabelGhosts,
  computeStationLabelGhosts,
} from "../core/labelDragMath.js";
import {
  updateEdge,
  updateStation,
  updateZone,
  upsertBundleOverride,
} from "../core/mutations.js";
import { computeZoneLabelGhosts } from "../core/zoneLabelMath.js";
import type { Selection } from "../types/selection.js";
import { CanvasGhosts } from "./canvas/CanvasGhosts.js";
import { CanvasHitTargets } from "./canvas/CanvasHitTargets.js";
import { CanvasToolbar } from "./canvas/CanvasToolbar.js";
import { InlineLabelEditor } from "./canvas/InlineLabelEditor.js";
import type { InlineEditState, InteractiveCanvasProps } from "./canvas/types.js";
import { useCanvasDrag } from "./canvas/useCanvasDrag.js";
import { useCanvasViewport } from "./canvas/useCanvasViewport.js";

export function InteractiveCanvas(props: InteractiveCanvasProps) {
  const { spec, layout, selection, tool } = props;
  const inlineBoxRef = useRef<HTMLDivElement | null>(null);
  const inlineTextRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineBadgeRef = useRef<HTMLInputElement | null>(null);
  const [inlineEdit, setInlineEdit] = useState<InlineEditState>(null);

  const {
    viewportRef,
    overlayRef,
    zoom,
    setZoom,
    pan,
    setPan,
    fitToViewport,
    clientToSvgPt,
    clientToGridHex,
    cellToCanvas,
    handleWheel,
  } = useCanvasViewport(layout);

  useEffect(() => {
    if (!inlineEdit) return;
    if (inlineEdit.kind === "zone" && inlineEdit.isSplit && inlineEdit.focusField === "badge") {
      inlineBadgeRef.current?.focus();
      inlineBadgeRef.current?.select();
    } else {
      inlineTextRef.current?.focus();
      inlineTextRef.current?.select();
    }
  }, [
    inlineEdit?.kind,
    inlineEdit && "id" in inlineEdit ? inlineEdit.id : inlineEdit?.index,
    inlineEdit?.kind === "zone" ? inlineEdit.focusField : null,
  ]);

  const openInlineForSelection = useCallback(
    (sel: Selection, clickSvgPt?: Point) => {
      if (!sel) return;
      if (sel.kind === "station") {
        const sl = layout.stations[sel.id];
        const st = spec.stations[sel.id];
        if (!sl || !st) return;
        setInlineEdit({
          kind: "station",
          id: sel.id,
          text: st.label,
          svgX: sl.label?.x ?? sl.cx,
          svgY: sl.label?.y ?? sl.cy - sl.outerR - 18,
        });
      } else if (sel.kind === "edge") {
        const tl = layout.threads[sel.index];
        const th = spec.threads[sel.index];
        if (!tl || !th) return;
        const midSpan = tl.spans[Math.floor(tl.spans.length / 2)];
        const mx = midSpan ? 0.5 * (midSpan[0][0] + midSpan[1][0]) : tl.dockPt[0];
        const my = midSpan ? 0.5 * (midSpan[0][1] + midSpan[1][1]) : tl.dockPt[1];
        setInlineEdit({
          kind: "edge",
          index: sel.index,
          text: th.label,
          svgX: tl.label?.x ?? mx,
          svgY: tl.label?.y ?? my,
        });
      } else if (sel.kind === "bundle") {
        const bl = layout.bundleLabels.find((b) => b.id === sel.id);
        if (!bl) return;
        const bOv = spec.bundles[sel.id];
        const baseText = bOv?.text ?? bl.label.text;
        setInlineEdit({
          kind: "bundle",
          id: sel.id,
          text: baseText,
          svgX: bl.label.x,
          svgY: bl.label.y,
        });
      } else if (sel.kind === "zone") {
        const zl = layout.zones.find((z) => String(z.spec.id ?? "") === sel.id);
        const zn = spec.zones.find((z) => z.id === sel.id);
        if (!zl || !zn) return;
        const zraw = zn.raw;
        const isSplit = String(zraw.label_style ?? "") === "split_pill" || Boolean(zraw.label_badge);
        let focusField: "badge" | "text" = "text";
        if (isSplit && zl.label?.pillRect && clickSvgPt) {
          if (clickSvgPt[0] < zl.label.pillRect[0] + zl.label.splitBadgeW) {
            focusField = "badge";
          }
        }
        const zcx = zl.points.reduce((a, p) => a + p[0], 0) / (zl.points.length || 1);
        const zcy = zl.points.reduce((a, p) => a + p[1], 0) / (zl.points.length || 1);
        setInlineEdit({
          kind: "zone",
          id: sel.id,
          text: String(zraw.label ?? ""),
          badge: String(zraw.label_badge ?? ""),
          isSplit,
          focusField,
          svgX: zl.label?.x ?? zcx,
          svgY: zl.label?.y ?? zcy,
        });
      }
    },
    [layout, spec],
  );

  const commitInlineEdit = useCallback(
    (state: InlineEditState) => {
      if (!state) return;
      if (state.kind === "station") {
        props.onCommitSpec(updateStation(spec, state.id, { label: state.text }));
        props.onAnnounce?.(`Updated label for station ${state.id}`);
      } else if (state.kind === "edge") {
        props.onCommitSpec(updateEdge(spec, state.index, { label: state.text }));
        props.onAnnounce?.(`Updated label for edge #${state.index}`);
      } else if (state.kind === "bundle") {
        props.onCommitSpec(
          upsertBundleOverride(spec, state.id, { text: state.text.trim() ? state.text : null }),
        );
        props.onAnnounce?.(`Updated label for bundle ${state.id}`);
      } else if (state.kind === "zone") {
        const patch: Record<string, unknown> = { label: state.text };
        if (state.isSplit || state.badge.trim()) {
          patch.label_badge = state.badge.trim() || undefined;
          patch.label_style = state.badge.trim() ? "split_pill" : "text";
        }
        props.onCommitSpec(updateZone(spec, state.id, patch));
        props.onAnnounce?.(`Updated label for zone ${state.id}`);
      }
      setInlineEdit(null);
    },
    [spec, props],
  );

  const {
    hoverCell,
    drag,
    setDrag,
    edgeDraft,
    setEdgeDraft,
    handleBackgroundPointerDown,
    handlePointerMove,
    handlePointerUp,
    handleStationPointerDown,
    nudgeZoneLabelByKey,
    nudgeStationLabelByKey,
    nudgeEdgeLabelByKey,
  } = useCanvasDrag({
    props,
    pan,
    setPan,
    inlineEdit,
    commitInlineEdit,
    clientToSvgPt,
    clientToGridHex,
  });

  useEffect(() => {
    if (tool !== "add_edge") setEdgeDraft(null);
  }, [tool, setEdgeDraft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.closest(".cm-editor") !== null);

      if (e.key === "Escape") {
        setEdgeDraft(null);
        setDrag(null);
        setInlineEdit(null);
        return;
      }

      if (inEditable) return;

      if (e.key === "F2" && selection && selection.kind !== "anchor") {
        e.preventDefault();
        openInlineForSelection(selection);
        return;
      }

      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))));
      } else if (e.key === "0") {
        e.preventDefault();
        fitToViewport();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fitToViewport, selection, openInlineForSelection, setEdgeDraft, setDrag, setZoom]);

  const selectedStationIds = useMemo(() => {
    if (selection?.kind !== "station") return new Set<string>();
    return new Set([selection.id, ...(selection.extraIds ?? [])]);
  }, [selection]);

  const selectedThread = selection?.kind === "edge" ? layout.threads[selection.index] : undefined;

  const activeLabelReadout = useMemo(() => {
    if (
      drag &&
      (drag.kind === "zone_label" ||
        drag.kind === "station_label" ||
        drag.kind === "edge_label" ||
        drag.kind === "bundle_label")
    ) {
      return drag.readout;
    }
    return undefined;
  }, [drag]);

  const toolHint = useMemo(() => {
    if (activeLabelReadout) {
      return `Label snap: ${activeLabelReadout} (drag near ghost to magnet-snap, double-click to edit)`;
    }
    if (drag?.kind === "zone") {
      return `Moving zone ${drag.zoneId} + ${drag.snapshot.stationIds.length} station(s) on 60° lattice`;
    }
    if (selection && "labelActive" in selection && selection.labelActive) {
      return "Drag label or click any dashed ghost slot to magnet-snap · Double-click any label to edit inline";
    }
    if (tool === "add_station") return "Click any hex cell to place a new station (Esc to cancel)";
    if (tool === "add_edge") {
      return edgeDraft
        ? `Source: ${edgeDraft.srcId} — click cells for bends or click target station (Esc to cancel)`
        : "Click source station to start routing a new edge";
    }
    if (tool === "add_anchor") return "Click any hex cell to place a reusable @anchor";
    if (tool === "draw_zone") return `Drag across hex cells to create a ${props.zoneDrawShape} zone`;
    if (tool === "focus") return "Click any station or zone to preview render-time focus dimming";
    return "Drag zones (with contents), stations, anchors, or any label · Double-click any label to edit inline";
  }, [activeLabelReadout, drag, selection, tool, edgeDraft, props.zoneDrawShape]);

  const draftPointsStr = useMemo(() => {
    if (!edgeDraft) return "";
    const srcSt = spec.stations[edgeDraft.srcId];
    if (!srcSt) return "";
    const pts: Array<[number, number]> = [cellToCanvas(srcSt.col, srcSt.row)];
    for (const [c, r] of edgeDraft.waypoints) pts.push(cellToCanvas(c, r));
    if (hoverCell) pts.push(cellToCanvas(hoverCell[0], hoverCell[1]));
    return pts.map(([x, y]) => `${x},${y}`).join(" ");
  }, [edgeDraft, spec.stations, cellToCanvas, hoverCell]);

  const selectedZone = selection?.kind === "zone" ? layout.zones.find((z) => z.spec.id === selection.id) : undefined;

  const activeZoneIdForGhosts =
    drag?.kind === "zone_label"
      ? drag.zoneId
      : selection?.kind === "zone" && selection.labelActive
        ? selection.id
        : null;
  const activeLabelZone = activeZoneIdForGhosts
    ? layout.zones.find((z) => String(z.spec.id ?? "") === activeZoneIdForGhosts)
    : undefined;
  const zoneLabelGhosts = useMemo(
    () => (activeLabelZone ? computeZoneLabelGhosts(activeLabelZone, layout.textScale) : []),
    [activeLabelZone, layout.textScale],
  );

  const activeStationIdForGhosts =
    drag?.kind === "station_label"
      ? drag.stationId
      : selection?.kind === "station" && selection.labelActive
        ? selection.id
        : null;
  const activeLabelStation = activeStationIdForGhosts ? layout.stations[activeStationIdForGhosts] : undefined;
  const stationLabelGhosts = useMemo(
    () => (activeLabelStation ? computeStationLabelGhosts(activeLabelStation, layout.textScale) : []),
    [activeLabelStation, layout.textScale],
  );

  const activeEdgeIdxForGhosts =
    drag?.kind === "edge_label"
      ? drag.edgeIndex
      : selection?.kind === "edge" && selection.labelActive
        ? selection.index
        : null;
  const activeLabelEdge = activeEdgeIdxForGhosts !== null ? layout.threads[activeEdgeIdxForGhosts] : undefined;
  const edgeLabelGhosts = useMemo(
    () => (activeLabelEdge ? computeEdgeLabelGhosts(activeLabelEdge, layout.textScale) : []),
    [activeLabelEdge, layout.textScale],
  );

  const activeBundleIdForGhosts =
    drag?.kind === "bundle_label"
      ? drag.bundleId
      : selection?.kind === "bundle" && selection.labelActive
        ? selection.id
        : null;
  const activeLabelBundle = activeBundleIdForGhosts
    ? layout.bundleLabels.find((b) => b.id === activeBundleIdForGhosts)
    : undefined;
  const bundleLabelGhosts = useMemo(
    () => (activeLabelBundle ? computeBundleLabelGhosts(activeLabelBundle, layout) : []),
    [activeLabelBundle, layout],
  );

  const activeGuide = useMemo(() => {
    if (
      drag &&
      (drag.kind === "zone_label" ||
        drag.kind === "station_label" ||
        drag.kind === "edge_label" ||
        drag.kind === "bundle_label") &&
      drag.guideFrom &&
      drag.guideTo
    ) {
      return { from: drag.guideFrom, to: drag.guideTo, readout: drag.readout };
    }
    return null;
  }, [drag]);

  const accentStroke = props.theme === "dark" ? "#60a5fa" : "#0051d5";

  const inlinePos = useMemo(() => {
    if (!inlineEdit) return null;
    const rect = viewportRef.current?.getBoundingClientRect();
    const w = rect?.width ?? 800;
    const h = rect?.height ?? 600;
    const rawX = pan.x + inlineEdit.svgX * zoom - 115;
    const rawY = pan.y + inlineEdit.svgY * zoom - 22;
    return {
      left: Math.max(12, Math.min(Math.max(12, w - 250), rawX)),
      top: Math.max(12, Math.min(Math.max(12, h - 104), rawY)),
    };
  }, [inlineEdit, pan, zoom, viewportRef]);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <CanvasToolbar
        tool={tool}
        onChangeTool={props.onChangeTool}
        addStationType={props.addStationType}
        onChangeAddStationType={props.onChangeAddStationType}
        zoneDrawShape={props.zoneDrawShape}
        onChangeZoneDrawShape={props.onChangeZoneDrawShape}
        focusFilter={props.focusFilter}
        onChangeFocus={props.onChangeFocus}
        zoom={zoom}
        setZoom={setZoom}
        fitToViewport={fitToViewport}
      />

      <div
        id="interactive-canvas-region"
        tabIndex={-1}
        className="canvas-viewport"
        ref={viewportRef}
        onWheel={handleWheel}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <div
          className="canvas-stage"
          style={{
            width: layout.width,
            height: layout.height,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          <div className="base-svg-host" dangerouslySetInnerHTML={{ __html: props.svgMarkup }} />

          <svg
            ref={overlayRef}
            className="editor-overlay"
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            onPointerDown={handleBackgroundPointerDown}
          >
            <CanvasHitTargets
              spec={spec}
              layout={layout}
              selection={selection}
              tool={tool}
              drag={drag}
              setDrag={setDrag}
              inlineEdit={inlineEdit}
              commitInlineEdit={commitInlineEdit}
              openInlineForSelection={openInlineForSelection}
              selectedStationIds={selectedStationIds}
              selectedThread={selectedThread}
              selectedZone={selectedZone}
              edgeDraftSrcId={edgeDraft?.srcId}
              accentStroke={accentStroke}
              cellToCanvas={cellToCanvas}
              clientToSvgPt={clientToSvgPt}
              clientToGridHex={clientToGridHex}
              handleStationPointerDown={handleStationPointerDown}
              nudgeZoneLabelByKey={nudgeZoneLabelByKey}
              nudgeStationLabelByKey={nudgeStationLabelByKey}
              nudgeEdgeLabelByKey={nudgeEdgeLabelByKey}
              onSelect={props.onSelect}
              onChangeFocus={props.onChangeFocus}
              onCommitSpec={props.onCommitSpec}
              onAnnounce={props.onAnnounce}
            />

            <CanvasGhosts
              spec={spec}
              theme={props.theme}
              tool={tool}
              drag={drag}
              hoverCell={hoverCell}
              edgeDraftActive={Boolean(edgeDraft)}
              draftPointsStr={draftPointsStr}
              accentStroke={accentStroke}
              activeLabelZone={activeLabelZone}
              zoneLabelGhosts={zoneLabelGhosts}
              activeLabelStation={activeLabelStation}
              stationLabelGhosts={stationLabelGhosts}
              activeLabelEdge={activeLabelEdge}
              edgeLabelGhosts={edgeLabelGhosts}
              activeLabelBundle={activeLabelBundle}
              bundleLabelGhosts={bundleLabelGhosts}
              activeGuide={activeGuide}
              cellToCanvas={cellToCanvas}
              onCommitSpec={props.onCommitSpec}
              onSelect={props.onSelect}
              onAnnounce={props.onAnnounce}
            />
          </svg>
        </div>

        {inlineEdit && inlinePos && (
          <InlineLabelEditor
            inlineEdit={inlineEdit}
            inlinePos={inlinePos}
            inlineBoxRef={inlineBoxRef}
            inlineTextRef={inlineTextRef}
            inlineBadgeRef={inlineBadgeRef}
            setInlineEdit={setInlineEdit}
            commitInlineEdit={commitInlineEdit}
          />
        )}

        <div className="canvas-status-bar">
          <div className="canvas-hint">{toolHint}</div>
          <div className="canvas-coords-pill" aria-label="Cursor lattice coordinates">
            {hoverCell ? `[${hoverCell[0]}, ${hoverCell[1]}]` : "[—, —]"}
          </div>
        </div>

        {selectedStationIds.size >= 2 && (
          <div className="multi-action-bar">
            <span style={{ fontSize: "0.75rem", fontWeight: 700 }}>
              {selectedStationIds.size} stations selected
            </span>
            <button
              type="button"
              className="btn primary"
              onClick={() => props.onWrapSelectionInZone(Array.from(selectedStationIds))}
            >
              Wrap in Zone
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
