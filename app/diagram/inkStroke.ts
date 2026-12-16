import type { Point } from "./types";
import { MAX_PATH_POINTS } from "./documentIO";

export type InkOptions = {
  stroke: string;
  strokeWidth: number;
  opacity: number;
  smooth: boolean;
};
export const DEFAULT_INK: InkOptions = {
  stroke: "#232b46",
  strokeWidth: 2.5,
  opacity: 1,
  smooth: true,
};
export const INK_KEY = "diagram-draw-ink-v1";

export function loadInk(): InkOptions {
  try {
    const value = JSON.parse(localStorage.getItem(INK_KEY) ?? "null");
    if (
      value &&
      typeof value.stroke === "string" &&
      /^(#[\da-f]{6,8}|rgba?\([\d\s.,%]+\))$/i.test(value.stroke) &&
      Number.isFinite(value.strokeWidth) &&
      value.strokeWidth >= 0.25 &&
      value.strokeWidth <= 48 &&
      Number.isFinite(value.opacity) &&
      value.opacity >= 0.05 &&
      value.opacity <= 1 &&
      typeof value.smooth === "boolean"
    ) {
      return {
        stroke: value.stroke,
        strokeWidth: value.strokeWidth,
        opacity: value.opacity,
        smooth: value.smooth,
      };
    }
  } catch {
    /* Storage may be disabled. */
  }
  return DEFAULT_INK;
}

/** Reject sub-pixel jitter while keeping short hooks. Very long strokes are
 * progressively downsampled instead of stopping when the point budget fills. */
export function appendInkPoint(
  points: Point[],
  sample: Point,
  zoom: number,
  final = false,
) {
  const last = points[points.length - 1];
  if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y)) return false;
  const distance = last
    ? Math.hypot(sample.x - last.x, sample.y - last.y) * zoom
    : Infinity;
  if (distance < (final ? 1e-6 : 0.65)) return false;
  if (points.length >= MAX_PATH_POINTS) {
    let write = 1;
    for (let i = 2; i < points.length - 1; i += 2) points[write++] = points[i];
    points[write++] = last;
    points.length = write;
  }
  points.push(sample);
  return true;
}

/** Keep the raw ends and corners, and smooth only samples in the same
 * direction. Reduce straight runs at screen-space tolerance. The resulting
 * ordinary points are shared by the canvas, snapping, SVG and TikZ. */
export function finishInk(points: Point[], zoom: number, smooth = true) {
  if (points.length === 1) return [points[0], points[0]];
  if (points.length < 3 || !smooth) return [...points];
  const result = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      p = points[i],
      b = points[i + 1];
    const ux = p.x - a.x,
      uy = p.y - a.y,
      vx = b.x - p.x,
      vy = b.y - p.y;
    const dot = ux * vx + uy * vy;
    const u = Math.hypot(ux, uy),
      v = Math.hypot(vx, vy);
    const bend =
      Math.abs(ux * vy - uy * vx) /
      Math.max(0.00001, Math.hypot(b.x - a.x, b.y - a.y));
    const soften =
      dot > u * v * 0.35 &&
      bend * zoom < 4 &&
      Math.max(u, v) < 4 * Math.min(u, v);
    const next = soften
      ? { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 }
      : p;
    const last = result[result.length - 1];
    const dx = b.x - last.x,
      dy = b.y - last.y,
      len = Math.hypot(dx, dy);
    const error = Math.abs(dx * (next.y - last.y) - dy * (next.x - last.x));
    if (dot > 0 && len > 0 && error * zoom < 0.2 * len && len * zoom < 36)
      continue;
    result.push(next);
  }
  result.push(points[points.length - 1]);
  return result;
}
