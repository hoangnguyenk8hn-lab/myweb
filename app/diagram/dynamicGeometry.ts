import type {
  ConstructionGestureSession,
  ConstructionScene,
} from "./constructionGesture";
import { constructionOrder, elementIndex, linkIds } from "./documentGraph";
import {
  straightLineTargets,
  type StraightLineTarget,
} from "./constructionTargets";
import {
  lineIntersection,
  projectPointToLine,
  subtract,
} from "./geometryKernel";
import {
  reflectPointAcrossPoint,
  reflectPointAcrossLine,
} from "./pointReflection";
import { localPoint, worldPoint } from "./sceneGeometry";
import { tangentCandidates } from "./tangents";
import type {
  ConstructionLink,
  ConstructionOrigin,
  DiagramDocument,
  DiagramElement,
  Point,
} from "./types";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const signed = (v: number) => (v < 0 ? (-1 as const) : (1 as const));
const scale = (p: Point, k: number) => ({ x: p.x * k, y: p.y * k });
const plus = (p: Point, q: Point) => ({ x: p.x + q.x, y: p.y + q.y });

function fractional(point: Point, e: DiagramElement) {
  const local = localPoint(point, e);
  return {
    x: e.width ? (local.x - e.x) / e.width : 0.5,
    y: e.height ? (local.y - e.y) / e.height : 0.5,
  };
}
const position = (p: Point, e: DiagramElement) =>
  worldPoint({ x: e.x + p.x * e.width, y: e.y + p.y * e.height }, e);

function bindingAt(p: Point, scene: ConstructionScene): ConstructionOrigin {
  const match = scene.snapTargets.find(
    (t) => t.ids.length === 1 && distance(t.point, p) < 1e-6,
  );
  const e = match && scene.elements.find((item) => item.id === match.ids[0]);
  if (!e || e.fromId || e.toId) return { point: p };
  return { point: fractional(p, e), id: e.id };
}

/** Persist only references and parameters, never a preview, element object
 * or screen coordinate. Static tools and old documents need no migration. */
export function linkConstruction(
  session: ConstructionGestureSession,
  scene: ConstructionScene,
  items: DiagramElement[],
) {
  if (!scene.linked || !session.preview || !items.length) return items;
  const origin = bindingAt(session.start, scene);
  const get = (id: string) =>
    scene.elements.find((e) => e.id === id && !e.fromId && !e.toId);
  if (session.tool === "tangent") {
    const preview = session.preview;
    const target = get(preview.targetId);
    if (!target) return items;
    return items.map((item, i) => {
      const branch = items.length > 1 ? i : preview.active;
      const candidate = preview.candidates[branch];
      if (!candidate) return item;
      const through = !!candidate.throughSource;
      const length = Math.hypot(item.width, item.height);
      const extension = through
        ? length
        : Math.max(0, length - distance(session.start, candidate.contact));
      const direction = subtract(candidate.end, session.start);
      const link: ConstructionLink = {
        kind: "tangent",
        targetId: target.id,
        branch,
        through,
        extension,
        sign: signed(dot(direction, { x: item.width, y: item.height })),
        origin:
          through && !origin.id
            ? { id: target.id, point: fractional(session.start, target) }
            : origin,
      };
      return { ...item, link };
    });
  }
  const item = items[0];
  let link: ConstructionLink;
  if (session.tool === "point-reflection") {
    const target = session.preview.target;
    if (target.kind === "line") {
      if (!get(target.elementId)) return items;
      link = { kind: "point-reflection", targetId: target.elementId, origin };
    } else {
      const about = bindingAt(target.point, scene);
      if (!about.id) return items;
      link = {
        kind: "point-reflection",
        targetId: about.id,
        center: about.point,
        origin,
      };
    }
  } else {
    const preview = session.preview,
      first = preview.target;
    if (!get(first.id)) return items;
    const length = distance(preview.start, preview.end);
    if (preview.kind === "perpendicular") {
      link = {
        kind: "perpendicular",
        targetId: first.id,
        origin,
        extension: Math.max(0, length - distance(preview.start, preview.foot)),
      };
    } else {
      if (!get(preview.secondTarget.id)) return items;
      const sign = (line: StraightLineTarget) =>
        signed(dot(subtract(line.b, line.a), preview.bisectorDirection));
      link = {
        kind: "angle-bisector",
        targetId: first.id,
        secondId: preview.secondTarget.id,
        signA: sign(first),
        signB: sign(preview.secondTarget),
        length,
      };
    }
  }
  return [{ ...item, link }];
}

type Index = ReadonlyMap<string, DiagramElement>;

function solve(
  e: DiagramElement,
  link: ConstructionLink,
  byId: Index,
): Partial<DiagramElement> | null {
  const target = byId.get(link.targetId);
  if (
    !target ||
    linkIds(link).some((id) => !byId.has(id) || byId.get(id)?.unresolved)
  )
    return null;
  if (link.kind === "angle-bisector") {
    const second = byId.get(link.secondId)!;
    const [a, b] = straightLineTargets([target, second]);
    if (!a || !b) return null;
    const vertex = lineIntersection([a.a, a.b], [b.a, b.b]);
    if (!vertex) return null;
    const ray = (line: StraightLineTarget, sign: number) =>
      scale(subtract(line.b, line.a), sign / distance(line.a, line.b));
    const sum = plus(ray(a, link.signA), ray(b, link.signB));
    const d = Math.hypot(sum.x, sum.y);
    if (d < 1e-8) return null;
    return {
      ...vertex,
      width: (sum.x * link.length) / d,
      height: (sum.y * link.length) / d,
    };
  }
  const { point, id } = link.origin;
  const source = id ? position(point, byId.get(id)!) : point;
  if (link.kind === "tangent") {
    const candidates = tangentCandidates(source, target);
    const candidate = candidates[link.branch];
    if (!candidate || !!candidate.throughSource !== link.through) return null;
    const vector = subtract(
      link.through ? candidate.end : candidate.contact,
      source,
    );
    const d = Math.hypot(vector.x, vector.y);
    if (d < 1e-8) return null;
    const factor = link.through
      ? (link.sign * link.extension) / d
      : 1 + link.extension / d;
    return { ...source, width: vector.x * factor, height: vector.y * factor };
  }
  if (link.kind === "point-reflection" && link.center)
    return reflectPointAcrossPoint(source, position(link.center, target));
  const [line] = straightLineTargets([target]);
  if (!line) return null;
  if (link.kind === "point-reflection")
    return reflectPointAcrossLine(source, line.a, line.b);
  const foot = projectPointToLine(source, line.a, line.b);
  if (!foot) return null;
  const d = distance(source, foot);
  if (d < 1e-8) return null;
  const ratio = d / (d + link.extension);
  const delta = scale(subtract(foot, source), 1 / ratio);
  return {
    ...source,
    width: delta.x,
    height: delta.y,
    ...(e.rightAngle && Math.abs(e.rightAngle.at - ratio) > 1e-9
      ? { rightAngle: { ...e.rightAngle, at: ratio } }
      : {}),
  };
}

function moved(a: DiagramElement, b: DiagramElement | undefined) {
  return (
    !b ||
    a.x !== b.x ||
    a.y !== b.y ||
    a.width !== b.width ||
    a.height !== b.height ||
    a.rotation !== b.rotation ||
    a.skewX !== b.skewX ||
    a.points !== b.points ||
    a.parameters !== b.parameters
  );
}

/** Recompute once per changed revision in dependency order. Keep the last
 * valid placement when a solution temporarily disappears (parallel lines,
 * a point inside a circle). Such objects only appear in the layer inspector
 * until the inputs have a solution again. */
export function updateConstructions(
  doc: DiagramDocument,
  previous?: DiagramDocument,
): DiagramDocument {
  if (doc.elements === previous?.elements || !doc.elements.some((e) => e.link))
    return doc;
  const order = constructionOrder(doc.elements);
  if (!order) return doc; // the import validator rejects cycles
  const byId = new Map(elementIndex(doc.elements));
  const before = previous ? elementIndex(previous.elements) : null;
  let changed = false;
  for (const e of order) {
    const old = before?.get(e.id);
    let link = e.link!;
    const inputsMoved = linkIds(link).some((id) => {
      const current = byId.get(id),
        prior = before?.get(id);
      return (
        !current ||
        moved(current, prior) ||
        current.unresolved !== prior?.unresolved
      );
    });
    const direct = old && moved(e, old);
    let result: DiagramElement;
    if (
      (old && !old.link) ||
      (direct &&
        (!inputsMoved ||
          e.rotation !== old.rotation ||
          e.skewX !== old.skewX ||
          e.points !== old.points))
    ) {
      // A deliberate edit of a result converts it to an ordinary shape.
      result = { ...e, link: undefined, unresolved: undefined };
    } else {
      if (old?.link === link && !inputsMoved && !direct) continue;
      if (direct && link.kind !== "angle-bisector" && !link.origin.id) {
        // Moving an input and its result together also moves a free origin.
        const delta = subtract(e, old);
        if (delta.x || delta.y)
          link = { ...link, origin: { point: plus(link.origin.point, delta) } };
      }
      const geometry = solve(e, link, byId);
      const valid =
        geometry &&
        [
          geometry.x,
          geometry.y,
          geometry.width ?? 0,
          geometry.height ?? 0,
        ].every(
          (v) =>
            typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7,
        );
      if (!valid && e.unresolved) continue;
      if (
        valid &&
        e.link === link &&
        !e.unresolved &&
        Object.entries(geometry).every(
          ([k, v]) => e[k as keyof DiagramElement] === v,
        )
      )
        continue;
      result = valid
        ? { ...e, ...geometry, link, unresolved: undefined }
        : { ...e, link, unresolved: true };
    }
    changed = true;
    byId.set(e.id, result);
  }
  return changed
    ? { ...doc, elements: doc.elements.map((e) => byId.get(e.id)!) }
    : doc;
}
