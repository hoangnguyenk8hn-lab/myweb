"use client";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Point } from "./types";

export const clampZoom = (value: number) => Math.min(4, Math.max(0.02, value));

export function fittedZoom(
  w: number,
  h: number,
  width: number,
  height: number,
) {
  const pad = w < 550 || h < 430 ? 28 : 80;
  return clampZoom(Math.min((w - pad) / width, (h - pad) / height));
}

/** Each side of the sheet has half a viewport of panning space. Anchoring
 * the zoom at a canvas coordinate avoids drift from rounded scroll offsets. */
export function useViewport(
  width: number,
  height: number,
  active: boolean,
  documentId?: string,
) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const [autoFit, setAutoFit] = useState(true);
  const anchor = useRef<{ point: Point; screen: Point } | null>(null);
  const container = useCallback(
    () => svgRef.current?.closest<HTMLElement>(".canvas-viewport"),
    [],
  );

  const center = useCallback(() => {
    const view = container();
    if (!view) return;
    view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2;
    view.scrollTop = (view.scrollHeight - view.clientHeight) / 2;
  }, [container]);
  const fit = useCallback(() => {
    const view = container();
    if (!view) return;
    anchor.current = null;
    setAutoFit(true);
    setZoom(fittedZoom(view.clientWidth, view.clientHeight, width, height));
    center();
  }, [container, center, width, height]);
  const change = useCallback(
    (value: number, client?: Point, origin?: Point) => {
      const view = container();
      const svg = svgRef.current;
      if (!view || !svg) return;
      const r = view.getBoundingClientRect(),
        box = svg.getBoundingClientRect();
      const x = client?.x ?? r.left + r.width / 2,
        y = client?.y ?? r.top + r.height / 2;
      const next = clampZoom(value);
      const point = origin ?? {
        x: (x - box.left) / zoom,
        y: (y - box.top) / zoom,
      };
      if (next === zoom) {
        if (origin) {
          view.scrollLeft += box.left + point.x * zoom - x;
          view.scrollTop += box.top + point.y * zoom - y;
        }
        return;
      }
      anchor.current = { point, screen: { x, y } };
      setAutoFit(false);
      setZoom(next);
    },
    [container, zoom],
  );

  useLayoutEffect(() => {
    if (!active) return;
    const view = container();
    if (!view) return;
    const current = anchor.current;
    const box = svgRef.current?.getBoundingClientRect();
    if (current && box) {
      view.scrollLeft += box.left + current.point.x * zoom - current.screen.x;
      view.scrollTop += box.top + current.point.y * zoom - current.screen.y;
      anchor.current = null;
    } else if (autoFit) center();
  }, [container, center, zoom, active, autoFit]);

  useLayoutEffect(() => {
    if (!active) return;
    const view = container();
    if (!view) return;
    const frame = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(frame);
  }, [active, documentId, container, fit]);

  useLayoutEffect(() => {
    const view = container();
    if (!active || !autoFit || !view) return;
    const observer = new ResizeObserver(fit);
    observer.observe(view);
    return () => observer.disconnect();
  }, [active, documentId, container, fit, autoFit]);

  useLayoutEffect(() => {
    const view = container();
    if (!active || !view) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const amount = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      change(zoom * Math.exp(-Math.max(-180, Math.min(180, amount)) * 0.004), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    view.addEventListener("wheel", wheel, { passive: false });
    return () => view.removeEventListener("wheel", wheel);
  }, [active, documentId, container, zoom, change]);
  return { zoom, autoFit, svgRef, fit, change };
}
