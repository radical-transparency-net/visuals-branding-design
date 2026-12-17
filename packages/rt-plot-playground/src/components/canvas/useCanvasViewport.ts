import { hexToPx, type ComputedLayout, type Point } from "@radical-transparency/rt-plot";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { pxToNearestHex } from "../../core/hexMath.js";

export function useCanvasViewport(layout: ComputedLayout) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 32, y: 24 });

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

  return {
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
  };
}
