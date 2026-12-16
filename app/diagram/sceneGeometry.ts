import { elementIndex } from "./documentGraph";
import {
  projectPointToLine,
  segmentIntersection,
  segmentDistance,
} from "./geometryKernel";
import {
  IDENTITY,
  svgPathSegments,
  type Bounds,
  type Segment,
} from "./pathBounds";
import {
  center,
  absolutePoints,
  elementMatrix,
  elementShapeId,
  worldPoint,
  localPoint,
  isCurve,
  isPointElement,
  curveControls,
  moveLineVertex,
  lineVertices,
  LINE_TYPES,
  TEXT_TYPES,
  sceneBounds,
  worldBounds,
  polycurvePath,
} from "./sceneGeometryBase";
import {
  angleIsOnEllipseArc,
  ellipseAngleForPoint,
  ellipseArcGeometry,
  isEllipseArc,
  FIXED_ASPECT_SHAPES,
  shapePath,
  SHAPE_MAP,
} from "./shapes";
import type { DiagramDocument, DiagramElement, Point } from "./types";

export * from "./sceneGeometryBase";

const ROUND_ATTACHMENT_SHAPES = new Set(["circle", "ellipse"]);

/** Fit the painted geometry to a drag rectangle. The initial visible corner
 * remains fixed even when the canonical palette path contains whitespace. */
export function drawElement(
  e: DiagramElement,
  start: Point,
  end: Point,
  square = false,
): DiagramElement {
  if (isPointElement(e))
    return { ...e, x: start.x, y: start.y, width: 0, height: 0 };
  let dx = end.x - start.x,
    dy = end.y - start.y;
  if (LINE_TYPES.has(e.type)) {
    if (square) {
      const r = Math.hypot(dx, dy),
        a = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4;
      dx = Math.cos(a) * r;
      dy = Math.sin(a) * r;
    }
    return { ...e, ...start, width: dx, height: dy };
  }
  const base = {
    ...e,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    skewX: 0,
  };
  const b = sceneBounds(base);
  let sx = Math.max(0.01, Math.abs(dx)) / Math.max(b.width, 0.01);
  let sy = Math.max(0.01, Math.abs(dy)) / Math.max(b.height, 0.01);
  if (square || FIXED_ASPECT_SHAPES.has(elementShapeId(e)))
    sx = sy = Math.max(sx, sy);
  return {
    ...base,
    x: start.x - (dx < 0 ? b.x + b.width : b.x) * sx,
    y: start.y - (dy < 0 ? b.y + b.height : b.y) * sy,
    width: 100 * sx,
    height: 100 * sy,
  };
}
/** Move an endpoint with its tangent handle; the opposite tangent stays put.
 * Controls are stored relative to the start, so moving the start also rebases
 * the far handle. Compensate the pivot to preserve rotated/skewed geometry. */
export function moveLineEndpoint(
  e: DiagramElement,
  index: number,
  position: Point,
  modifiers: { altKey?: boolean } = {},
): DiagramElement {
  let target = position;
  if (modifiers.altKey && (e.type === "line" || e.type === "arrow")) {
    const vertices = lineVertices(e);
    const moving = index ? vertices.length - 1 : 0;
    const anchor = index ? moving - 1 : 1;
    if (vertices.length >= 2)
      target =
        projectPointToLine(
          position,
          worldPoint(vertices[anchor], e),
          worldPoint(vertices[moving], e),
        ) ?? position;
  }
  if (e.points && e.points.length >= 2)
    return moveLineVertex(e, index ? e.points.length - 1 : 0, target);
  const point = localPoint(target, e);
  const dx = point.x - e.x - (index ? e.width : 0);
  const dy = point.y - e.y - (index ? e.height : 0);
  const [a, b] = curveControls(e);
  const next =
    index === 0
      ? {
          ...e,
          x: e.x + dx,
          y: e.y + dy,
          width: e.width - dx,
          height: e.height - dy,
          fromId: undefined,
        }
      : { ...e, width: e.width + dx, height: e.height + dy, toId: undefined };
  if (isCurve(e)) {
    next.control1 = { ...a };
    next.control2 = {
      x: b.x + (index ? dx : -dx),
      y: b.y + (index ? dy : -dy),
    };
  }
  const pivot = center(next),
    placed = worldPoint(pivot, e);
  next.x += placed.x - pivot.x;
  next.y += placed.y - pivot.y;
  return next;
}

export function acceptsLabel(e: DiagramElement) {
  return (
    e.type === "shape" &&
    !!e.shape &&
    e.shape !== "point" &&
    !SHAPE_MAP[e.shape]?.open
  );
}
export function canConnect(e: DiagramElement) {
  return (
    TEXT_TYPES.has(e.type) ||
    acceptsLabel(e) ||
    ["image", "plot", "polyline", "polycurve"].includes(e.type)
  );
}

// A connector can attach only inside the contour or a small distance from
// its edge. The exact same segments determine the arrow's final endpoint.
const nodeContours = new WeakMap<DiagramElement, Segment[]>();
function nodeContour(node: DiagramElement) {
  const cached = nodeContours.get(node);
  if (cached) return cached;
  const shape = elementShapeId(node);
  const polygon = shape === "polyline" || shape === "polycurve";
  const points = polygon ? absolutePoints(node) : [];
  const contour = polygon
    ? svgPathSegments(
        shape === "polycurve"
          ? polycurvePath(points)
          : points.map(({ x, y }, i) => `${i ? "L" : "M"}${x} ${y}`).join(" ") +
              "Z",
        IDENTITY,
      )
    : svgPathSegments(shapePath(shape, node.parameters), [
        node.width / 100,
        0,
        0,
        node.height / 100,
        node.x,
        node.y,
      ]);
  nodeContours.set(node, contour);
  return contour;
}

/** Shoot a ray in the node's own coordinate system. Rotation, skew and
 * whitespace in a palette tile must not displace a connector from its edge.
 * Plain text keeps a small gap so the tip doesn't cover a glyph. */
export function connectorAnchor(node: DiagramElement, towards: Point): Point {
  const shape = elementShapeId(node);
  if (shape === "point") return worldPoint({ x: node.x, y: node.y }, node);
  const bounds = sceneBounds(node);
  const c = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const local = localPoint(towards, node);
  const dx = local.x - c.x,
    dy = local.y - c.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-8) return worldPoint(c, node);
  const plain =
    TEXT_TYPES.has(node.type) &&
    (!node.textBorder || node.textBorder === "none");
  const rx = Math.max(1e-8, bounds.width / 2 + (plain ? 4 : 0));
  const ry = Math.max(1e-8, bounds.height / 2 + (plain ? 4 : 0));
  const round =
    (!isEllipseArc(shape, node.parameters) &&
      ["ellipse", "circle"].includes(shape)) ||
    ["circle", "ellipse"].includes(node.textBorder ?? "");
  const scale = round
    ? Math.hypot(dx / rx, dy / ry)
    : Math.max(Math.abs(dx) / rx, Math.abs(dy) / ry);
  const ray = (t: number) => ({ x: c.x + dx * t, y: c.y + dy * t });
  if (
    !round &&
    !TEXT_TYPES.has(node.type) &&
    !["rectangle", "square", "plot", "image", "freehand"].includes(shape) &&
    !LINE_TYPES.has(node.type)
  ) {
    const to = ray((2 * Math.hypot(rx, ry) + 1) / length);
    const contour = nodeContour(node);
    let hit: Point | undefined,
      distance = 0;
    for (const edge of contour) {
      const crossing = segmentIntersection([c, to], edge);
      if (!crossing) continue;
      const d = Math.hypot(crossing.x - c.x, crossing.y - c.y);
      if (d > distance) {
        hit = crossing;
        distance = d;
      }
    }
    if (hit) return worldPoint(hit, node);
  }
  return worldPoint(ray(1 / scale), node);
}

// A connector depends only on its own immutable record and two nodes.
// Moving an unrelated object should not rebuild its path on every frame.
const resolvedConnectors = new WeakMap<
  DiagramElement,
  {
    from: DiagramElement | undefined;
    to: DiagramElement | undefined;
    result: DiagramElement;
  }
>();
export function resolveElement(
  e: DiagramElement,
  doc: DiagramDocument,
): DiagramElement {
  if (!e.fromId && !e.toId) return e;
  // Legacy line/curve attachments were snapshots. Only arrows stay attached.
  if (e.type === "line" || e.type === "curve")
    return { ...e, fromId: undefined, toId: undefined };
  const index = elementIndex(doc.elements);
  const from = e.fromId ? index.get(e.fromId) : undefined,
    to = e.toId ? index.get(e.toId) : undefined;
  const previous = resolvedConnectors.get(e);
  if (previous && previous.from === from && previous.to === to)
    return previous.result;
  const vertices = lineVertices(e);
  let start = from ? center(from) : worldPoint(vertices[0], e);
  let end = to ? center(to) : worldPoint(vertices[vertices.length - 1], e);
  const originalStart = start;
  if (from)
    start = connectorAnchor(
      from,
      vertices.length > 2 ? worldPoint(vertices[1], e) : end,
    );
  if (to)
    end = connectorAnchor(
      to,
      vertices.length > 2
        ? worldPoint(vertices[vertices.length - 2], e)
        : originalStart,
    );
  let next = e;
  if (from) next = moveLineEndpoint(next, 0, start);
  if (to) next = moveLineEndpoint(next, 1, end);
  const result = { ...next, fromId: e.fromId, toId: e.toId };
  resolvedConnectors.set(e, { from, to, result });
  return result;
}
/**
 * Round objects must use their actual ellipse footprint for endpoint attachment.
 * Using the rectangular scene bounds makes empty bounding-box corners count as
 * part of a circle, so a line dropped on a guide corner becomes attached to the
 * circle and its endpoint moves again when the opposite endpoint is dragged.
 */
export function within(p: Point, e: DiagramElement, padding = 0) {
  if (isPointElement(e)) return false;
  const shape = e.shape ?? e.type;
  if (isEllipseArc(shape, e.parameters)) {
    const geometry = ellipseArcGeometry(shape),
      tilePoint = {
        x: ((p.x - e.x) * 100) / (e.width || 1),
        y: ((p.y - e.y) * 100) / (e.height || 1),
      },
      nx = (tilePoint.x - geometry.cx) / geometry.rx,
      ny = (tilePoint.y - geometry.cy) / geometry.ry,
      radialDistance = Math.hypot(nx, ny),
      localRadius = Math.max(
        1e-8,
        Math.min(
          (Math.abs(e.width) * geometry.rx) / 100,
          (Math.abs(e.height) * geometry.ry) / 100,
        ),
      ),
      angularTolerance = ((padding / localRadius) * 180) / Math.PI + 0.25;
    return (
      Math.abs(radialDistance - 1) <= padding / localRadius + 1e-3 &&
      angleIsOnEllipseArc(
        ellipseAngleForPoint(shape, tilePoint),
        e.parameters,
        angularTolerance,
      )
    );
  }
  const round =
    ROUND_ATTACHMENT_SHAPES.has(shape) ||
    ROUND_ATTACHMENT_SHAPES.has(e.textBorder ?? "");
  const b = sceneBounds(e);
  if (!round) {
    if (
      p.x < b.x - padding ||
      p.x > b.x + b.width + padding ||
      p.y < b.y - padding ||
      p.y > b.y + b.height + padding
    )
      return false;
    if (
      TEXT_TYPES.has(e.type) ||
      ["rectangle", "square", "image", "plot"].includes(shape)
    )
      return true;
    let inside = false;
    for (const [a, b] of nodeContour(e)) {
      if (segmentDistance(p, a, b) <= padding + 1e-6) return true;
      if (
        a.y > p.y !== b.y > p.y &&
        p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)
      )
        inside = !inside;
    }
    return inside && !SHAPE_MAP[shape]?.open;
  }
  const rx = b.width / 2,
    ry = b.height / 2;
  if (rx < 1e-8 || ry < 1e-8) return false;
  const cx = b.x + rx,
    cy = b.y + ry,
    paddedRx = Math.max(1e-8, rx + padding),
    paddedRy = Math.max(1e-8, ry + padding),
    dx = (p.x - cx) / paddedRx,
    dy = (p.y - cy) / paddedRy;
  return dx * dx + dy * dy <= 1;
}

function centerResizeBounds(from: Bounds, to: Bounds): Bounds {
  const epsilon = 1e-8;
  const widthChanged =
    Math.abs(to.width - from.width) > epsilon ||
    Math.abs(to.x - from.x) > epsilon;
  const heightChanged =
    Math.abs(to.height - from.height) > epsilon ||
    Math.abs(to.y - from.y) > epsilon;
  const width = widthChanged
    ? Math.max(4, 2 * to.width - from.width)
    : from.width;
  const height = heightChanged
    ? Math.max(4, 2 * to.height - from.height)
    : from.height;
  return {
    x: widthChanged ? from.x + (from.width - width) / 2 : from.x,
    y: heightChanged ? from.y + (from.height - height) / 2 : from.y,
    width,
    height,
  };
}

/** Resize the visible bounds without changing the existing SVG coordinate model.
 * A single shape keeps the opposite handle fixed in its own coordinate system.
 * A group is scaled in canvas coordinates, including rotated/skewed members. */
export function resizeElements(
  elements: DiagramElement[],
  from: Bounds,
  to: Bounds,
  local = elements.length === 1,
  modifiers: { altKey?: boolean } = {},
): DiagramElement[] {
  if (elements.length === 1 && isPointElement(elements[0])) return elements;
  if (modifiers.altKey) to = centerResizeBounds(from, to);
  const sx = to.width / Math.max(from.width, 1e-8),
    sy = to.height / Math.max(from.height, 1e-8);
  return elements.map((e) => {
    let scaleX = sx,
      scaleY = sy,
      next: DiagramElement;
    if (local) {
      next = {
        ...e,
        x: to.x + (e.x - from.x) * sx,
        y: to.y + (e.y - from.y) * sy,
        width: e.width * sx,
        height: e.height * sy,
      };
      const pivot = center(next),
        placed = worldPoint(pivot, e);
      next.x += placed.x - pivot.x;
      next.y += placed.y - pivot.y;
    } else {
      const [a, b, c, d] = elementMatrix(e),
        angle = Math.atan2(sy * b, sx * a);
      scaleX = Math.hypot(sx * a, sy * b);
      scaleY = (sx * sy) / scaleX;
      const skew =
          (Math.cos(angle) * sx * c + Math.sin(angle) * sy * d) / scaleY,
        pivot = center(e);
      next = {
        ...e,
        width: e.width * scaleX,
        height: e.height * scaleY,
        rotation: (angle * 180) / Math.PI,
        skewX: (Math.atan(skew) * 180) / Math.PI,
        x: to.x + (pivot.x - from.x) * sx - (e.width * scaleX) / 2,
        y: to.y + (pivot.y - from.y) * sy - (e.height * scaleY) / 2,
      };
    }
    const controls = isCurve(e) ? curveControls(e) : [e.control1, e.control2];
    if (controls[0])
      next.control1 = { x: controls[0].x * scaleX, y: controls[0].y * scaleY };
    if (controls[1])
      next.control2 = { x: controls[1].x * scaleX, y: controls[1].y * scaleY };
    return next;
  });
}
/** Inspector dimensions measure the actual contour, excluding the palette
 * tile's whitespace and stroke. Position is the sheet-aligned upper left,
 * while size is measured in the object's own axes. Keep signed line offsets. */
export function geometryFields(e: DiagramElement): Bounds {
  if (LINE_TYPES.has(e.type) || isPointElement(e))
    return { x: e.x, y: e.y, width: e.width, height: e.height };
  const local = sceneBounds(e);
  const sheet = e.rotation || e.skewX ? worldBounds(e) : local;
  return { ...local, x: sheet.x, y: sheet.y };
}

export function changeGeometryField(
  e: DiagramElement,
  field: keyof Bounds,
  value: number,
): Partial<DiagramElement> {
  const at = geometryFields(e);
  if (Math.abs(at[field] - value) < 1e-9) return {};
  if (field === "x" || field === "y")
    return {
      [field]: e[field] + value - at[field],
      ...(e.fromId ? { fromId: undefined } : {}),
    };
  if (LINE_TYPES.has(e.type))
    return { [field]: value, ...(e.toId ? { toId: undefined } : {}) };
  if (isPointElement(e) || at[field] < 1e-8 || value <= 0) return {};
  const ratio = value / at[field];
  const fixed =
    FIXED_ASPECT_SHAPES.has(elementShapeId(e)) || e.textBorder === "circle";
  const width = e.width * (field === "width" || fixed ? ratio : 1);
  const height = e.height * (field === "height" || fixed ? ratio : 1);
  const after = geometryFields({ ...e, width, height });
  return { x: e.x + at.x - after.x, y: e.y + at.y - after.y, width, height };
}
