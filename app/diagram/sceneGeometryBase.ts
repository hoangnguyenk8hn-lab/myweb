import type { DiagramElement, Point } from "./types";
import { shapePath } from "./shapes";
import {
  boxCorners,
  IDENTITY,
  multiplyMatrix,
  pointBounds,
  svgPathBounds,
  transformPoint,
  type Bounds,
  type Matrix,
} from "./pathBounds";
export const DEFAULT_POINT_SIZE = 0.4;
export const isPointElement = (e: DiagramElement) =>
  e.type === "point" || e.shape === "point";
export function pointRadius(e: DiagramElement) {
  return Math.max(0.1, Math.min(2, e.pointSize ?? DEFAULT_POINT_SIZE)) * 4;
}

export const LINE_TYPES = new Set(["line", "arrow", "curve", "curved-arrow"]);
export const TEXT_TYPES = new Set(["text", "plain-text", "boxed-text"]);
export const isCurve = (e: DiagramElement) =>
  ["curve", "curved-arrow"].includes(e.type);
/** Symbol geometry uses a 10-unit tile; Size controls its nominal stroke in px. */
export function markerDimension(
  e: DiagramElement,
  position: "start" | "end" | "mid",
) {
  const size =
    e[
      position === "start"
        ? "startMarkerSize"
        : position === "end"
          ? "endMarkerSize"
          : "midMarkerSize"
    ];
  return size === undefined
    ? (e.markerSize ?? 9)
    : Math.max(0.1, Math.min(2, size)) * 10;
}
export const center = (e: DiagramElement) => ({
  x: e.x + e.width / 2,
  y: e.y + e.height / 2,
});
export const absolutePoints = (e: DiagramElement) =>
  (
    e.points ?? [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]
  ).map((p) => ({ x: e.x + p.x * e.width, y: e.y + p.y * e.height }));
export const lineVertices = (e: DiagramElement): Point[] =>
  e.points && e.points.length >= 2
    ? absolutePoints(e)
    : [
        { x: e.x, y: e.y },
        { x: e.x + e.width, y: e.y + e.height },
      ];
export function curveControls(e: DiagramElement): [Point, Point] {
  return [
    e.control1 ?? {
      x: e.width * 0.3,
      y: e.height * 0.3 - Math.max(35, Math.abs(e.width) * 0.3),
    },
    e.control2 ?? {
      x: e.width * 0.7,
      y: e.height * 0.7 - Math.max(35, Math.abs(e.width) * 0.3),
    },
  ];
}
export function curvePoint(e: DiagramElement, t: number): Point {
  const [a, b] = curveControls(e);
  const u = 1 - t;
  return {
    x: e.x + 3 * u * u * t * a.x + 3 * u * t * t * b.x + t * t * t * e.width,
    y: e.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * e.height,
  };
}

export function pointsBox(points: Point[]) {
  const x = Math.min(...points.map((p) => p.x)),
    y = Math.min(...points.map((p) => p.y)),
    width = Math.max(0.01, Math.max(...points.map((p) => p.x)) - x),
    height = Math.max(0.01, Math.max(...points.map((p) => p.y)) - y);
  return {
    x,
    y,
    width,
    height,
    points: points.map((p) => ({
      x: (p.x - x) / width,
      y: (p.y - y) / height,
    })),
  };
}
function fitLineVertices(e: DiagramElement, points: Point[]): DiagramElement {
  const [a, b] = curveControls(e),
    control1 = { x: e.x + a.x, y: e.y + a.y },
    control2 = { x: e.x + b.x, y: e.y + b.y },
    bounds = pointBounds(points),
    width = Math.max(0.01, bounds.width),
    height = Math.max(0.01, bounds.height);
  const next: DiagramElement = {
    ...e,
    ...bounds,
    width,
    height,
    points: points.map((p) => ({
      x: (p.x - bounds.x) / width,
      y: (p.y - bounds.y) / height,
    })),
    ...(isCurve(e)
      ? {
          control1: { x: control1.x - bounds.x, y: control1.y - bounds.y },
          control2: { x: control2.x - bounds.x, y: control2.y - bounds.y },
        }
      : {}),
  };
  const pivot = center(next),
    placed = worldPoint(pivot, e);
  next.x += placed.x - pivot.x;
  next.y += placed.y - pivot.y;
  return next;
}

function curveSegmentControls(points: Point[], index: number): [Point, Point] {
  const p0 = points[Math.max(0, index - 1)],
    p1 = points[index],
    p2 = points[index + 1],
    p3 = points[Math.min(points.length - 1, index + 2)];
  return [
    { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
    { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
  ];
}

export function lineSegmentPoint(
  e: DiagramElement,
  index: number,
  t: number,
): Point {
  const points = lineVertices(e),
    a = points[index],
    d = points[index + 1];
  if (isCurve(e) && !e.points) return curvePoint(e, t);
  if (!isCurve(e))
    return { x: a.x + (d.x - a.x) * t, y: a.y + (d.y - a.y) * t };
  const [b, c] =
      e.points?.length === 2
        ? (curveControls(e).map((p) => ({ x: e.x + p.x, y: e.y + p.y })) as [
            Point,
            Point,
          ])
        : curveSegmentControls(points, index),
    u = 1 - t;
  return {
    x:
      u * u * u * a.x +
      3 * u * u * t * b.x +
      3 * u * t * t * c.x +
      t * t * t * d.x,
    y:
      u * u * u * a.y +
      3 * u * u * t * b.y +
      3 * u * t * t * c.y +
      t * t * t * d.y,
  };
}

export function linePoint(e: DiagramElement, t: number): Point {
  if (isCurve(e) && !e.points) return curvePoint(e, t);
  const count = lineVertices(e).length - 1,
    scaled = Math.max(0, Math.min(1, t)) * count,
    index = Math.min(count - 1, Math.floor(scaled));
  return lineSegmentPoint(e, index, scaled - index);
}

export function moveLineVertex(
  e: DiagramElement,
  index: number,
  target: Point,
): DiagramElement {
  const points = lineVertices(e);
  if (index < 0 || index >= points.length) return e;
  const point = localPoint(target, e),
    dx = point.x - points[index].x,
    dy = point.y - points[index].y;
  points[index] = point;
  let staged = e;
  if (isCurve(e) && (index === 0 || index === points.length - 1)) {
    const [a, b] = curveControls(e);
    staged =
      index === 0
        ? { ...e, control1: { x: a.x + dx, y: a.y + dy }, control2: b }
        : { ...e, control1: a, control2: { x: b.x + dx, y: b.y + dy } };
  }
  const next = fitLineVertices(staged, points);
  if (index === 0) next.fromId = undefined;
  if (index === points.length - 1) next.toId = undefined;
  return next;
}

/** Rebase a polygon after moving a vertex without moving its transformed neighbours. */
export function movePolygonPoint(
  e: DiagramElement,
  index: number,
  target: Point,
): DiagramElement {
  const points = absolutePoints(e);
  if (index < 0 || index >= points.length) return e;
  points[index] = localPoint(target, e);
  const bounds = pointBounds(points),
    width = Math.max(0.01, bounds.width),
    height = Math.max(0.01, bounds.height);
  const next = {
    ...e,
    ...bounds,
    width,
    height,
    points: points.map((p) => ({
      x: (p.x - bounds.x) / width,
      y: (p.y - bounds.y) / height,
    })),
  };
  const pivot = center(next),
    placed = worldPoint(pivot, e);
  next.x += placed.x - pivot.x;
  next.y += placed.y - pivot.y;
  return next;
}

export function linePath(e: DiagramElement) {
  if (e.points && e.points.length >= 2) {
    const points = lineVertices(e);
    if (isCurve(e) && points.length === 2) {
      const [a, b] = curveControls(e);
      return `M${points[0].x} ${points[0].y}C${e.x + a.x} ${e.y + a.y} ${e.x + b.x} ${e.y + b.y} ${points[1].x} ${points[1].y}`;
    }
    return isCurve(e)
      ? polycurvePath(points, false)
      : points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
  }
  if (isCurve(e)) {
    const [a, b] = curveControls(e);
    return `M${e.x} ${e.y}C${e.x + a.x} ${e.y + a.y} ${e.x + b.x} ${e.y + b.y} ${e.x + e.width} ${e.y + e.height}`;
  }
  const p = absolutePoints(e);
  return p.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
}
export function elementShapeId(e: DiagramElement) {
  return (
    e.shape ??
    (e.type === "polygon"
      ? "hexagon"
      : e.type === "arrow-head"
        ? "right-arrow"
        : e.type === "double-arrow-head"
          ? "left-right-arrow"
          : e.type)
  );
}
/** The renderer, hit area and selection share one transform and one pivot. */
export function elementMatrix(e: DiagramElement): Matrix {
  const c = center(e),
    angle = (e.rotation * Math.PI) / 180,
    k = Math.tan(((e.skewX ?? 0) * Math.PI) / 180);
  const a = Math.cos(angle),
    b = Math.sin(angle),
    x = a * k - b,
    y = b * k + a;
  return [a, b, x, y, c.x - a * c.x - x * c.y, c.y - b * c.x - y * c.y];
}
export function elementTransform(e: DiagramElement) {
  return `matrix(${elementMatrix(e).join(" ")})`;
}
export function worldPoint(p: Point, e: DiagramElement) {
  return transformPoint(p, elementMatrix(e));
}

function geometryBounds(e: DiagramElement, transform: Matrix): Bounds {
  if (LINE_TYPES.has(e.type)) return svgPathBounds(linePath(e), transform);
  if (["polyline", "polycurve", "freehand"].includes(e.type)) {
    const points = absolutePoints(e);
    if (e.type === "polycurve")
      return svgPathBounds(polycurvePath(points), transform);
    return pointBounds(points.map((p) => transformPoint(p, transform)));
  }
  if (TEXT_TYPES.has(e.type) || e.type === "image" || e.type === "plot") {
    const c = center(e),
      circle = e.textBorder === "circle",
      width = circle
        ? Math.max(Math.abs(e.width), Math.abs(e.height))
        : Math.abs(e.width),
      height = circle ? width : Math.abs(e.height);
    return pointBounds(
      boxCorners({
        x: c.x - width / 2,
        y: c.y - height / 2,
        width,
        height,
      }).map((p) => transformPoint(p, transform)),
    );
  }
  // Palette paths have intentional whitespace. Measure the path after scaling,
  // rather than treating the whole 100×100 icon tile as the painted shape.
  const placement: Matrix = [e.width / 100, 0, 0, e.height / 100, e.x, e.y];
  return svgPathBounds(
    shapePath(elementShapeId(e), e.parameters),
    multiplyMatrix(transform, placement),
  );
}
/** Bounds in the element's unrotated coordinate system (single selection). */
export function sceneBounds(e: DiagramElement): Bounds {
  if (isPointElement(e)) {
    const r = pointRadius(e);
    return { x: e.x - r, y: e.y - r, width: r * 2, height: r * 2 };
  }
  return geometryBounds(e, IDENTITY);
}
/** Axis-aligned canvas bounds after rotation/skew (groups and marquee). */
export function worldBounds(e: DiagramElement): Bounds {
  // Move snapping anchors a point by its coordinate, independent of the marker.
  if (isPointElement(e)) return { x: e.x, y: e.y, width: 0, height: 0 };
  return geometryBounds(e, elementMatrix(e));
}

export function localPoint(p: Point, e: DiagramElement) {
  const c = center(e),
    a = (-e.rotation * Math.PI) / 180;
  const dx = p.x - c.x,
    dy = p.y - c.y;
  const ry = dx * Math.sin(a) + dy * Math.cos(a);
  return {
    x:
      c.x +
      dx * Math.cos(a) -
      dy * Math.sin(a) -
      Math.tan(((e.skewX ?? 0) * Math.PI) / 180) * ry,
    y: c.y + ry,
  };
}
export function polycurvePath(points: Point[], closed = true) {
  if (points.length < 3)
    return points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
  let d = `M${points[0].x} ${points[0].y}`;
  for (let i = 0; i < (closed ? points.length : points.length - 1); i++) {
    const p0 = closed
        ? points[(i - 1 + points.length) % points.length]
        : points[Math.max(0, i - 1)],
      p1 = points[i],
      p2 = closed ? points[(i + 1) % points.length] : points[i + 1],
      p3 = closed
        ? points[(i + 2) % points.length]
        : points[Math.min(points.length - 1, i + 2)];
    d += `C${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6} ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6} ${p2.x} ${p2.y}`;
  }
  return d + (closed ? "Z" : "");
}
