import {
  DEFAULT_TOKENS,
  hexToPx,
  pointyHexVertices,
  type ComputedLayout,
  type FocusFilter,
  type MapSpec,
  type ThemeMode,
} from "@radical-transparency/rt-plot";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { computeAutoLatticeRoute, pxToNearestHex } from "../core/hexMath.js";
import {
  addAnchor,
  addEdge,
  addStation,
  addZone,
  insertEdgeWaypoint,
  moveAnchor,
  moveEdgeWaypoint,
  moveStation,
  updateZone,
} from "../core/mutations.js";
import type { Selection, ToolMode, ZoneDrawShape } from "../types/selection.js";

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
  onCommitSpec: (spec: MapSpec) => void;
  onWrapSelectionInZone: (ids: string[]) => void;
}

type DragState =
  | null
  | { kind: "pan"; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
  | { kind: "station"; id: string; startCol: number; startRow: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "anchor"; id: string; startCol: number; startRow: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "waypoint"; edgeIndex: number; wpIndex: number; curCol: number; curRow: number; moved: boolean }
  | { kind: "rect_corner"; zoneId: string; corner: "nw" | "se"; cells: [number, number, number, number]; moved: boolean }
  | { kind: "draw_zone"; startCol: number; startRow: number; curCol: number; curRow: number };

const STATION_TYPES = Object.keys(DEFAULT_TOKENS.nodeTypes);

export function InteractiveCanvas(props: InteractiveCanvasProps) {
  const { spec, layout, selection, tool } = props;
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<SVGSVGElement | null>(null);

  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 32, y: 24 });
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);
  const [drag, setDrag] = useState<DragState>(null);
  const [edgeDraft, setEdgeDraft] = useState<{ srcId: string; waypoints: Array<[number, number]> } | null>(null);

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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEdgeDraft(null);
        setDrag(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const clientToGridHex = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const svg = overlayRef.current;
      if (!svg) return null;
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      return pxToNearestHex(svgPt.x - layout.originX, svgPt.y - layout.originY, layout.gridR);
    },
    [layout.originX, layout.originY, layout.gridR],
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
      return;
    }

    if (tool === "add_anchor") {
      let i = 1;
      while (`anchor_${i}` in spec.anchors) i++;
      const aid = `anchor_${i}`;
      props.onCommitSpec(addAnchor(spec, aid, cell[0], cell[1]));
      props.onSelect({ kind: "anchor", id: aid });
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

    if (!cell) return;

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
    if (drag.kind === "station" && drag.moved) {
      props.onCommitSpec(moveStation(spec, drag.id, drag.curCol, drag.curRow));
    } else if (drag.kind === "anchor" && drag.moved) {
      props.onCommitSpec(moveAnchor(spec, drag.id, drag.curCol, drag.curRow));
    } else if (drag.kind === "waypoint" && drag.moved) {
      props.onCommitSpec(moveEdgeWaypoint(spec, drag.edgeIndex, drag.wpIndex, drag.curCol, drag.curRow));
    } else if (drag.kind === "rect_corner" && drag.moved) {
      props.onCommitSpec(updateZone(spec, drag.zoneId, { cells: drag.cells }));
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

  const selectedStationIds = useMemo(() => {
    if (selection?.kind !== "station") return new Set<string>();
    return new Set([selection.id, ...(selection.extraIds ?? [])]);
  }, [selection]);

  const selectedThread = selection?.kind === "edge" ? layout.threads[selection.index] : undefined;

  const toolHint = useMemo(() => {
    if (tool === "add_station") return "Click any hex cell to place a new station (Esc to cancel)";
    if (tool === "add_edge") {
      return edgeDraft
        ? `Source: ${edgeDraft.srcId} — click cells for bends or click target station (Esc to cancel)`
        : "Click source station to start routing a new edge";
    }
    if (tool === "add_anchor") return "Click any hex cell to place a reusable @anchor";
    if (tool === "draw_zone") return `Drag across hex cells to create a ${props.zoneDrawShape} zone`;
    if (tool === "focus") return "Click any station or zone to preview render-time focus dimming";
    return "Drag stations/waypoints/anchors, Shift-click stations to group, drag background to pan";
  }, [tool, edgeDraft, props.zoneDrawShape]);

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

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="canvas-tools-bar">
        <div className="toolbar-group">
          <div className="segmented" role="toolbar" aria-label="Canvas interaction tools">
            <button className={tool === "select" ? "active" : ""} onClick={() => props.onChangeTool("select")} title="Select / Drag (V)">
              Select
            </button>
            <button className={tool === "add_station" ? "active" : ""} onClick={() => props.onChangeTool("add_station")} title="Add Station (N)">
              + Station
            </button>
            <button className={tool === "add_edge" ? "active" : ""} onClick={() => props.onChangeTool("add_edge")} title="Connect Edge (E)">
              + Edge
            </button>
            <button className={tool === "add_anchor" ? "active" : ""} onClick={() => props.onChangeTool("add_anchor")} title="Place Anchor (A)">
              + @Anchor
            </button>
            <button className={tool === "draw_zone" ? "active" : ""} onClick={() => props.onChangeTool("draw_zone")} title="Draw Zone (Z)">
              + Zone
            </button>
            <button className={tool === "focus" ? "active" : ""} onClick={() => props.onChangeTool("focus")} title="Focus Preview (F)">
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
            <button className="btn" onClick={() => props.onChangeFocus(undefined)}>
              Clear Focus
            </button>
          )}
        </div>

        <div className="toolbar-group">
          <button className="btn" onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}>
            −
          </button>
          <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.74rem", minWidth: 42, textAlign: "center" }}>
            {Math.round(zoom * 100)}%
          </span>
          <button className="btn" onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}>
            +
          </button>
          <button className="btn" onClick={fitToViewport}>
            Fit
          </button>
        </div>
      </div>

      <div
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
            {/* Zone hit targets & selection outline */}
            {layout.zones.map((zl) => {
              const zid = String(zl.spec.id ?? "");
              const isSel = selection?.kind === "zone" && selection.id === zid;
              const ptsStr = zl.points.map(([x, y]) => `${x},${y}`).join(" ");
              return (
                <polygon
                  key={`z_${zid}`}
                  points={ptsStr}
                  fill="transparent"
                  stroke={isSel ? "#0051d5" : "transparent"}
                  strokeWidth={isSel ? 2.2 : 0}
                  strokeDasharray={isSel ? "6 3" : undefined}
                  style={{ cursor: tool === "focus" || tool === "select" ? "pointer" : "inherit" }}
                  onPointerDown={(e) => {
                    if (tool === "focus") {
                      e.stopPropagation();
                      props.onChangeFocus({ zones: [zid] });
                    } else if (tool === "select") {
                      e.stopPropagation();
                      props.onSelect({ kind: "zone", id: zid });
                    }
                  }}
                />
              );
            })}

            {/* Rect zone corner drag handles */}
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
                        stroke="#0051d5"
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

            {/* Wide transparent edge hit targets */}
            {layout.threads.map((tl) => {
              const isSel = selection?.kind === "edge" && selection.index === tl.thread.index;
              return (
                <g key={`e_${tl.thread.index}`}>
                  {isSel && (
                    <path
                      d={tl.pathD}
                      fill="none"
                      stroke="#0051d5"
                      strokeOpacity={0.32}
                      strokeWidth={9}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      pointerEvents="none"
                    />
                  )}
                  <path
                    d={tl.pathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    style={{ cursor: tool === "select" ? "pointer" : "inherit" }}
                    onPointerDown={(e) => {
                      if (tool === "select") {
                        e.stopPropagation();
                        props.onSelect({ kind: "edge", index: tl.thread.index });
                      }
                    }}
                  />
                </g>
              );
            })}

            {/* Bundle pill hit targets */}
            {layout.bundleLabels.map((bl) => {
              if (!bl.label.pillRect) return null;
              const [rx, ry, rw, rh] = bl.label.pillRect;
              const isSel = selection?.kind === "bundle" && selection.id === bl.id;
              return (
                <rect
                  key={`b_${bl.id}`}
                  x={rx - 2}
                  y={ry - 2}
                  width={rw + 4}
                  height={rh + 4}
                  rx={rh / 2}
                  fill="transparent"
                  stroke={isSel ? "#0051d5" : "transparent"}
                  strokeWidth={2}
                  style={{ cursor: tool === "select" ? "pointer" : "inherit" }}
                  onPointerDown={(e) => {
                    if (tool === "select") {
                      e.stopPropagation();
                      props.onSelect({ kind: "bundle", id: bl.id });
                    }
                  }}
                />
              );
            })}

            {/* Named @anchor diamonds */}
            {Object.values(spec.anchors).map((anc) => {
              const [ax, ay] = cellToCanvas(anc.col, anc.row);
              const isSel = selection?.kind === "anchor" && selection.id === anc.id;
              return (
                <g
                  key={`anc_${anc.id}`}
                  transform={`translate(${ax}, ${ay})`}
                  style={{ cursor: tool === "select" ? "grab" : "inherit" }}
                  onPointerDown={(e) => {
                    if (tool !== "select") return;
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
                    fill={isSel ? "#0051d5" : "#ffffff"}
                    fillOpacity={0.9}
                    stroke="#0051d5"
                    strokeWidth={1.8}
                  />
                  <title>@{anc.id} [{anc.col}, {anc.row}]</title>
                </g>
              );
            })}

            {/* Selected edge: draggable waypoints + midpoint '+' bend inserters */}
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
                        <circle r={7} fill="#ffffff" stroke="#0051d5" strokeWidth={1.5} />
                        <path d="M -3.5 0 H 3.5 M 0 -3.5 V 3.5" stroke="#0051d5" strokeWidth={1.6} />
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
                            fill="#0051d5"
                            stroke="#ffffff"
                            strokeWidth={2}
                          />
                        ) : (
                          <circle r={6.5} fill="#0051d5" stroke="#ffffff" strokeWidth={2} />
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })()}

            {/* Station hit targets & selection rings */}
            {Object.values(layout.stations).map((sl) => {
              const nid = sl.station.id;
              const isSel = selectedStationIds.has(nid);
              const isDraftSrc = edgeDraft?.srcId === nid;
              const verts = pointyHexVertices(sl.cx, sl.cy, sl.outerR + 4);
              const ptsStr = verts.map(([x, y]) => `${x},${y}`).join(" ");
              return (
                <polygon
                  key={`st_${nid}`}
                  points={ptsStr}
                  fill="transparent"
                  stroke={isSel || isDraftSrc ? "#0051d5" : "transparent"}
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
                  onPointerDown={(e) => handleStationPointerDown(e, nid)}
                />
              );
            })}

            {/* Ghost previews for add_station / add_anchor / draw_zone / add_edge */}
            {hoverCell && (tool === "add_station" || tool === "add_anchor") && (() => {
              const [hx, hy] = cellToCanvas(hoverCell[0], hoverCell[1]);
              const verts = pointyHexVertices(hx, hy, 18.5);
              return (
                <g pointerEvents="none" opacity={0.7}>
                  {tool === "add_station" ? (
                    <polygon
                      points={verts.map(([x, y]) => `${x},${y}`).join(" ")}
                      fill="#0051d5"
                      fillOpacity={0.14}
                      stroke="#0051d5"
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
                      fill="#0051d5"
                      fillOpacity={0.25}
                      stroke="#0051d5"
                      strokeWidth={2}
                    />
                  )}
                  <text
                    x={hx}
                    y={hy - 26}
                    textAnchor="middle"
                    fontSize={10}
                    fontFamily="var(--font-mono)"
                    fill="#0051d5"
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
                stroke="#0051d5"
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
                  fill="#0051d5"
                  fillOpacity={0.1}
                  stroke="#0051d5"
                  strokeWidth={2}
                  strokeDasharray="6 3"
                  pointerEvents="none"
                />
              );
            })()}
          </svg>
        </div>

        <div className="canvas-hint">{toolHint}</div>

        {selectedStationIds.size >= 2 && (
          <div className="multi-action-bar">
            <span style={{ fontSize: "0.75rem", fontWeight: 700 }}>
              {selectedStationIds.size} stations selected
            </span>
            <button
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
