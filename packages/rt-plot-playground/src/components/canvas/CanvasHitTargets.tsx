import {
  obbCorners,
  pointyHexVertices,
  type ComputedLayout,
  type FocusFilter,
  type MapSpec,
  type Point,
  type ThreadLayout,
  type ZoneLayout,
} from "@radical-transparency/rt-plot";
import type React from "react";
import { pxToNearestHex } from "../../core/hexMath.js";
import {
  collectZoneContents,
  insertEdgeWaypoint,
  moveAnchor,
  moveStation,
  moveZoneWithContents,
} from "../../core/mutations.js";
import type { Selection, ToolMode } from "../../types/selection.js";
import type { CommitOptions, DragState, InlineEditState } from "./types.js";

interface CanvasHitTargetsProps {
  spec: MapSpec;
  layout: ComputedLayout;
  selection: Selection;
  tool: ToolMode;
  drag: DragState;
  setDrag: React.Dispatch<React.SetStateAction<DragState>>;
  inlineEdit: InlineEditState;
  commitInlineEdit: (state: InlineEditState) => void;
  openInlineForSelection: (sel: Selection, clickSvgPt?: Point) => void;
  selectedStationIds: Set<string>;
  selectedThread: ThreadLayout | undefined;
  selectedZone: ZoneLayout | undefined;
  edgeDraftSrcId: string | undefined;
  accentStroke: string;
  cellToCanvas: (col: number, row: number) => [number, number];
  clientToSvgPt: (clientX: number, clientY: number) => Point | null;
  clientToGridHex: (clientX: number, clientY: number) => [number, number] | null;
  handleStationPointerDown: (e: React.PointerEvent, nid: string) => void;
  nudgeZoneLabelByKey: (e: React.KeyboardEvent, zid: string) => void;
  nudgeStationLabelByKey: (e: React.KeyboardEvent, nid: string) => void;
  nudgeEdgeLabelByKey: (e: React.KeyboardEvent, edgeIndex: number) => void;
  onSelect: (sel: Selection) => void;
  onChangeFocus: (f: FocusFilter | undefined) => void;
  onCommitSpec: (spec: MapSpec, opts?: CommitOptions) => void;
  onAnnounce?: (msg: string) => void;
}

export function CanvasHitTargets(props: CanvasHitTargetsProps) {
  const {
    spec,
    layout,
    selection,
    tool,
    drag,
    setDrag,
    inlineEdit,
    commitInlineEdit,
    openInlineForSelection,
    selectedStationIds,
    selectedThread,
    selectedZone,
    edgeDraftSrcId,
    accentStroke,
    cellToCanvas,
    clientToSvgPt,
    clientToGridHex,
  } = props;

  return (
    <>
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
        const ang = bl.label.angleDeg;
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
            transform={ang ? `rotate(${ang} ${bl.label.obb.cx} ${bl.label.obb.cy})` : undefined}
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
        const nonMarkerSteps = (th.rawRoute.length > 0 ? th.rawRoute : []).filter(
          (s) => s !== "$" && s !== "..",
        );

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
              const rawStep = nonMarkerSteps[wpIdx];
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
        const isDraftSrc = edgeDraftSrcId === nid;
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
            onPointerDown={(e) => props.handleStationPointerDown(e, nid)}
          />
        );
      })}

      {/* 8a. Station label hit targets */}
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
            onKeyDown={(e) => props.nudgeStationLabelByKey(e, nid)}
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
            onKeyDown={(e) => props.nudgeStationLabelByKey(e, nid)}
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
            transform={lbl.angleDeg ? `rotate(${lbl.angleDeg} ${lbl.obb.cx} ${lbl.obb.cy})` : undefined}
            fill="transparent"
            stroke={isLabelActive ? accentStroke : "transparent"}
            strokeWidth={isLabelActive ? 1.8 : 0}
            strokeDasharray={isLabelActive ? "4 2" : undefined}
            style={{ cursor: tool === "select" ? "grab" : "inherit" }}
            onKeyDown={(e) => props.nudgeEdgeLabelByKey(e, idx)}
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
            onKeyDown={(e) => props.nudgeEdgeLabelByKey(e, idx)}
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
                transform={lbl.angleDeg ? `rotate(${lbl.angleDeg} ${lbl.obb.cx} ${lbl.obb.cy})` : undefined}
                fill="transparent"
                stroke={isLabelActive ? accentStroke : "transparent"}
                strokeWidth={isLabelActive ? 2 : 0}
                strokeDasharray={isLabelActive ? "4 2" : undefined}
                style={{ cursor: tool === "select" ? (drag?.kind === "zone_label" ? "grabbing" : "grab") : "inherit" }}
                onKeyDown={(e) => props.nudgeZoneLabelByKey(e, zid)}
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
                onKeyDown={(e) => props.nudgeZoneLabelByKey(e, zid)}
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
    </>
  );
}
