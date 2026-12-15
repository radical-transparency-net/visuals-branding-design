import {
  DEFAULT_TOKENS,
  hexToPx,
  obbCorners,
  parseLength,
  pointyHexVertices,
  type BundleOverride,
  type ComputedLayout,
  type FocusFilter,
  type MapSpec,
  type Point,
  type Station,
  type ThemeMode,
} from "@radical-transparency/rt-plot";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { computeAutoLatticeRoute, pxToNearestHex } from "../core/hexMath.js";
import {
  computeBundleLabelGhosts,
  computeEdgeLabelGhosts,
  computeStationLabelGhosts,
  resolveBundleLabelDrag,
  resolveEdgeLabelDrag,
  resolveStationLabelDrag,
} from "../core/labelDragMath.js";
import {
  addAnchor,
  addEdge,
  addStation,
  addZone,
  collectZoneContents,
  insertEdgeWaypoint,
  moveAnchor,
  moveEdgeWaypoint,
  moveStation,
  moveZoneWithContents,
  updateEdge,
  updateStation,
  updateZone,
  upsertBundleOverride,
  type ZoneMoveSnapshot,
} from "../core/mutations.js";
import {
  computeZoneLabelGhosts,
  defaultZoneLabelOffsetPx,
  resolveZoneLabelDrag,
  type RectCornerPos,
} from "../core/zoneLabelMath.js";
import type { Selection, ToolMode, ZoneDrawShape } from "../types/selection.js";

interface CommitOptions {
  coalesceKey?: string;
}

interface InteractiveCanvasProps {
  spec: MapSpec;
  layout: ComputedLayout;
  svgMarkup: string;
  theme: ThemeMode;
  tool: ToolMode;
  onChangeTool: (t: ToolMode) => void;
  addStationType: string;
  onChangeAddStationType: (nt: string) => void;
  zoneDrawShape: ZoneDrawShape;
  onChangeZoneDrawShape: (shape: ZoneDrawShape) => void;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  focusFilter: FocusFilter | undefined;
  onChangeFocus: (f: FocusFilter | undefined) => void;
  onPreviewSpec: (spec: MapSpec) => void;
  onCommitSpec: (spec: MapSpec, opts?: CommitOptions) => void;
  onWrapSelectionInZone: (ids: string[]) => void;
  onAnnounce?: (msg: string) => void;
}

type DragState =
  | null
  | { kind: "pan"; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
  | { kind: "station"; id: string; startCol: number; startRow: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "anchor"; id: string; startCol: number; startRow: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "waypoint"; edgeIndex: number; wpIndex: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "rect_corner"; zoneId: string; corner: "nw" | "se"; cells: [number, number, number, number]; moved: boolean }
  | { kind: "draw_zone"; startCol: number; startRow: number; curCol: number; curRow: number }
  | {
      kind: "zone";
      zoneId: string;
      baseSpec: MapSpec;
      snapshot: ZoneMoveSnapshot;
      startCol: number;
      startRow: number;
      curCol: number;
      curRow: number;
      moved: boolean;
    }
  | {
      kind: "zone_label";
      zoneId: string;
      moved: boolean;
      activeGhostKey?: string;
      guideFrom?: Point;
      guideTo?: Point;
      readout?: string;
      lastPatch?: Record<string, unknown>;
    }
  | {
      kind: "station_label";
      stationId: string;
      moved: boolean;
      activeGhostKey?: string;
      guideFrom?: Point;
      guideTo?: Point;
      readout?: string;
      lastPatch?: Partial<Pick<Station, "labelPos" | "labelOffsetXY" | "labelNudge">>;
    }
  | {
      kind: "edge_label";
      edgeIndex: number;
      moved: boolean;
      activeGhostKey?: string;
      guideFrom?: Point;
      guideTo?: Point;
      readout?: string;
      lastResult?: {
        seg: number;
        at: number;
        side: string;
        offset: string;
        dx: number;
        dy: number;
      };
    }
  | {
      kind: "bundle_label";
      bundleId: string;
      moved: boolean;
      activeGhostKey?: string;
      guideFrom?: Point;
      guideTo?: Point;
      readout?: string;
      lastOverride?: Partial<Omit<BundleOverride, "id">>;
    };

type InlineEditState =
  | null
  | { kind: "station"; id: string; text: string; svgX: number; svgY: number }
  | { kind: "edge"; index: number; text: string; svgX: number; svgY: number }
  | { kind: "bundle"; id: string; text: string; svgX: number; svgY: number }
  | {
      kind: "zone";
      id: string;
      text: string;
      badge: string;
      isSplit: boolean;
      focusField: "badge" | "text";
      svgX: number;
      svgY: number;
    };

const STATION_TYPES = Object.keys(DEFAULT_TOKENS.nodeTypes);
const HEX_EDGES = ["E", "SE", "SW", "W", "NW", "NE"] as const;
const COMPASS_KEYS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const RECT_CORNERS: RectCornerPos[] = ["TL", "TR", "BL", "BR"];

function applyEdgeLabelPosition(
  spec: MapSpec,
  edgeIndex: number,
  pos: { seg: number; at: number; side: string; offset: string; dx: number; dy: number },
): MapSpec {
  const th = spec.threads[edgeIndex];
  if (!th) return spec;
  const cleanedRoute = th.rawRoute.includes("$") ? th.rawRoute.filter((s) => s !== "$") : undefined;
  return updateEdge(spec, edgeIndex, {
    ...(cleanedRoute ? { rawRoute: cleanedRoute } : {}),
    labelSeg: pos.seg,
    labelAt: pos.at,
    labelSide: pos.side,
    labelOffset: pos.offset,
    labelDx: pos.dx,
    labelDy: pos.dy,
  });
}

export function InteractiveCanvas(props: InteractiveCanvasProps) {
  const { spec, layout, selection, tool } = props;
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<SVGSVGElement | null>(null);
  const inlineBoxRef = useRef<HTMLDivElement | null>(null);
  const inlineTextRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineBadgeRef = useRef<HTMLInputElement | null>(null);

  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 32, y: 24 });
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);
  const [drag, setDrag] = useState<DragState>(null);
  const [edgeDraft, setEdgeDraft] = useState<{ srcId: string; waypoints: Array<[number, number]> } | null>(null);
  const [inlineEdit, setInlineEdit] = useState<InlineEditState>(null);

  const fitToViewport = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const scale = Math.min(
      1.35,
      Math.max(0.25, Math.min((rect.width - 48) / layout.width, (rect.height - 48) / layout.height)),
    );
    setZoom(Number(scale.toFixed(2)));
    setPan({
      x: Math.round((rect.width - layout.width * scale) / 2),
      y: Math.round((rect.height - layout.height * scale) / 2),
    });
  }, [layout.width, layout.height]);

  const firstFitRef = useRef(true);
  useEffect(() => {
    if (firstFitRef.current) {
      firstFitRef.current = false;
      fitToViewport();
    }
  }, [fitToViewport]);

  useEffect(() => {
    if (tool !== "add_edge") setEdgeDraft(null);
  }, [tool]);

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
        const baseText = bOv?.text ?? bl.label.text.replace(/\s*\u00d7\d+$/, "");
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
  }, [fitToViewport, selection, openInlineForSelection]);

  const clientToSvgPt = useCallback((clientX: number, clientY: number): Point | null => {
    const svg = overlayRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());
    return [svgPt.x, svgPt.y];
  }, []);

  const clientToGridHex = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const svgPt = clientToSvgPt(clientX, clientY);
      if (!svgPt) return null;
      return pxToNearestHex(svgPt[0] - layout.originX, svgPt[1] - layout.originY, layout.gridR);
    },
    [clientToSvgPt, layout.originX, layout.originY, layout.gridR],
  );

  const cellToCanvas = useCallback(
    (col: number, row: number): [number, number] => {
      const [gx, gy] = hexToPx(col, row, layout.gridR);
      return [layout.originX + gx, layout.originY + gy];
    },
    [layout.originX, layout.originY, layout.gridR],
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(2.6, Math.max(0.25, Number((zoom * factor).toFixed(3))));
    const ratio = nextZoom / zoom;
    setZoom(nextZoom);
    setPan({
      x: mx - (mx - pan.x) * ratio,
      y: my - (my - pan.y) * ratio,
    });
  };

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

    // Select mode: background click clears selection & allows drag-pan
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
        const curPos = String(zraw.label_pos ?? "BL") as RectCornerPos;
        const idx = RECT_CORNERS.indexOf(curPos);
        const dir = e.key === "ArrowRight" ? 1 : -1;
        const nextPos = RECT_CORNERS[(idx + dir + RECT_CORNERS.length) % RECT_CORNERS.length]!;
        props.onCommitSpec(updateZone(spec, zid, { label_pos: nextPos }));
        props.onAnnounce?.(`Zone ${zid} label corner ${nextPos}`);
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

  // Active ghost sets for Zone, Station, Edge, or Bundle labels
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
  }, [inlineEdit, pan, zoom]);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="canvas-tools-bar">
        <div className="toolbar-group">
          <div className="segmented" role="toolbar" aria-label="Canvas interaction tools">
            <button
              type="button"
              className={tool === "select" ? "active" : ""}
              aria-pressed={tool === "select"}
              onClick={() => props.onChangeTool("select")}
              title="Select / Drag (V)"
            >
              Select
            </button>
            <button
              type="button"
              className={tool === "add_station" ? "active" : ""}
              aria-pressed={tool === "add_station"}
              onClick={() => props.onChangeTool("add_station")}
              title="Add Station (N)"
            >
              + Station
            </button>
            <button
              type="button"
              className={tool === "add_edge" ? "active" : ""}
              aria-pressed={tool === "add_edge"}
              onClick={() => props.onChangeTool("add_edge")}
              title="Connect Edge (E)"
            >
              + Edge
            </button>
            <button
              type="button"
              className={tool === "add_anchor" ? "active" : ""}
              aria-pressed={tool === "add_anchor"}
              onClick={() => props.onChangeTool("add_anchor")}
              title="Place Anchor (A)"
            >
              + @Anchor
            </button>
            <button
              type="button"
              className={tool === "draw_zone" ? "active" : ""}
              aria-pressed={tool === "draw_zone"}
              onClick={() => props.onChangeTool("draw_zone")}
              title="Draw Zone (Z)"
            >
              + Zone
            </button>
            <button
              type="button"
              className={tool === "focus" ? "active" : ""}
              aria-pressed={tool === "focus"}
              onClick={() => props.onChangeTool("focus")}
              title="Focus Preview (F)"
            >
              Focus
            </button>
          </div>

          {tool === "add_station" && (
            <select
              className="ctrl-select"
              aria-label="New station type"
              value={props.addStationType}
              onChange={(e) => props.onChangeAddStationType(e.target.value)}
            >
              {STATION_TYPES.map((nt) => (
                <option key={nt} value={nt}>
                  type: {nt}
                </option>
              ))}
            </select>
          )}

          {tool === "draw_zone" && (
            <select
              className="ctrl-select"
              aria-label="New zone shape"
              value={props.zoneDrawShape}
              onChange={(e) => props.onChangeZoneDrawShape(e.target.value as ZoneDrawShape)}
            >
              <option value="hex_hull">hex_hull</option>
              <option value="hex">hex</option>
              <option value="rect">rect</option>
            </select>
          )}

          {props.focusFilter && (
            <button type="button" className="btn" onClick={() => props.onChangeFocus(undefined)}>
              Clear Focus
            </button>
          )}
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="btn icon-only"
            aria-label="Zoom out"
            title="Zoom out (-)"
            onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}
          >
            −
          </button>
          <span
            aria-label="Zoom percentage"
            style={{ fontFamily: "var(--font-mono)", fontSize: "0.74rem", minWidth: 42, textAlign: "center" }}
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="btn icon-only"
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
          >
            +
          </button>
          <button
            type="button"
            className="btn"
            aria-label="Fit diagram to viewport"
            title="Fit diagram to viewport (0)"
            onClick={fitToViewport}
          >
            Fit
          </button>
        </div>
      </div>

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
            {/* 1. Zone hit targets (drag moves zone + all enclosed items on the 60° lattice) */}
            {layout.zones.map((zl) => {
              const zid = String(zl.spec.id ?? "");
              const isSel = selection?.kind === "zone" && selection.id === zid;
              const ptsStr = zl.points.map(([x, y]) => `${x},${y}`).join(" ");
              return (
                <polygon
                  key={`z_${zid}`}
                  className="canvas-focusable"
                  tabIndex={0}
                  role="button"
                  aria-label={`Zone ${zid}`}
                  aria-pressed={isSel}
                  points={ptsStr}
                  fill="transparent"
                  stroke={isSel ? accentStroke : "transparent"}
                  strokeWidth={isSel ? 2.2 : 0}
                  strokeDasharray={isSel ? "6 3" : undefined}
                  style={{
                    cursor:
                      tool === "focus"
                        ? "pointer"
                        : tool === "select"
                          ? drag?.kind === "zone" && drag.zoneId === zid
                            ? "grabbing"
                            : "grab"
                          : "inherit",
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      props.onSelect({ kind: "zone", id: zid });
                    } else if (
                      e.key === "ArrowLeft" ||
                      e.key === "ArrowRight" ||
                      e.key === "ArrowUp" ||
                      e.key === "ArrowDown"
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      const dc = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
                      const dr = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                      const snap = collectZoneContents(spec, layout, zid);
                      props.onCommitSpec(moveZoneWithContents(spec, snap, [0, 0], [dc, dr]), {
                        coalesceKey: `zone-move-${zid}`,
                      });
                      props.onAnnounce?.(`Moved zone ${zid} and ${snap.stationIds.length} station(s)`);
                    }
                  }}
                  onDoubleClick={(e) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    const pt = clientToSvgPt(e.clientX, e.clientY) ?? undefined;
                    openInlineForSelection({ kind: "zone", id: zid }, pt);
                  }}
                  onPointerDown={(e) => {
                    if (inlineEdit) commitInlineEdit(inlineEdit);
                    if (tool === "focus") {
                      e.stopPropagation();
                      props.onChangeFocus({ zones: [zid] });
                    } else if (tool === "select") {
                      e.stopPropagation();
                      props.onSelect({ kind: "zone", id: zid });
                      const startCell = clientToGridHex(e.clientX, e.clientY);
                      if (startCell) {
                        const snapshot = collectZoneContents(spec, layout, zid);
                        setDrag({
                          kind: "zone",
                          zoneId: zid,
                          baseSpec: spec,
                          snapshot,
                          startCol: startCell[0],
                          startRow: startCell[1],
                          curCol: startCell[0],
                          curRow: startCell[1],
                          moved: false,
                        });
                      }
                    }
                  }}
                >
                  <title>Drag zone to move all enclosed stations &amp; waypoints together · Double-click to edit label</title>
                </polygon>
              );
            })}

            {/* 2. Rect zone corner drag handles */}
            {selectedZone &&
              selectedZone.shape === "rect" &&
              Array.isArray(selectedZone.spec.cells) &&
              selectedZone.spec.cells.length === 4 && (() => {
                const cells = selectedZone.spec.cells as [number, number, number, number];
                const zid = String(selectedZone.spec.id ?? "");
                const [nwX, nwY] = cellToCanvas(cells[0], cells[1]);
                const [seX, seY] = cellToCanvas(cells[2], cells[3]);
                return (
                  <g>
                    {(
                      [
                        ["nw", nwX, nwY],
                        ["se", seX, seY],
                      ] as const
                    ).map(([corner, cx, cy]) => (
                      <rect
                        key={corner}
                        x={cx - 6}
                        y={cy - 6}
                        width={12}
                        height={12}
                        rx={2}
                        fill="#ffffff"
                        stroke={accentStroke}
                        strokeWidth={2}
                        style={{ cursor: "nwse-resize" }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDrag({ kind: "rect_corner", zoneId: zid, corner, cells, moved: false });
                        }}
                      />
                    ))}
                  </g>
                );
              })()}

            {/* 3. Wide transparent edge hit targets */}
            {layout.threads.map((tl) => {
              const isSel = selection?.kind === "edge" && selection.index === tl.thread.index;
              return (
                <g key={`e_${tl.thread.index}`}>
                  {isSel && (
                    <path
                      d={tl.pathD}
                      fill="none"
                      stroke={accentStroke}
                      strokeOpacity={0.32}
                      strokeWidth={9}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      pointerEvents="none"
                    />
                  )}
                  <path
                    className="canvas-focusable"
                    tabIndex={0}
                    role="button"
                    aria-label={`Edge ${tl.thread.src} to ${tl.thread.tgt} (${tl.thread.rawType})`}
                    aria-pressed={isSel}
                    d={tl.pathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    style={{ cursor: tool === "select" ? "pointer" : "inherit" }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        props.onSelect({ kind: "edge", index: tl.thread.index });
                      }
                    }}
                    onDoubleClick={(e) => {
                      if (tool !== "select") return;
                      e.stopPropagation();
                      openInlineForSelection({ kind: "edge", index: tl.thread.index });
                    }}
                    onPointerDown={(e) => {
                      if (inlineEdit) commitInlineEdit(inlineEdit);
                      if (tool === "select") {
                        e.stopPropagation();
                        props.onSelect({ kind: "edge", index: tl.thread.index });
                      }
                    }}
                  />
                </g>
              );
            })}

            {/* 4. Bundle pill hit targets (drag for corridor ghosts, double-click to edit) */}
            {layout.bundleLabels.map((bl) => {
              if (!bl.label.pillRect) return null;
              const [rx, ry, rw, rh] = bl.label.pillRect;
              const isSel = selection?.kind === "bundle" && selection.id === bl.id;
              return (
                <rect
                  key={`b_${bl.id}`}
                  className="canvas-focusable"
                  tabIndex={0}
                  role="button"
                  aria-label={`Bundle ${bl.label.text}`}
                  aria-pressed={isSel}
                  x={rx - 3}
                  y={ry - 3}
                  width={rw + 6}
                  height={rh + 6}
                  rx={rh / 2 + 2}
                  fill="transparent"
                  stroke={isSel ? accentStroke : "transparent"}
                  strokeWidth={2}
                  strokeDasharray={isSel && selection?.kind === "bundle" && selection.labelActive ? "4 2" : undefined}
                  style={{ cursor: tool === "select" ? "grab" : "inherit" }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      props.onSelect({ kind: "bundle", id: bl.id, labelActive: true });
                    }
                  }}
                  onDoubleClick={(e) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    openInlineForSelection({ kind: "bundle", id: bl.id });
                  }}
                  onPointerDown={(e) => {
                    if (inlineEdit) commitInlineEdit(inlineEdit);
                    if (tool === "select") {
                      e.stopPropagation();
                      props.onSelect({ kind: "bundle", id: bl.id, labelActive: true });
                      setDrag({ kind: "bundle_label", bundleId: bl.id, moved: false });
                    }
                  }}
                >
                  <title>Drag bundle pill to slide along corridor · Double-click to edit text</title>
                </rect>
              );
            })}

            {/* 5. Named @anchor diamonds */}
            {Object.values(spec.anchors).map((anc) => {
              const [ax, ay] = cellToCanvas(anc.col, anc.row);
              const isSel = selection?.kind === "anchor" && selection.id === anc.id;
              return (
                <g
                  key={`anc_${anc.id}`}
                  className="canvas-focusable"
                  tabIndex={0}
                  role="button"
                  aria-label={`Anchor @${anc.id} at ${anc.col}, ${anc.row}`}
                  aria-pressed={isSel}
                  transform={`translate(${ax}, ${ay})`}
                  style={{ cursor: tool === "select" ? "grab" : "inherit" }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      props.onSelect({ kind: "anchor", id: anc.id });
                    } else if (
                      e.key === "ArrowLeft" ||
                      e.key === "ArrowRight" ||
                      e.key === "ArrowUp" ||
                      e.key === "ArrowDown"
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      const dc = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
                      const dr = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                      const nc = anc.col + dc;
                      const nr = anc.row + dr;
                      props.onCommitSpec(moveAnchor(spec, anc.id, nc, nr), { coalesceKey: `anc-${anc.id}` });
                      props.onAnnounce?.(`Moved anchor @${anc.id} to ${nc}, ${nr}`);
                    }
                  }}
                  onPointerDown={(e) => {
                    if (tool !== "select") return;
                    if (inlineEdit) commitInlineEdit(inlineEdit);
                    e.stopPropagation();
                    props.onSelect({ kind: "anchor", id: anc.id });
                    setDrag({
                      kind: "anchor",
                      id: anc.id,
                      startCol: anc.col,
                      startRow: anc.row,
                      curCol: anc.col,
                      curRow: anc.row,
                      moved: false,
                    });
                  }}
                >
                  <rect
                    x={-6}
                    y={-6}
                    width={12}
                    height={12}
                    transform="rotate(45)"
                    fill={isSel ? accentStroke : "#ffffff"}
                    fillOpacity={0.9}
                    stroke={accentStroke}
                    strokeWidth={1.8}
                  />
                  <title>@{anc.id} [{anc.col}, {anc.row}]</title>
                </g>
              );
            })}

            {/* 6. Selected edge: draggable waypoints + midpoint '+' bend inserters */}
            {selectedThread && (() => {
              const th = selectedThread.thread;
              const srcSt = spec.stations[th.src];
              const tgtSt = spec.stations[th.tgt];
              if (!srcSt || !tgtSt) return null;

              const wpCells: Array<[number, number]> = th.route.map(([c, r]) => [c, r]);
              const fullCells: Array<[number, number]> = [
                [srcSt.col, srcSt.row],
                ...wpCells,
                [tgtSt.col, tgtSt.row],
              ];
              const nonDollarSteps = (th.rawRoute.length > 0 ? th.rawRoute : []).filter((s) => s !== "$");

              return (
                <g>
                  {fullCells.slice(0, -1).map((aCell, spanIdx) => {
                    const bCell = fullCells[spanIdx + 1]!;
                    const [ax, ay] = cellToCanvas(aCell[0], aCell[1]);
                    const [bx, by] = cellToCanvas(bCell[0], bCell[1]);
                    const mx = 0.5 * (ax + bx);
                    const my = 0.5 * (ay + by);
                    if (Math.hypot(bx - ax, by - ay) < 34) return null;
                    return (
                      <g
                        key={`plus_${spanIdx}`}
                        transform={`translate(${mx}, ${my})`}
                        style={{ cursor: "copy" }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          const midHex = pxToNearestHex(
                            mx - layout.originX,
                            my - layout.originY,
                            layout.gridR,
                          );
                          props.onCommitSpec(
                            insertEdgeWaypoint(spec, th.index, spanIdx, midHex[0], midHex[1]),
                          );
                        }}
                      >
                        <circle r={7} fill="#ffffff" stroke={accentStroke} strokeWidth={1.5} />
                        <path d="M -3.5 0 H 3.5 M 0 -3.5 V 3.5" stroke={accentStroke} strokeWidth={1.6} />
                        <title>Insert bend waypoint</title>
                      </g>
                    );
                  })}

                  {wpCells.map(([wc, wr], wpIdx) => {
                    const [wx, wy] = cellToCanvas(wc, wr);
                    const rawStep = nonDollarSteps[wpIdx];
                    const isAnc = typeof rawStep === "string" && rawStep.startsWith("@");
                    return (
                      <g
                        key={`wp_${wpIdx}`}
                        transform={`translate(${wx}, ${wy})`}
                        style={{ cursor: "grab" }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDrag({
                            kind: "waypoint",
                            edgeIndex: th.index,
                            wpIndex: wpIdx,
                            curCol: wc,
                            curRow: wr,
                            moved: false,
                          });
                        }}
                      >
                        {isAnc ? (
                          <rect
                            x={-7}
                            y={-7}
                            width={14}
                            height={14}
                            transform="rotate(45)"
                            fill={accentStroke}
                            stroke="#ffffff"
                            strokeWidth={2}
                          />
                        ) : (
                          <circle r={6.5} fill={accentStroke} stroke="#ffffff" strokeWidth={2} />
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })()}

            {/* 7. Station hit targets & selection rings */}
            {Object.values(layout.stations).map((sl) => {
              const nid = sl.station.id;
              const isSel = selectedStationIds.has(nid);
              const isDraftSrc = edgeDraft?.srcId === nid;
              const verts = pointyHexVertices(sl.cx, sl.cy, sl.outerR + 4);
              const ptsStr = verts.map(([x, y]) => `${x},${y}`).join(" ");
              return (
                <polygon
                  key={`st_${nid}`}
                  className="canvas-focusable"
                  tabIndex={0}
                  role="button"
                  aria-label={`Station ${nid} (${sl.station.nodeType}) at ${sl.station.col}, ${sl.station.row}`}
                  aria-pressed={isSel}
                  points={ptsStr}
                  fill="transparent"
                  stroke={isSel || isDraftSrc ? accentStroke : "transparent"}
                  strokeWidth={isSel || isDraftSrc ? 2.4 : 0}
                  strokeDasharray={isSel || isDraftSrc ? "5 3" : undefined}
                  style={{
                    cursor:
                      tool === "select"
                        ? "grab"
                        : tool === "add_edge" || tool === "focus"
                          ? "pointer"
                          : "inherit",
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      props.onSelect({ kind: "station", id: nid });
                    } else if (
                      e.key === "ArrowLeft" ||
                      e.key === "ArrowRight" ||
                      e.key === "ArrowUp" ||
                      e.key === "ArrowDown"
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      const dc = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
                      const dr = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                      const nc = sl.station.col + dc;
                      const nr = sl.station.row + dr;
                      props.onCommitSpec(moveStation(spec, nid, nc, nr), { coalesceKey: `st-${nid}` });
                      props.onAnnounce?.(`Moved station ${nid} to ${nc}, ${nr}`);
                    }
                  }}
                  onDoubleClick={(e) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    openInlineForSelection({ kind: "station", id: nid });
                  }}
                  onPointerDown={(e) => handleStationPointerDown(e, nid)}
                />
              );
            })}

            {/* 8a. Station label hit targets (drag for compass ghosts + nudge, double-click to edit) */}
            {Object.values(layout.stations).map((sl) => {
              if (!sl.label) return null;
              const nid = sl.station.id;
              const lbl = sl.label;
              const isLabelActive =
                selection?.kind === "station" && selection.id === nid && Boolean(selection.labelActive);
              const corners = obbCorners(lbl.obb);
              const polyPts = corners.map(([x, y]) => `${x},${y}`).join(" ");
              return lbl.pillRect ? (
                <rect
                  key={`slbl_${nid}`}
                  className="canvas-focusable"
                  tabIndex={0}
                  role="button"
                  aria-label={`Station ${nid} label ${lbl.text}`}
                  aria-pressed={isLabelActive}
                  x={lbl.pillRect[0] - 2}
                  y={lbl.pillRect[1] - 2}
                  width={lbl.pillRect[2] + 4}
                  height={lbl.pillRect[3] + 4}
                  rx={6}
                  fill="transparent"
                  stroke={isLabelActive ? accentStroke : "transparent"}
                  strokeWidth={isLabelActive ? 1.8 : 0}
                  strokeDasharray={isLabelActive ? "4 2" : undefined}
                  style={{ cursor: tool === "select" ? "grab" : "inherit" }}
                  onKeyDown={(e) => nudgeStationLabelByKey(e, nid)}
                  onDoubleClick={(e) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    openInlineForSelection({ kind: "station", id: nid });
                  }}
                  onPointerDown={(e) => {
                    if (tool !== "select") return;
                    if (inlineEdit) commitInlineEdit(inlineEdit);
                    e.stopPropagation();
                    props.onSelect({ kind: "station", id: nid, labelActive: true });
                    setDrag({ kind: "station_label", stationId: nid, moved: false });
                  }}
                >
                  <title>Drag station label to compass ghost or offset · Double-click to edit</title>
                </rect>
              ) : (
                <polygon
                  key={`slbl_${nid}`}
                  className="canvas-focusable"
                  tabIndex={0}
                  role="button"
                  aria-label={`Station ${nid} label ${lbl.text}`}
                  aria-pressed={isLabelActive}
                  points={polyPts}
                  fill="transparent"
                  stroke={isLabelActive ? accentStroke : "transparent"}
                  strokeWidth={isLabelActive ? 1.8 : 0}
                  strokeDasharray={isLabelActive ? "4 2" : undefined}
                  style={{ cursor: tool === "select" ? "grab" : "inherit" }}
                  onKeyDown={(e) => nudgeStationLabelByKey(e, nid)}
                  onDoubleClick={(e) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    openInlineForSelection({ kind: "station", id: nid });
                  }}
                  onPointerDown={(e) => {
                    if (tool !== "select") return;
                    if (inlineEdit) commitInlineEdit(inlineEdit);
                    e.stopPropagation();
                    props.onSelect({ kind: "station", id: nid, labelActive: true });
                    setDrag({ kind: "station_label", stationId: nid, moved: false });
                  }}
                >
                  <title>Drag station label to compass ghost or offset · Double-click to edit</title>
                </polygon>
              );
            })}

            {/* 8b. Single-edge label hit targets */}
            {layout.threads.map((tl) => {
              if (!tl.label) return null;
              const idx = tl.thread.index;
              const lbl = tl.label;
              const isLabelActive =
                selection?.kind === "edge" && selection.index === idx && Boolean(selection.labelActive);
              const corners = obbCorners(lbl.obb);
              const polyPts = corners.map(([x, y]) => `${x},${y}`).join(" ");
              return lbl.pillRect ? (
                <rect
                  key={`elbl_${idx}`}
                  className="canvas-focusable"
                  tabIndex={0}
                  role="button"
                  aria-label={`Edge #${idx} label ${lbl.text}`}
                  aria-pressed={isLabelActive}
                  x={lbl.pillRect[0] - 2}
                  y={lbl.pillRect[1] - 2}
                  width={lbl.pillRect[2] + 4}
                  height={lbl.pillRect[3] + 4}
                  rx={lbl.pillRect[3] / 2 + 2}
                  fill="transparent"
                  stroke={isLabelActive ? accentStroke : "transparent"}
                  strokeWidth={isLabelActive ? 1.8 : 0}
                  strokeDasharray={isLabelActive ? "4 2" : undefined}
                  style={{ cursor: tool === "select" ? "grab" : "inherit" }}
                  onKeyDown={(e) => nudgeEdgeLabelByKey(e, idx)}
                  onDoubleClick={(e) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    openInlineForSelection({ kind: "edge", index: idx });
                  }}
                  onPointerDown={(e) => {
                    if (tool !== "select") return;
                    if (inlineEdit) commitInlineEdit(inlineEdit);
                    e.stopPropagation();
                    props.onSelect({ kind: "edge", index: idx, labelActive: true });
                    setDrag({ kind: "edge_label", edgeIndex: idx, moved: false });
                  }}
                >
                  <title>Drag edge label along span or outward · Double-click to edit</title>
                </rect>
              ) : (
                <polygon
                  key={`elbl_${idx}`}
                  className="canvas-focusable"
                  tabIndex={0}
                  role="button"
                  aria-label={`Edge #${idx} label ${lbl.text}`}
                  aria-pressed={isLabelActive}
                  points={polyPts}
                  fill="transparent"
                  stroke={isLabelActive ? accentStroke : "transparent"}
                  strokeWidth={isLabelActive ? 1.8 : 0}
                  strokeDasharray={isLabelActive ? "4 2" : undefined}
                  style={{ cursor: tool === "select" ? "grab" : "inherit" }}
                  onKeyDown={(e) => nudgeEdgeLabelByKey(e, idx)}
                  onDoubleClick={(e) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    openInlineForSelection({ kind: "edge", index: idx });
                  }}
                  onPointerDown={(e) => {
                    if (tool !== "select") return;
                    if (inlineEdit) commitInlineEdit(inlineEdit);
                    e.stopPropagation();
                    props.onSelect({ kind: "edge", index: idx, labelActive: true });
                    setDrag({ kind: "edge_label", edgeIndex: idx, moved: false });
                  }}
                >
                  <title>Drag edge label along span or outward · Double-click to edit</title>
                </polygon>
              );
            })}

            {/* 8c. Zone label & badge hit targets */}
            {layout.zones.map((zl) => {
              if (!zl.label) return null;
              const zid = String(zl.spec.id ?? "");
              const isLabelActive =
                selection?.kind === "zone" && selection.id === zid && Boolean(selection.labelActive);
              const lbl = zl.label;
              const corners = obbCorners(lbl.obb);
              const polyPts = corners.map(([x, y]) => `${x},${y}`).join(" ");
              const handleX = lbl.obb.cx;
              const handleY = lbl.obb.cy + (lbl.pillRect ? lbl.pillRect[3] * 0.5 + 8 : 12);

              return (
                <g key={`zlbl_${zid}`}>
                  {lbl.pillRect ? (
                    <rect
                      className="canvas-focusable"
                      tabIndex={0}
                      role="button"
                      aria-label={`Zone ${zid} label ${lbl.badgeText ?? ""} ${lbl.text}`}
                      aria-pressed={isLabelActive}
                      x={lbl.pillRect[0] - 3}
                      y={lbl.pillRect[1] - 3}
                      width={lbl.pillRect[2] + 6}
                      height={lbl.pillRect[3] + 6}
                      rx={6}
                      fill="transparent"
                      stroke={isLabelActive ? accentStroke : "transparent"}
                      strokeWidth={isLabelActive ? 2 : 0}
                      strokeDasharray={isLabelActive ? "4 2" : undefined}
                      style={{ cursor: tool === "select" ? (drag?.kind === "zone_label" ? "grabbing" : "grab") : "inherit" }}
                      onKeyDown={(e) => nudgeZoneLabelByKey(e, zid)}
                      onDoubleClick={(e) => {
                        if (tool !== "select") return;
                        e.stopPropagation();
                        const pt = clientToSvgPt(e.clientX, e.clientY) ?? undefined;
                        openInlineForSelection({ kind: "zone", id: zid }, pt);
                      }}
                      onPointerDown={(e) => {
                        if (tool !== "select") return;
                        if (inlineEdit) commitInlineEdit(inlineEdit);
                        e.stopPropagation();
                        props.onSelect({ kind: "zone", id: zid, labelActive: true });
                        setDrag({ kind: "zone_label", zoneId: zid, moved: false });
                      }}
                    >
                      <title>Drag to move across edges &amp; adjust offset · Double-click to edit badge/text</title>
                    </rect>
                  ) : (
                    <polygon
                      className="canvas-focusable"
                      tabIndex={0}
                      role="button"
                      aria-label={`Zone ${zid} label ${lbl.text}`}
                      aria-pressed={isLabelActive}
                      points={polyPts}
                      fill="transparent"
                      stroke={isLabelActive ? accentStroke : "transparent"}
                      strokeWidth={isLabelActive ? 2 : 0}
                      strokeDasharray={isLabelActive ? "4 2" : undefined}
                      style={{ cursor: tool === "select" ? (drag?.kind === "zone_label" ? "grabbing" : "grab") : "inherit" }}
                      onKeyDown={(e) => nudgeZoneLabelByKey(e, zid)}
                      onDoubleClick={(e) => {
                        if (tool !== "select") return;
                        e.stopPropagation();
                        const pt = clientToSvgPt(e.clientX, e.clientY) ?? undefined;
                        openInlineForSelection({ kind: "zone", id: zid }, pt);
                      }}
                      onPointerDown={(e) => {
                        if (tool !== "select") return;
                        if (inlineEdit) commitInlineEdit(inlineEdit);
                        e.stopPropagation();
                        props.onSelect({ kind: "zone", id: zid, labelActive: true });
                        setDrag({ kind: "zone_label", zoneId: zid, moved: false });
                      }}
                    >
                      <title>Drag to move across edges &amp; adjust offset · Double-click to edit</title>
                    </polygon>
                  )}

                  {isLabelActive && !drag && (
                    <g
                      transform={`translate(${handleX}, ${handleY})`}
                      style={{ cursor: "grab" }}
                      onPointerDown={(e) => {
                        if (tool !== "select") return;
                        e.stopPropagation();
                        setDrag({ kind: "zone_label", zoneId: zid, moved: false });
                      }}
                    >
                      <circle r={5.5} fill={accentStroke} stroke="#ffffff" strokeWidth={1.8} />
                      <title>Drag to slide along edge or adjust offset</title>
                    </g>
                  )}
                </g>
              );
            })}

            {/* 9a. Zone label magnet-snap ghosts */}
            {activeLabelZone && zoneLabelGhosts.length > 0 && (() => {
              const zid = String(activeLabelZone.spec.id ?? "");
              const activeKey =
                drag?.kind === "zone_label" && drag.activeGhostKey
                  ? drag.activeGhostKey
                  : `${String(activeLabelZone.spec.label_edge ?? "NE")}:${
                      String(activeLabelZone.spec.label_side ?? "inside") === "outside" ? "outside" : "inside"
                    }`;
              return (
                <g aria-label="Zone label placement ghosts">
                  {zoneLabelGhosts.map((g) => {
                    const isActive = g.key === activeKey;
                    const xf = g.angleDeg
                      ? `translate(${g.cx}, ${g.cy}) rotate(${g.angleDeg})`
                      : `translate(${g.cx}, ${g.cy})`;
                    return (
                      <g
                        key={g.key}
                        transform={xf}
                        style={{ cursor: "pointer" }}
                        onPointerDown={(e) => {
                          if (tool !== "select") return;
                          e.stopPropagation();
                          const patch: Record<string, unknown> =
                            g.shape === "poly"
                              ? {
                                  label_edge: g.edge,
                                  label_side: g.side,
                                  label_t: undefined,
                                  label_offset: undefined,
                                }
                              : {
                                  label_pos: g.pos,
                                  label_side: g.side,
                                  label_offset: g.side === "inside" ? undefined : "12px",
                                };
                          props.onCommitSpec(updateZone(spec, zid, patch));
                          props.onSelect({ kind: "zone", id: zid, labelActive: true });
                          props.onAnnounce?.(`Snapped zone ${zid} label to ${g.label}`);
                        }}
                      >
                        <rect
                          x={-26}
                          y={-9}
                          width={52}
                          height={18}
                          rx={9}
                          fill={accentStroke}
                          fillOpacity={isActive ? 0.24 : 0.08}
                          stroke={accentStroke}
                          strokeOpacity={isActive ? 0.95 : 0.55}
                          strokeWidth={isActive ? 1.8 : 1.2}
                          strokeDasharray="3 2"
                        />
                        <text
                          x={0}
                          y={0}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={8.5}
                          fontFamily="var(--font-mono)"
                          fontWeight={700}
                          fill={accentStroke}
                          pointerEvents="none"
                        >
                          {g.label}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}

            {/* 9b. Station label compass magnet-snap ghosts */}
            {activeLabelStation && stationLabelGhosts.length > 0 && (() => {
              const sid = activeLabelStation.station.id;
              const activeCompass =
                drag?.kind === "station_label" && drag.activeGhostKey
                  ? drag.activeGhostKey
                  : activeLabelStation.station.labelPos ?? "N";
              return (
                <g aria-label="Station label compass ghosts">
                  {stationLabelGhosts.map((g) => {
                    const isActive = g.compass === activeCompass;
                    return (
                      <g
                        key={g.compass}
                        transform={`translate(${g.cx}, ${g.cy})`}
                        style={{ cursor: "pointer" }}
                        onPointerDown={(e) => {
                          if (tool !== "select") return;
                          e.stopPropagation();
                          props.onCommitSpec(
                            updateStation(spec, sid, {
                              labelPos: g.compass,
                              labelOffsetXY: null,
                              labelNudge: ["0px", "0px"],
                            }),
                          );
                          props.onSelect({ kind: "station", id: sid, labelActive: true });
                          props.onAnnounce?.(`Snapped station ${sid} label to ${g.compass}`);
                        }}
                      >
                        <rect
                          x={-15}
                          y={-9}
                          width={30}
                          height={18}
                          rx={9}
                          fill={accentStroke}
                          fillOpacity={isActive ? 0.24 : 0.08}
                          stroke={accentStroke}
                          strokeOpacity={isActive ? 0.95 : 0.55}
                          strokeWidth={isActive ? 1.8 : 1.2}
                          strokeDasharray="3 2"
                        />
                        <text
                          x={0}
                          y={0}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={8.5}
                          fontFamily="var(--font-mono)"
                          fontWeight={700}
                          fill={accentStroke}
                          pointerEvents="none"
                        >
                          {g.compass}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}

            {/* 9c. Edge label span+side magnet-snap ghosts */}
            {activeLabelEdge && edgeLabelGhosts.length > 0 && (() => {
              const idx = activeLabelEdge.thread.index;
              const activeKey = drag?.kind === "edge_label" ? drag.activeGhostKey : undefined;
              return (
                <g aria-label="Edge label placement ghosts">
                  {edgeLabelGhosts.map((g) => {
                    const isActive = g.key === activeKey;
                    const xf = g.angleDeg
                      ? `translate(${g.cx}, ${g.cy}) rotate(${g.angleDeg})`
                      : `translate(${g.cx}, ${g.cy})`;
                    return (
                      <g
                        key={g.key}
                        transform={xf}
                        style={{ cursor: "pointer" }}
                        onPointerDown={(e) => {
                          if (tool !== "select") return;
                          e.stopPropagation();
                          props.onCommitSpec(
                            applyEdgeLabelPosition(spec, idx, {
                              seg: g.seg,
                              at: g.at,
                              side: g.side,
                              offset: g.offset,
                              dx: 0,
                              dy: 0,
                            }),
                          );
                          props.onSelect({ kind: "edge", index: idx, labelActive: true });
                          props.onAnnounce?.(`Snapped edge #${idx} label to ${g.label}`);
                        }}
                      >
                        <rect
                          x={-28}
                          y={-9}
                          width={56}
                          height={18}
                          rx={9}
                          fill={accentStroke}
                          fillOpacity={isActive ? 0.24 : 0.08}
                          stroke={accentStroke}
                          strokeOpacity={isActive ? 0.95 : 0.55}
                          strokeWidth={isActive ? 1.8 : 1.2}
                          strokeDasharray="3 2"
                        />
                        <text
                          x={0}
                          y={0}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={8.2}
                          fontFamily="var(--font-mono)"
                          fontWeight={700}
                          fill={accentStroke}
                          pointerEvents="none"
                        >
                          {g.label}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}

            {/* 9d. Bundle label corridor ghosts */}
            {activeLabelBundle && bundleLabelGhosts.length > 0 && (() => {
              const bid = activeLabelBundle.id;
              const activeKey = drag?.kind === "bundle_label" ? drag.activeGhostKey : undefined;
              return (
                <g aria-label="Bundle label placement ghosts">
                  {bundleLabelGhosts.map((g) => {
                    const isActive = g.key === activeKey;
                    return (
                      <g
                        key={g.key}
                        transform={`translate(${g.cx}, ${g.cy})`}
                        style={{ cursor: "pointer" }}
                        onPointerDown={(e) => {
                          if (tool !== "select") return;
                          e.stopPropagation();
                          props.onCommitSpec(
                            upsertBundleOverride(spec, bid, {
                              at: g.at,
                              side: g.side,
                              offset: g.offset,
                              dx: 0,
                              dy: 0,
                            }),
                          );
                          props.onSelect({ kind: "bundle", id: bid, labelActive: true });
                          props.onAnnounce?.(`Snapped bundle ${bid} label to ${g.label}`);
                        }}
                      >
                        <rect
                          x={-24}
                          y={-9}
                          width={48}
                          height={18}
                          rx={9}
                          fill={accentStroke}
                          fillOpacity={isActive ? 0.24 : 0.08}
                          stroke={accentStroke}
                          strokeOpacity={isActive ? 0.95 : 0.55}
                          strokeWidth={isActive ? 1.8 : 1.2}
                          strokeDasharray="3 2"
                        />
                        <text
                          x={0}
                          y={0}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={8.2}
                          fontFamily="var(--font-mono)"
                          fontWeight={700}
                          fill={accentStroke}
                          pointerEvents="none"
                        >
                          {g.label}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}

            {/* 10. Live offset ruler guide during any label drag */}
            {activeGuide && (
              <g pointerEvents="none">
                <line
                  x1={activeGuide.from[0]}
                  y1={activeGuide.from[1]}
                  x2={activeGuide.to[0]}
                  y2={activeGuide.to[1]}
                  stroke={accentStroke}
                  strokeWidth={1.6}
                  strokeDasharray="3 2"
                />
                <circle cx={activeGuide.from[0]} cy={activeGuide.from[1]} r={3.5} fill={accentStroke} />
                <circle
                  cx={activeGuide.to[0]}
                  cy={activeGuide.to[1]}
                  r={4}
                  fill="#ffffff"
                  stroke={accentStroke}
                  strokeWidth={1.8}
                />
                {activeGuide.readout && (
                  <g transform={`translate(${activeGuide.to[0]}, ${activeGuide.to[1] - 20})`}>
                    <rect
                      x={-96}
                      y={-9}
                      width={192}
                      height={18}
                      rx={4}
                      fill={props.theme === "dark" ? "#0b1c30" : "#ffffff"}
                      stroke={accentStroke}
                      strokeWidth={1.2}
                    />
                    <text
                      x={0}
                      y={0}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={9}
                      fontFamily="var(--font-mono)"
                      fontWeight={700}
                      fill={accentStroke}
                    >
                      {activeGuide.readout}
                    </text>
                  </g>
                )}
              </g>
            )}

            {/* Ghost previews for add_station / add_anchor / draw_zone / add_edge */}
            {hoverCell && (tool === "add_station" || tool === "add_anchor") && (() => {
              const [hx, hy] = cellToCanvas(hoverCell[0], hoverCell[1]);
              const verts = pointyHexVertices(hx, hy, 18.5);
              return (
                <g pointerEvents="none" opacity={0.7}>
                  {tool === "add_station" ? (
                    <polygon
                      points={verts.map(([x, y]) => `${x},${y}`).join(" ")}
                      fill={accentStroke}
                      fillOpacity={0.14}
                      stroke={accentStroke}
                      strokeWidth={2}
                      strokeDasharray="4 3"
                    />
                  ) : (
                    <rect
                      x={hx - 7}
                      y={hy - 7}
                      width={14}
                      height={14}
                      transform={`rotate(45 ${hx} ${hy})`}
                      fill={accentStroke}
                      fillOpacity={0.25}
                      stroke={accentStroke}
                      strokeWidth={2}
                    />
                  )}
                  <text
                    x={hx}
                    y={hy - 26}
                    textAnchor="middle"
                    fontSize={10}
                    fontFamily="var(--font-mono)"
                    fill={accentStroke}
                    fontWeight={700}
                  >
                    [{hoverCell[0]}, {hoverCell[1]}]
                  </text>
                </g>
              );
            })()}

            {edgeDraft && draftPointsStr && (
              <polyline
                points={draftPointsStr}
                fill="none"
                stroke={accentStroke}
                strokeWidth={2.5}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}

            {drag?.kind === "draw_zone" && (() => {
              const [x1, y1] = cellToCanvas(drag.startCol, drag.startRow);
              const [x2, y2] = cellToCanvas(drag.curCol, drag.curRow);
              const rx = Math.min(x1, x2) - 24;
              const ry = Math.min(y1, y2) - 24;
              const rw = Math.abs(x2 - x1) + 48;
              const rh = Math.abs(y2 - y1) + 48;
              return (
                <rect
                  x={rx}
                  y={ry}
                  width={rw}
                  height={rh}
                  rx={12}
                  fill={accentStroke}
                  fillOpacity={0.1}
                  stroke={accentStroke}
                  strokeWidth={2}
                  strokeDasharray="6 3"
                  pointerEvents="none"
                />
              );
            })()}
          </svg>
        </div>

        {/* Floating inline sandbox label editor */}
        {inlineEdit && inlinePos && (
          <div
            ref={inlineBoxRef}
            className="inline-label-editor"
            role="dialog"
            aria-label="Inline label editor"
            style={{ left: inlinePos.left, top: inlinePos.top }}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                setInlineEdit(null);
              }
            }}
            onBlur={(e) => {
              const nextFocus = e.relatedTarget as Node | null;
              if (nextFocus && inlineBoxRef.current?.contains(nextFocus)) return;
              commitInlineEdit(inlineEdit);
            }}
          >
            {inlineEdit.kind === "zone" && inlineEdit.isSplit ? (
              <div className="inline-split-row">
                <input
                  ref={inlineBadgeRef}
                  type="text"
                  aria-label="Zone split pill badge"
                  placeholder="Badge"
                  value={inlineEdit.badge}
                  style={{ width: 78 }}
                  onChange={(e) => setInlineEdit({ ...inlineEdit, badge: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitInlineEdit(inlineEdit);
                    }
                  }}
                />
                <textarea
                  ref={inlineTextRef}
                  aria-label="Zone label text"
                  placeholder="Zone text"
                  rows={1}
                  value={inlineEdit.text}
                  onChange={(e) => setInlineEdit({ ...inlineEdit, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      commitInlineEdit(inlineEdit);
                    }
                  }}
                />
              </div>
            ) : (
              <textarea
                ref={inlineTextRef}
                aria-label="Label text"
                placeholder="Label text (empty hides)"
                rows={inlineEdit.text.includes("\n") ? 2 : 1}
                value={inlineEdit.text}
                onChange={(e) => setInlineEdit({ ...inlineEdit, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commitInlineEdit(inlineEdit);
                  }
                }}
              />
            )}
            <div className="inline-editor-hint">
              <span>Enter: apply · Shift+Enter: newline · Esc: cancel</span>
            </div>
          </div>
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
