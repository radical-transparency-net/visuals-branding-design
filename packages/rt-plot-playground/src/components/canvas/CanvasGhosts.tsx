import {
  pointyHexVertices,
  type BundleLabelLayout,
  type MapSpec,
  type Point,
  type StationLayout,
  type ThemeMode,
  type ThreadLayout,
  type ZoneLayout,
} from "@radical-transparency/rt-plot";
import type { BundleLabelGhost, EdgeLabelGhost, StationLabelGhost } from "../../core/labelDragMath.js";
import { updateStation, updateZone, upsertBundleOverride } from "../../core/mutations.js";
import type { ZoneLabelGhost } from "../../core/zoneLabelMath.js";
import type { Selection, ToolMode } from "../../types/selection.js";
import { applyEdgeLabelPosition, normalizeRectPos, type DragState } from "./types.js";

interface CanvasGhostsProps {
  spec: MapSpec;
  theme: ThemeMode;
  tool: ToolMode;
  drag: DragState;
  hoverCell: [number, number] | null;
  edgeDraftActive: boolean;
  draftPointsStr: string;
  accentStroke: string;
  activeLabelZone: ZoneLayout | undefined;
  zoneLabelGhosts: ZoneLabelGhost[];
  activeLabelStation: StationLayout | undefined;
  stationLabelGhosts: StationLabelGhost[];
  activeLabelEdge: ThreadLayout | undefined;
  edgeLabelGhosts: EdgeLabelGhost[];
  activeLabelBundle: BundleLabelLayout | undefined;
  bundleLabelGhosts: BundleLabelGhost[];
  activeGuide: { from: Point; to: Point; readout?: string } | null;
  cellToCanvas: (col: number, row: number) => [number, number];
  onCommitSpec: (spec: MapSpec) => void;
  onSelect: (sel: Selection) => void;
  onAnnounce?: (msg: string) => void;
}

export function CanvasGhosts(props: CanvasGhostsProps) {
  const {
    spec,
    tool,
    drag,
    hoverCell,
    edgeDraftActive,
    draftPointsStr,
    accentStroke,
    activeLabelZone,
    zoneLabelGhosts,
    activeLabelStation,
    stationLabelGhosts,
    activeLabelEdge,
    edgeLabelGhosts,
    activeLabelBundle,
    bundleLabelGhosts,
    activeGuide,
    cellToCanvas,
  } = props;

  return (
    <>
      {/* 9a. Zone label magnet-snap ghosts */}
      {activeLabelZone && zoneLabelGhosts.length > 0 && (() => {
        const zid = String(activeLabelZone.spec.id ?? "");
        const sideKey = String(activeLabelZone.spec.label_side ?? "inside") === "outside" ? "outside" : "inside";
        const defaultKey =
          activeLabelZone.shape === "rect"
            ? `${normalizeRectPos(activeLabelZone.spec.label_pos)}:${sideKey}`
            : `${String(activeLabelZone.spec.label_edge ?? "NE")}:${sideKey}`;
        const activeKey = drag?.kind === "zone_label" && drag.activeGhostKey ? drag.activeGhostKey : defaultKey;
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

      {edgeDraftActive && draftPointsStr && (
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
    </>
  );
}
