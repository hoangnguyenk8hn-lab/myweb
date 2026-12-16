import {
  CURRENT_DOCUMENT_VERSION,
  isElementType,
  type DiagramDocument,
  type DiagramElement,
  type Point,
} from "./types";
import { LINE_TYPES } from "./sceneGeometry";
import { RIGHT_ANGLE_MARKERS } from "./lineMarkers";
import { migrateDocument } from "./documentMigration";
import {
  hasValidDocumentReferences,
  normalizeDocumentReferences,
} from "./documentGraph";
import { SHAPE_MAP } from "./shapes";
import {
  externalizeDocumentImages,
  isEmbeddedImage,
  isImageAssetReference,
} from "./imageAssets";

export const MAX_ELEMENTS = 1500;
export const MAX_POINTS = 100_000;
export const MAX_PATH_POINTS = 5000;
export const MAX_JSON_BYTES = 96 * 1024 * 1024;
const allowedHeads = new Set([
  "none",
  "arrow",
  "open",
  "bar",
  "double-bar",
  "circle",
  "dot",
  "double-open",
  "bar-open",
  "cross",
  "plus",
  "arc",
  ...RIGHT_ANGLE_MARKERS,
]);

const finite = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e7;
const colors = (v: unknown) =>
  typeof v === "string" &&
  /^(#[\da-f]{3,8}|transparent|none|black|white|rgba?\([\d\s.,%]+\))$/i.test(v);
function validLink(e: DiagramElement) {
  if (
    e.unresolved !== undefined &&
    (typeof e.unresolved !== "boolean" || !e.link)
  )
    return false;
  const link = e.link;
  if (link === undefined) return true;
  const id = (s: unknown) =>
    typeof s === "string" && s.length > 0 && s.length <= 256;
  const point = (p: Point | undefined) => !!p && finite(p.x) && finite(p.y);
  const sign = (n: number) => n === 1 || n === -1;
  if (
    !link ||
    typeof link !== "object" ||
    !id(link.targetId) ||
    e.fromId ||
    e.toId ||
    e.type !== (link.kind === "point-reflection" ? "point" : "line")
  )
    return false;
  if (link.kind === "angle-bisector") {
    return (
      id(link.secondId) &&
      link.secondId !== link.targetId &&
      sign(link.signA) &&
      sign(link.signB) &&
      finite(link.length) &&
      link.length > 0
    );
  }
  if (
    !link.origin ||
    !point(link.origin.point) ||
    (link.origin.id !== undefined && !id(link.origin.id))
  )
    return false;
  if (link.kind === "point-reflection")
    return link.center === undefined || point(link.center);
  if (!finite(link.extension) || link.extension < 0) return false;
  return (
    link.kind === "perpendicular" ||
    (link.kind === "tangent" &&
      sign(link.sign) &&
      typeof link.through === "boolean" &&
      Number.isSafeInteger(link.branch) &&
      link.branch >= 0 &&
      link.branch <= 10000)
  );
}

export function validDocument(
  value: unknown,
  allowEmbedded = false,
): value is DiagramDocument {
  if (!value || typeof value !== "object") return false;
  const d = value as DiagramDocument;
  if (
    d.version !== CURRENT_DOCUMENT_VERSION ||
    !finite(d.width) ||
    !finite(d.height) ||
    d.width < 50 ||
    d.height < 50 ||
    d.width > 10000 ||
    d.height > 10000 ||
    !d.grid ||
    (d.grid.pattern !== undefined &&
      !["lines", "dots"].includes(d.grid.pattern)) ||
    !finite(d.grid.size) ||
    d.grid.size < 2 ||
    d.grid.size > 200 ||
    ![d.grid.visible, d.grid.snap, d.grid.editOnly].every(
      (v) => typeof v === "boolean",
    ) ||
    [d.grid.major, d.grid.snapShapes, d.grid.linkedConstructions].some(
      (v) => v !== undefined && typeof v !== "boolean",
    ) ||
    !Array.isArray(d.elements) ||
    d.elements.length > MAX_ELEMENTS
  )
    return false;
  const ids = new Set<string>();
  let pointCount = 0;
  const validElements = d.elements.every((e: DiagramElement) => {
    if (
      !e ||
      !validLink(e) ||
      typeof e.id !== "string" ||
      !e.id ||
      e.id.length > 256 ||
      /[\s"'()<>\\]/.test(e.id) ||
      (e.name !== undefined &&
        (typeof e.name !== "string" || e.name.length > 120)) ||
      [e.startHead, e.midHead, e.endHead].some(
        (head) => head !== undefined && !allowedHeads.has(head),
      ) ||
      ids.has(e.id) ||
      !isElementType(e.type) ||
      ![e.x, e.y, e.width, e.height, e.rotation].every(finite) ||
      !e.style ||
      !colors(e.style.stroke) ||
      !colors(e.style.fill) ||
      !finite(e.style.strokeWidth) ||
      e.style.strokeWidth < 0 ||
      e.style.strokeWidth > 100 ||
      !finite(e.style.opacity) ||
      e.style.opacity < 0 ||
      e.style.opacity > 1 ||
      !["solid", "dashed", "dotted"].includes(e.style.dash)
    )
      return false;
    ids.add(e.id);
    for (const key of [
      "fontSize",
      "skewX",
      "cornerRadius",
      "markerSize",
      "startMarkerSize",
      "endMarkerSize",
      "midMarkerSize",
      "intersectionSize",
      "intersectionMarkerSize",
      "breakSize",
      "breakPosition",
      "pointSize",
    ] as const) {
      if (e[key] !== undefined && !finite(e[key])) return false;
    }
    for (const key of [
      "boxed",
      "intersection",
      "blockIntersection",
      "intersectionHidden",
      "locked",
      "hidden",
      "bold",
      "italic",
    ] as const)
      if (e[key] !== undefined && typeof e[key] !== "boolean") return false;
    if (
      e.rightAngle !== undefined &&
      (!e.rightAngle ||
        !RIGHT_ANGLE_MARKERS.includes(e.rightAngle.marker) ||
        !finite(e.rightAngle.at) ||
        e.rightAngle.at < 0 ||
        e.rightAngle.at > 1)
    )
      return false;
    if (
      e.intersectionWith !== undefined &&
      (!Array.isArray(e.intersectionWith) ||
        e.intersectionWith.length > MAX_ELEMENTS ||
        e.intersectionWith.some((id) => typeof id !== "string" || !id))
    )
      return false;
    for (const key of [
      "startMarkerSize",
      "endMarkerSize",
      "midMarkerSize",
    ] as const)
      if (e[key] !== undefined && (e[key] < 0.1 || e[key] > 2)) return false;
    if (
      e.intersectionMarkerSize !== undefined &&
      (e.intersectionMarkerSize < 0.1 || e.intersectionMarkerSize > 2)
    )
      return false;
    if (e.pointSize !== undefined && (e.pointSize < 0.1 || e.pointSize > 2))
      return false;
    if (
      e.intersectionSize !== undefined &&
      (e.intersectionSize < 1 || e.intersectionSize > 20)
    )
      return false;
    if (
      e.intersectionKind !== undefined &&
      !["circle", "dot", "cross"].includes(e.intersectionKind)
    )
      return false;
    const paint = e.style.fillPaint;
    if (paint !== undefined) {
      if (!paint || typeof paint !== "object") return false;
      if (paint.kind === "gradient") {
        if (
          !["linear", "radial"].includes(paint.type) ||
          !colors(paint.from) ||
          !colors(paint.to) ||
          !finite(paint.angle)
        )
          return false;
      } else if (paint.kind === "pattern") {
        if (
          !["diagonal", "crosshatch", "dots", "grid"].includes(paint.type) ||
          !colors(paint.foreground) ||
          !colors(paint.background) ||
          !finite(paint.size) ||
          paint.size < 2 ||
          paint.size > 40
        )
          return false;
      } else return false;
    }
    if (e.fontSize !== undefined && (e.fontSize <= 0 || e.fontSize > 512))
      return false;
    if (e.textColor !== undefined && !colors(e.textColor)) return false;
    if (e.textMode !== undefined && !["math", "text"].includes(e.textMode))
      return false;
    if (
      e.textBorder !== undefined &&
      !["none", "rectangle", "ellipse", "circle"].includes(e.textBorder)
    )
      return false;
    for (const point of [e.control1, e.control2])
      if (
        point !== undefined &&
        (!point || !finite(point.x) || !finite(point.y))
      )
        return false;
    for (const key of [
      "shape",
      "fromId",
      "toId",
      "groupId",
      "fontFamily",
    ] as const)
      if (e[key] !== undefined && typeof e[key] !== "string") return false;
    if (
      (e.type === "shape" && !e.shape) ||
      (e.shape !== undefined &&
        e.shape !== "point" &&
        !Object.hasOwn(SHAPE_MAP, e.shape))
    )
      return false;
    if (e.parameters !== undefined) {
      if (
        !e.parameters ||
        typeof e.parameters !== "object" ||
        Array.isArray(e.parameters)
      )
        return false;
      const entries = Object.entries(e.parameters);
      if (
        entries.length > 64 ||
        entries.some(
          ([key, value]) =>
            !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key) || !finite(value),
        )
      )
        return false;
    }
    if (
      e.text !== undefined &&
      (typeof e.text !== "string" || e.text.length > 20000)
    )
      return false;
    if (
      e.points !== undefined &&
      (!Array.isArray(e.points) ||
        e.points.length > MAX_PATH_POINTS ||
        e.points.some((p) => !p || !finite(p.x) || !finite(p.y)))
    )
      return false;
    pointCount += e.points?.length ?? 0;
    if (pointCount > MAX_POINTS) return false;
    if (
      (LINE_TYPES.has(e.type) ||
        ["freehand", "polyline", "polycurve"].includes(e.type)) &&
      e.points &&
      e.points.length < 2
    )
      return false;
    if (
      e.type === "image" &&
      (typeof e.imageHref !== "string" ||
        !(
          isImageAssetReference(e.imageHref) ||
          (allowEmbedded && isEmbeddedImage(e.imageHref))
        ))
    )
      return false;
    if (e.plot !== undefined) {
      const s = e.plot;
      if (
        !s ||
        ![s.axes, s.grid, s.numbers].every((v) => typeof v === "boolean") ||
        ![
          "function",
          "scatter",
          "line",
          "area",
          "bar",
          "pie",
          "parametric",
          "surface",
        ].includes(s.kind) ||
        ![s.xMin, s.xMax, s.yMin, s.yMax].every(finite) ||
        [s.tMin, s.tMax, s.azimuth, s.elevation].some(
          (v) => v !== undefined && !finite(v),
        ) ||
        (s.tMin ?? 0) >= (s.tMax ?? 2 * Math.PI) ||
        s.xMin >= s.xMax ||
        s.yMin >= s.yMax ||
        !Array.isArray(s.expressions) ||
        s.expressions.length > 30 ||
        s.expressions.some((v) => typeof v !== "string" || v.length > 2000) ||
        !Array.isArray(s.data) ||
        s.data.length > 10000 ||
        s.data.some((p) => !p || !finite(p.x) || !finite(p.y))
      )
        return false;
      pointCount += s.data.length;
      if (pointCount > MAX_POINTS) return false;
    }
    return true;
  });
  return validElements && hasValidDocumentReferences(d);
}

/** Never write image blobs from an invalid file. Only normalize references
 * after checking that the reference lists themselves are safe to traverse. */
export async function loadDocument(
  value: unknown,
): Promise<DiagramDocument | null> {
  const migrated = migrateDocument(value);
  if (
    !migrated ||
    !Array.isArray(migrated.elements) ||
    migrated.elements.length > MAX_ELEMENTS ||
    migrated.elements.some((element) => {
      if (
        !element ||
        typeof element !== "object" ||
        !validLink(element as DiagramElement)
      )
        return true;
      if (
        typeof element.id !== "string" ||
        [element.fromId, element.toId].some(
          (id) => id !== undefined && typeof id !== "string",
        )
      )
        return true;
      const links = element.intersectionWith;
      return (
        links !== undefined &&
        (!Array.isArray(links) ||
          links.length > MAX_ELEMENTS ||
          links.some((id: unknown) => typeof id !== "string"))
      );
    })
  )
    return null;

  const normalized = normalizeDocumentReferences(
    migrated as unknown as DiagramDocument,
  );
  if (!validDocument(normalized, true)) return null;
  return externalizeDocumentImages(normalized);
}
