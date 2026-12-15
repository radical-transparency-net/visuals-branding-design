import { parseLength, type Point } from "@radical-transparency/rt-plot";
import type React from "react";
import { useState } from "react";
import { computeAutoLatticeRoute } from "../../core/hexMath.js";
import {
  resolveBundleLabelDrag,
  resolveEdgeLabelDrag,
  resolveStationLabelDrag,
} from "../../core/labelDragMath.js";
import {
  addAnchor,
  addEdge,
  addStation,
  addZone,
  moveAnchor,
  moveEdgeWaypoint,
  moveStation,
  moveZoneWithContents,
  updateEdge,
  updateStation,
  updateZone,
  upsertBundleOverride,
} from "../../core/mutations.js";
import { defaultZoneLabelOffsetPx, resolveZoneLabelDrag } from "../../core/zoneLabelMath.js";
import {
  applyEdgeLabelPosition,
  COMPASS_KEYS,
  HEX_EDGES,
  normalizeRectPos,
  RECT_POSITIONS,
  type DragState,
  type InlineEditState,
  type InteractiveCanvasProps,
} from "./types.js";

interface UseCanvasDragParams {
  props: InteractiveCanvasProps;
  pan: { x: number; y: number };
  setPan: (pan: { x: number; y: number }) => void;
  inlineEdit: InlineEditState;
  commitInlineEdit: (state: InlineEditState) => void;
  clientToSvgPt: (clientX: number, clientY: number) => Point | null;
  clientToGridHex: (clientX: number, clientY: number) => [number, number] | null;
}

export function useCanvasDrag({
  props,
  pan,
  setPan,
  inlineEdit,
  commitInlineEdit,
  clientToSvgPt,
  clientToGridHex,
}: UseCanvasDragParams) {
  const { spec, layout, selection, tool } = props;
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);
  const [drag, setDrag] = useState<DragState>(null);
  const [edgeDraft, setEdgeDraft] = useState<{ srcId: string; waypoints: Array<[number, number]> } | null>(null);

  const handleBackgroundPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (inlineEdit) commitInlineEdit(inlineEdit);
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      setDrag({
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      });
      return;
    }
    if (e.button !== 0) return;

    const cell = clientToGridHex(e.clientX, e.clientY);
    if (!cell) return;

    if (tool === "add_station") {
      const res = addStation(spec, cell[0], cell[1], { nodeType: props.addStationType });
      props.onCommitSpec(res.spec);
      props.onSelect({ kind: "station", id: res.stationId });
      props.onAnnounce?.(`Added station ${res.stationId} at ${cell[0]}, ${cell[1]}`);
      return;
    }

    if (tool === "add_anchor") {
      let i = 1;
      while (`anchor_${i}` in spec.anchors) i++;
      const aid = `anchor_${i}`;
      props.onCommitSpec(addAnchor(spec, aid, cell[0], cell[1]));
      props.onSelect({ kind: "anchor", id: aid });
      props.onAnnounce?.(`Added anchor ${aid} at ${cell[0]}, ${cell[1]}`);
      return;
    }

    if (tool === "add_edge" && edgeDraft) {
      setEdgeDraft({ ...edgeDraft, waypoints: [...edgeDraft.waypoints, cell] });
      return;
    }

    if (tool === "draw_zone") {
      setDrag({
        kind: "draw_zone",
        startCol: cell[0],
        startRow: cell[1],
        curCol: cell[0],
        curRow: cell[1],
      });
      return;
    }

    if (tool === "focus") {
      props.onChangeFocus(undefined);
      return;
    }

    props.onSelect(null);
    setDrag({
      kind: "pan",
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cell = clientToGridHex(e.clientX, e.clientY);
    setHoverCell(cell);

    if (!drag) return;

    if (drag.kind === "pan") {
      setPan({
        x: drag.startPanX + (e.clientX - drag.startClientX),
        y: drag.startPanY + (e.clientY - drag.startClientY),
      });
      return;
    }

    if (drag.kind === "zone_label") {
      const svgPt = clientToSvgPt(e.clientX, e.clientY);
      const zl = layout.zones.find((z) => String(z.spec.id ?? "") === drag.zoneId);
      if (!svgPt || !zl) return;
      const res = resolveZoneLabelDrag(svgPt, zl, layout.textScale);
      if (!res) return;
      setDrag({
        kind: "zone_label",
        zoneId: drag.zoneId,
        moved: true,
        activeGhostKey: res.activeGhostKey,
        guideFrom: res.anchorPt,
        guideTo: res.labelPt,
        readout: res.readoutText,
        lastPatch: res.patch,
      });
      props.onPreviewSpec(updateZone(spec, drag.zoneId, res.patch));
      return;
    }

    if (drag.kind === "station_label") {
      const svgPt = clientToSvgPt(e.clientX, e.clientY);
      const sl = layout.stations[drag.stationId];
      if (!svgPt || !sl) return;
      const res = resolveStationLabelDrag(svgPt, sl, layout.textScale);
      setDrag({
        kind: "station_label",
        stationId: drag.stationId,
        moved: true,
        activeGhostKey: res.activeGhostKey,
        guideFrom: res.anchorPt,
        guideTo: res.labelPt,
        readout: res.readoutText,
        lastPatch: res.patch,
      });
      props.onPreviewSpec(updateStation(spec, drag.stationId, res.patch));
      return;
    }

    if (drag.kind === "edge_label") {
      const svgPt = clientToSvgPt(e.clientX, e.clientY);
      const tl = layout.threads[drag.edgeIndex];
      if (!svgPt || !tl) return;
      const res = resolveEdgeLabelDrag(svgPt, tl, layout.textScale);
      if (!res) return;
      setDrag({
        kind: "edge_label",
        edgeIndex: drag.edgeIndex,
        moved: true,
        activeGhostKey: res.activeGhostKey,
        guideFrom: res.anchorPt,
        guideTo: res.labelPt,
        readout: res.readoutText,
        lastResult: {
          seg: res.seg,
          at: res.at,
          side: res.side,
          offset: res.offset,
          dx: res.dx,
          dy: res.dy,
        },
      });
      props.onPreviewSpec(applyEdgeLabelPosition(spec, drag.edgeIndex, res));
      return;
    }

    if (drag.kind === "bundle_label") {
      const svgPt = clientToSvgPt(e.clientX, e.clientY);
      const bl = layout.bundleLabels.find((b) => b.id === drag.bundleId);
      if (!svgPt || !bl) return;
      const res = resolveBundleLabelDrag(svgPt, bl, layout);
      if (!res) return;
      setDrag({
        kind: "bundle_label",
        bundleId: drag.bundleId,
        moved: true,
        activeGhostKey: res.activeGhostKey,
        guideFrom: res.anchorPt,
        guideTo: res.labelPt,
        readout: res.readoutText,
        lastOverride: res.override,
      });
      props.onPreviewSpec(upsertBundleOverride(spec, drag.bundleId, res.override));
      return;
    }

    if (!cell) return;

    if (drag.kind === "zone") {
      if (cell[0] !== drag.curCol || cell[1] !== drag.curRow) {
        setDrag({ ...drag, curCol: cell[0], curRow: cell[1], moved: true });
        props.onPreviewSpec(
          moveZoneWithContents(drag.baseSpec, drag.snapshot, [drag.startCol, drag.startRow], cell),
        );
      }
      return;
    }

    if (drag.kind === "station") {
      if (cell[0] !== drag.curCol || cell[1] !== drag.curRow) {
        setDrag({ ...drag, curCol: cell[0], curRow: cell[1], moved: true });
        props.onPreviewSpec(moveStation(spec, drag.id, cell[0], cell[1]));
      }
      return;
    }

    if (drag.kind === "anchor") {
      if (cell[0] !== drag.curCol || cell[1] !== drag.curRow) {
        setDrag({ ...drag, curCol: cell[0], curRow: cell[1], moved: true });
        props.onPreviewSpec(moveAnchor(spec, drag.id, cell[0], cell[1]));
      }
      return;
    }

    if (drag.kind === "waypoint") {
      if (cell[0] !== drag.curCol || cell[1] !== drag.curRow) {
        setDrag({ ...drag, curCol: cell[0], curRow: cell[1], moved: true });
        props.onPreviewSpec(moveEdgeWaypoint(spec, drag.edgeIndex, drag.wpIndex, cell[0], cell[1]));
      }
      return;
    }

    if (drag.kind === "rect_corner") {
      const [c0, r0, c1, r1] = drag.cells;
      const next: [number, number, number, number] =
        drag.corner === "nw" ? [cell[0], cell[1], c1, r1] : [c0, r0, cell[0], cell[1]];
      setDrag({ ...drag, cells: next, moved: true });
      props.onPreviewSpec(updateZone(spec, drag.zoneId, { cells: next }));
      return;
    }

    if (drag.kind === "draw_zone") {
      setDrag({ ...drag, curCol: cell[0], curRow: cell[1] });
    }
  };

  const handlePointerUp = () => {
    if (!drag) return;
    if (drag.kind === "zone" && drag.moved) {
      props.onCommitSpec(
        moveZoneWithContents(
          drag.baseSpec,
          drag.snapshot,
          [drag.startCol, drag.startRow],
          [drag.curCol, drag.curRow],
        ),
      );
      props.onAnnounce?.(
        `Moved zone ${drag.zoneId} with ${drag.snapshot.stationIds.length} station(s)`,
      );
    } else if (drag.kind === "station" && drag.moved) {
      props.onCommitSpec(moveStation(spec, drag.id, drag.curCol, drag.curRow));
      props.onAnnounce?.(`Moved station ${drag.id} to ${drag.curCol}, ${drag.curRow}`);
    } else if (drag.kind === "anchor" && drag.moved) {
      props.onCommitSpec(moveAnchor(spec, drag.id, drag.curCol, drag.curRow));
      props.onAnnounce?.(`Moved anchor ${drag.id} to ${drag.curCol}, ${drag.curRow}`);
    } else if (drag.kind === "waypoint" && drag.moved) {
      props.onCommitSpec(moveEdgeWaypoint(spec, drag.edgeIndex, drag.wpIndex, drag.curCol, drag.curRow));
    } else if (drag.kind === "rect_corner" && drag.moved) {
      props.onCommitSpec(updateZone(spec, drag.zoneId, { cells: drag.cells }));
    } else if (drag.kind === "zone_label" && drag.moved && drag.lastPatch) {
      props.onCommitSpec(updateZone(spec, drag.zoneId, drag.lastPatch));
      props.onSelect({ kind: "zone", id: drag.zoneId, labelActive: true });
      if (drag.readout) props.onAnnounce?.(`Moved zone label: ${drag.readout}`);
    } else if (drag.kind === "station_label" && drag.moved && drag.lastPatch) {
      props.onCommitSpec(updateStation(spec, drag.stationId, drag.lastPatch));
      props.onSelect({ kind: "station", id: drag.stationId, labelActive: true });
      if (drag.readout) props.onAnnounce?.(`Moved station label: ${drag.readout}`);
    } else if (drag.kind === "edge_label" && drag.moved && drag.lastResult) {
      props.onCommitSpec(applyEdgeLabelPosition(spec, drag.edgeIndex, drag.lastResult));
      props.onSelect({ kind: "edge", index: drag.edgeIndex, labelActive: true });
      if (drag.readout) props.onAnnounce?.(`Moved edge label: ${drag.readout}`);
    } else if (drag.kind === "bundle_label" && drag.moved && drag.lastOverride) {
      props.onCommitSpec(upsertBundleOverride(spec, drag.bundleId, drag.lastOverride));
      props.onSelect({ kind: "bundle", id: drag.bundleId, labelActive: true });
      if (drag.readout) props.onAnnounce?.(`Moved bundle label: ${drag.readout}`);
    } else if (drag.kind === "draw_zone") {
      const cMin = Math.min(drag.startCol, drag.curCol);
      const cMax = Math.max(drag.startCol, drag.curCol);
      const rMin = Math.min(drag.startRow, drag.curRow);
      const rMax = Math.max(drag.startRow, drag.curRow);

      if (props.zoneDrawShape === "rect") {
        const res = addZone(spec, { shape: "rect", cells: [cMin, rMin, cMax, rMax] });
        props.onCommitSpec(res.spec);
        props.onSelect({ kind: "zone", id: res.zoneId });
      } else if (props.zoneDrawShape === "hex") {
        const cc = Math.round((cMin + cMax) / 2);
        const cr = Math.round((rMin + rMax) / 2);
        const rad = Math.max(1.5, Math.round(Math.max(cMax - cMin, rMax - rMin) / 2) + 0.5);
        const res = addZone(spec, { shape: "hex", center: [cc, cr], radius: `${rad}dx` });
        props.onCommitSpec(res.spec);
        props.onSelect({ kind: "zone", id: res.zoneId });
      } else {
        const enclosed = Object.values(spec.stations)
          .filter((st) => st.col >= cMin && st.col <= cMax && st.row >= rMin && st.row <= rMax)
          .map((st) => st.id);
        const res = addZone(spec, {
          shape: "hex_hull",
          nodes: enclosed,
          cells: enclosed.length === 0 ? [[cMin, rMin], [cMax, rMax]] : undefined,
        });
        props.onCommitSpec(res.spec);
        props.onSelect({ kind: "zone", id: res.zoneId });
      }
      props.onChangeTool("select");
    }
    setDrag(null);
  };

  const handleStationPointerDown = (e: React.PointerEvent, nid: string) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (inlineEdit) commitInlineEdit(inlineEdit);

    if (tool === "focus") {
      props.onChangeFocus({ stations: [nid] });
      return;
    }

    if (tool === "add_edge") {
      if (!edgeDraft) {
        setEdgeDraft({ srcId: nid, waypoints: [] });
      } else if (edgeDraft.srcId !== nid) {
        const srcSt = spec.stations[edgeDraft.srcId];
        const tgtSt = spec.stations[nid];
        let route: unknown[] | undefined = undefined;
        if (edgeDraft.waypoints.length > 0) {
          route = edgeDraft.waypoints.map(([c, r]) => [c, r]);
        } else if (srcSt && tgtSt) {
          const occupied = new Set(
            Object.values(spec.stations).map((s) => `${Math.round(s.col)},${Math.round(s.row)}`),
          );
          route = computeAutoLatticeRoute([srcSt.col, srcSt.row], [tgtSt.col, tgtSt.row], layout.gridR, occupied);
        }
        const res = addEdge(spec, edgeDraft.srcId, nid, { route, gridR: layout.gridR });
        props.onCommitSpec(res.spec);
        props.onSelect({ kind: "edge", index: res.edgeIndex });
        setEdgeDraft(null);
      }
      return;
    }

    if (tool === "select") {
      if (e.shiftKey && selection?.kind === "station") {
        const current = new Set([selection.id, ...(selection.extraIds ?? [])]);
        if (current.has(nid)) current.delete(nid);
        else current.add(nid);
        const list = Array.from(current);
        if (list.length === 0) props.onSelect(null);
        else props.onSelect({ kind: "station", id: list[0]!, extraIds: list.slice(1) });
        return;
      }

      const st = spec.stations[nid];
      props.onSelect({ kind: "station", id: nid });
      if (st) {
        setDrag({
          kind: "station",
          id: nid,
          startCol: st.col,
          startRow: st.row,
          curCol: st.col,
          curRow: st.row,
          moved: false,
        });
      }
    }
  };

  const nudgeZoneLabelByKey = (e: React.KeyboardEvent, zid: string) => {
    const foundZone = spec.zones.find((z) => z.id === zid);
    const zl = layout.zones.find((z) => String(z.spec.id ?? "") === zid);
    if (!foundZone || !zl) return;

    const zraw = foundZone.raw;
    const zShape = String(zraw.shape ?? "hex_hull");
    const zStyle = String(zraw.label_style ?? (zraw.label_badge ? "split_pill" : "text"));
    const side = (String(zraw.label_side ?? "inside") === "outside" ? "outside" : "inside") as "inside" | "outside";
    const dxCell = Math.sqrt(3) * layout.gridR;
    const defaultOff = defaultZoneLabelOffsetPx(zStyle, side, layout.textScale, zShape === "rect" ? "rect" : "poly");
    const curOff = zraw.label_offset !== undefined ? parseLength(zraw.label_offset as string | number, dxCell) : defaultOff;

    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      props.onSelect({ kind: "zone", id: zid, labelActive: true });
      return;
    }

    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 8 : 2;
      const delta = e.key === "ArrowUp" ? step : -step;
      const nextOff = Math.max(0, Math.min(120, Math.round(curOff + delta)));
      props.onCommitSpec(updateZone(spec, zid, { label_offset: `${nextOff}px` }), {
        coalesceKey: `z-off-${zid}`,
      });
      props.onAnnounce?.(`Zone ${zid} label offset ${nextOff}px`);
      return;
    }

    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      if (zShape === "rect") {
        const curPos = normalizeRectPos(zraw.label_pos);
        const idx = RECT_POSITIONS.indexOf(curPos);
        const dir = e.key === "ArrowRight" ? 1 : -1;
        const nextPos = RECT_POSITIONS[(idx + dir + RECT_POSITIONS.length) % RECT_POSITIONS.length]!;
        props.onCommitSpec(updateZone(spec, zid, { label_pos: nextPos }));
        props.onAnnounce?.(`Zone ${zid} label position ${nextPos}`);
      } else {
        const curT = Number(zraw.label_t ?? 0.5);
        const delta = e.key === "ArrowRight" ? 0.05 : -0.05;
        const nextT = Math.max(0.08, Math.min(0.92, Number((curT + delta).toFixed(2))));
        props.onCommitSpec(
          updateZone(spec, zid, { label_t: Math.abs(nextT - 0.5) < 0.01 ? undefined : nextT }),
          { coalesceKey: `z-at-${zid}` },
        );
        props.onAnnounce?.(`Zone ${zid} label position ${nextT}`);
      }
      return;
    }

    if ((e.key === "[" || e.key === "]") && zShape !== "rect") {
      e.preventDefault();
      e.stopPropagation();
      const curEdge = String(zraw.label_edge ?? "NE") as (typeof HEX_EDGES)[number];
      const idx = HEX_EDGES.indexOf(curEdge);
      const dir = e.key === "]" ? 1 : -1;
      const nextEdge = HEX_EDGES[(idx + dir + HEX_EDGES.length) % HEX_EDGES.length]!;
      props.onCommitSpec(updateZone(spec, zid, { label_edge: nextEdge }));
      props.onAnnounce?.(`Zone ${zid} label edge ${nextEdge}`);
      return;
    }

    if (e.key.toLowerCase() === "s") {
      e.preventDefault();
      e.stopPropagation();
      const nextSide = side === "outside" ? "inside" : "outside";
      props.onCommitSpec(updateZone(spec, zid, { label_side: nextSide }));
      props.onAnnounce?.(`Zone ${zid} label side ${nextSide}`);
    }
  };

  const nudgeStationLabelByKey = (e: React.KeyboardEvent, nid: string) => {
    const st = spec.stations[nid];
    if (!st) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      props.onSelect({ kind: "station", id: nid, labelActive: true });
      return;
    }
    if (e.key === "[" || e.key === "]") {
      e.preventDefault();
      e.stopPropagation();
      const cur = (st.labelPos ?? "N") as (typeof COMPASS_KEYS)[number];
      const idx = COMPASS_KEYS.indexOf(cur);
      const dir = e.key === "]" ? 1 : -1;
      const nextPos = COMPASS_KEYS[(idx + dir + COMPASS_KEYS.length) % COMPASS_KEYS.length]!;
      props.onCommitSpec(
        updateStation(spec, nid, { labelPos: nextPos, labelOffsetXY: null, labelNudge: ["0px", "0px"] }),
      );
      props.onAnnounce?.(`Station ${nid} label moved to ${nextPos}`);
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 8 : 2;
      const dxCell = Math.sqrt(3) * layout.gridR;
      const curX = parseLength(st.labelNudge[0], dxCell);
      const curY = parseLength(st.labelNudge[1], dxCell);
      const nx = Math.round(curX + (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0));
      const ny = Math.round(curY + (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0));
      props.onCommitSpec(
        updateStation(spec, nid, {
          labelPos: st.labelPos ?? "N",
          labelOffsetXY: null,
          labelNudge: [`${nx}px`, `${ny}px`],
        }),
        { coalesceKey: `st-lbl-nudge-${nid}` },
      );
    }
  };

  const nudgeEdgeLabelByKey = (e: React.KeyboardEvent, edgeIndex: number) => {
    const th = spec.threads[edgeIndex];
    if (!th) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      props.onSelect({ kind: "edge", index: edgeIndex, labelActive: true });
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.key === "ArrowRight" ? 0.05 : -0.05;
      const nextAt = Math.max(0.08, Math.min(0.92, Number((th.labelAt + delta).toFixed(2))));
      props.onCommitSpec(updateEdge(spec, edgeIndex, { labelAt: nextAt }), {
        coalesceKey: `edge-at-${edgeIndex}`,
      });
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 8 : 2;
      const dxCell = Math.sqrt(3) * layout.gridR;
      const curOff = parseLength(th.labelOffset, dxCell);
      const nextOff = Math.max(0, Math.min(80, Math.round(curOff + (e.key === "ArrowUp" ? step : -step))));
      props.onCommitSpec(updateEdge(spec, edgeIndex, { labelOffset: `${nextOff}px` }), {
        coalesceKey: `edge-off-${edgeIndex}`,
      });
    }
  };

  return {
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
  };
}
