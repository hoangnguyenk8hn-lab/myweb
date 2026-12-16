import type { DiagramElement, GridSettings, Point } from "./types";
import {
  absolutePoints,
  center,
  elementShapeId,
  isPointElement,
  LINE_TYPES,
  pointRadius,
  worldBounds,
  worldPoint,
} from "./sceneGeometry";
import { svgPathAnchors } from "./pathBounds";
import {
  elementContour,
  intersectionAppearance,
  type IntersectionMark,
} from "./intersections";
import { isEllipseArc } from "./shapes";

export type SnapTarget = {
  point: Point;
  kind:
    | "point"
    | "endpoint"
    | "midpoint"
    | "vertex"
    | "center"
    | "quadrant"
    | "intersection";
  ids: string[];
  radius?: number;
};
export const SNAP_LABELS: Record<SnapTarget["kind"], string> = {
  point: "Điểm",
  endpoint: "Đầu mút",
  midpoint: "Trung điểm",
  vertex: "Đỉnh",
  center: "Tâm",
  quadrant: "Điểm trên đường tròn",
  intersection: "Giao điểm",
};
const cache = new Map<string, Omit<SnapTarget, "ids">[]>();

export function objectSnapTargets(e: DiagramElement): SnapTarget[] {
  if (isPointElement(e))
    return [
      {
        point: worldPoint({ x: e.x, y: e.y }, e),
        kind: "point",
        ids: [e.id],
        radius: pointRadius(e),
      },
    ];
  if (e.type === "freehand") {
    const points = absolutePoints(e).map((p) => worldPoint(p, e));
    if (!points.length) return [];
    const lengths = points
      .slice(1)
      .map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
    let distance = lengths.reduce((sum, n) => sum + n, 0) / 2;
    let mid = points[0];
    for (let i = 0; i < lengths.length; i++) {
      if (distance <= lengths[i]) {
        const t = distance / (lengths[i] || 1);
        mid = {
          x: points[i].x + (points[i + 1].x - points[i].x) * t,
          y: points[i].y + (points[i + 1].y - points[i].y) * t,
        };
        break;
      }
      distance -= lengths[i];
    }
    return [
      { point: points[0], kind: "endpoint", ids: [e.id] },
      { point: mid, kind: "midpoint", ids: [e.id] },
      { point: points[points.length - 1], kind: "endpoint", ids: [e.id] },
    ];
  }
  const { path, matrix } = elementContour(e);
  const shape = elementShapeId(e);
  const round =
    (!isEllipseArc(shape, e.parameters) &&
      ["circle", "ellipse"].includes(shape)) ||
    ["circle", "ellipse"].includes(e.textBorder ?? "");
  const key = `${matrix.join(",")}:${round}:${path}`;
  let anchors = cache.get(key);
  if (!anchors) {
    anchors = svgPathAnchors(path, matrix).map((anchor) => ({
      ...anchor,
      kind: round ? "quadrant" : anchor.kind,
    }));
    if (path.length < 20000) {
      cache.set(key, anchors);
      if (cache.size > 256) cache.delete(cache.keys().next().value!);
    }
  }
  const targets: SnapTarget[] = anchors.map((anchor) => ({
    ...anchor,
    ids: [e.id],
  }));
  if (!LINE_TYPES.has(e.type) && !["polyline", "polycurve"].includes(e.type))
    targets.push({
      point: worldPoint(center(e), e),
      kind: "center",
      ids: [e.id],
    });
  return targets;
}

export function collectSnapTargets(
  elements: DiagramElement[],
  marks: IntersectionMark[],
): SnapTarget[] {
  return [
    ...elements.flatMap(objectSnapTargets),
    ...marks.map((mark) => ({
      point: mark.point,
      kind: "intersection" as const,
      ids: [...mark.ids],
      radius: intersectionAppearance(mark.owner).radius,
    })),
  ];
}

// A scene is immutable for the lifetime of a gesture. Build the spatial
// index on first use and release it when the corresponding scene is collected.
const CELL = 24;
type TargetIndex = { cells: Map<string, number[]>; radius: number };
const indexes = new WeakMap<SnapTarget[], TargetIndex>();

function nearby(targets: SnapTarget[], point: Point, zoom: number) {
  if (targets.length < 64) return targets;
  let index = indexes.get(targets);
  if (!index) {
    const cells = new Map<string, number[]>();
    let radius = 0;
    targets.forEach(({ point, radius: r }, i) => {
      const key = Math.floor(point.x / CELL) + "," + Math.floor(point.y / CELL);
      const cell = cells.get(key);
      if (cell) cell.push(i);
      else cells.set(key, [i]);
      radius = Math.max(radius, r ?? 0);
    });
    index = { cells, radius };
    indexes.set(targets, index);
  }
  const tolerance = Math.max(7 / zoom, index.radius + 2 / zoom);
  const left = Math.floor((point.x - tolerance) / CELL);
  const top = Math.floor((point.y - tolerance) / CELL);
  const right = Math.floor((point.x + tolerance) / CELL);
  const bottom = Math.floor((point.y + tolerance) / CELL);
  // A scan is cheaper for very small zoom levels and avoids unbounded
  // loops for inputs outside the editor's finite coordinate range.
  if (
    ![left, top, right, bottom].every(Number.isSafeInteger) ||
    (right - left + 1) * (bottom - top + 1) > Math.min(512, targets.length)
  )
    return targets;
  const indices: number[] = [];
  for (let x = left; x <= right; x++)
    for (let y = top; y <= bottom; y++) {
      const bucket = index.cells.get(x + "," + y);
      if (bucket) for (const i of bucket) indices.push(i);
    }
  // Ties keep the same scene-order priority across bucket boundaries.
  return indices.sort((a, b) => a - b).map((i) => targets[i]);
}

/** Hit tolerance is measured in screen pixels; a target always supplies both coordinates. */
export function nearestSnapTarget(
  point: Point,
  targets: SnapTarget[],
  excluded: string[] | ReadonlySet<string> = [],
  zoom = 1,
  ownIntersectionId?: string,
  snapShapes = true,
): SnapTarget | null {
  const skip = Array.isArray(excluded) ? new Set(excluded) : excluded;
  let closest: SnapTarget | null = null,
    best = Infinity;
  for (const target of nearby(targets, point, zoom)) {
    // Explicit construction points and intersection marks stay usable
    // even if automatic shape alignment is disabled.
    if (
      !snapShapes &&
      target.kind !== "point" &&
      target.kind !== "intersection"
    )
      continue;
    if (
      skip.size &&
      target.ids.some(
        (id) =>
          skip.has(id) &&
          !(target.kind === "intersection" && id === ownIntersectionId),
      )
    )
      continue;
    const distance = Math.hypot(
      point.x - target.point.x,
      point.y - target.point.y,
    );
    const radius = Math.max(7 / zoom, (target.radius ?? 0) + 2 / zoom);
    if (
      distance <= radius &&
      (distance < best - 1e-8 ||
        (Math.abs(distance - best) < 1e-8 && target.kind === "intersection"))
    ) {
      closest = target;
      best = distance;
    }
  }
  return closest;
}

type Guide = { value: number; id: string; order: number };
const guideCache = new WeakMap<DiagramElement[], Record<"x" | "y", Guide[]>>();
function guideIndex(elements: DiagramElement[]) {
  let index = guideCache.get(elements);
  if (!index) {
    const x: Guide[] = [],
      y: Guide[] = [];
    for (const e of elements) {
      if (LINE_TYPES.has(e.type)) continue;
      const box = worldBounds(e);
      for (const t of [0, 0.5, 1]) {
        x.push({ id: e.id, value: box.x + box.width * t, order: x.length });
        y.push({ id: e.id, value: box.y + box.height * t, order: y.length });
      }
    }
    const compare = (a: Guide, b: Guide) => a.value - b.value;
    index = { x: x.sort(compare), y: y.sort(compare) };
    guideCache.set(elements, index);
  }
  return index;
}
function nearestGuide(
  guides: Guide[],
  coord: number,
  radius: number,
  skip: ReadonlySet<string>,
) {
  let lo = 0,
    hi = guides.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (guides[m].value < coord - radius) lo = m + 1;
    else hi = m;
  }
  let best: Guide | undefined,
    distance = radius;
  for (
    let i = lo;
    i < guides.length && guides[i].value <= coord + distance;
    i++
  ) {
    const guide = guides[i],
      delta = Math.abs(guide.value - coord);
    if (skip.has(guide.id)) continue;
    if (
      delta < distance ||
      (delta === distance && best && guide.order < best.order)
    ) {
      best = guide;
      distance = delta;
    }
  }
  return best?.value;
}

export type SceneSnapResult = {
  point: Point;
  target: SnapTarget | null;
  guides: { x?: number; y?: number };
};

/**
 * The one source of truth for grid, object-frame and anchor snapping. Canvas
 * gestures may choose a different target list, but they never reimplement the
 * precedence or tolerance rules.
 */
export function snapPointToScene(
  point: Point,
  options: {
    grid: GridSettings;
    gridEnabled?: boolean;
    elements: DiagramElement[];
    targets: SnapTarget[];
    excluded?: string[];
    zoom?: number;
    ownIntersectionId?: string;
  },
): SceneSnapResult {
  const {
    grid,
    elements,
    targets,
    excluded = [],
    zoom = 1,
    ownIntersectionId,
  } = options;
  const gridEnabled = options.gridEnabled ?? grid.snap;
  let x = gridEnabled ? Math.round(point.x / grid.size) * grid.size : point.x;
  let y = gridEnabled ? Math.round(point.y / grid.size) * grid.size : point.y;
  const guides: { x?: number; y?: number } = {};

  const skip = new Set(excluded);
  if (grid.snapShapes !== false) {
    const index = guideIndex(elements);
    const radius = 6 / Math.max(zoom, 1e-6);
    const gx = nearestGuide(index.x, point.x, radius, skip);
    const gy = nearestGuide(index.y, point.y, radius, skip);
    if (gx !== undefined) guides.x = x = gx;
    if (gy !== undefined) guides.y = y = gy;
  }

  const target = nearestSnapTarget(
    point,
    targets,
    skip,
    zoom,
    ownIntersectionId,
    grid.snapShapes,
  );
  if (target) {
    x = target.point.x;
    y = target.point.y;
    guides.x = x;
    guides.y = y;
  }
  return { point: { x, y }, target, guides };
}

/** Align any real anchor in the moving selection, retaining the cursor's grab offset. */
export function translationSnap(
  sources: SnapTarget[],
  delta: Point,
  targets: SnapTarget[],
  excluded: string[],
  zoom = 1,
  snapShapes = true,
) {
  const skip = new Set(excluded);
  let closest: { target: SnapTarget; shift: Point } | null = null,
    best = Infinity;
  for (const source of sources) {
    if (best === 0) break;
    const moved = { x: source.point.x + delta.x, y: source.point.y + delta.y };
    const target = nearestSnapTarget(
      moved,
      targets,
      skip,
      zoom,
      undefined,
      snapShapes,
    );
    if (!target) continue;
    const dx = target.point.x - moved.x,
      dy = target.point.y - moved.y;
    const distance = Math.hypot(dx, dy);
    if (distance < best) {
      best = distance;
      closest = { target, shift: { x: delta.x + dx, y: delta.y + dy } };
    }
  }
  return closest;
}
