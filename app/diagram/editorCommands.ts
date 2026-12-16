import { remapLink } from "./documentGraph";
import { createId } from "./defaultDocument";
import { FIXED_ASPECT_SHAPES } from "./shapes";
import { resolveElement, worldBounds, TEXT_TYPES } from "./sceneGeometry";
import type {
  DiagramDocument,
  DiagramElement,
  ElementStyle,
  Point,
} from "./types";

export const ACTIONS = {
  undo: "Hoàn tác",
  redo: "Làm lại",
  copy: "Sao chép",
  paste: "Dán",
  cut: "Cắt",
  duplicate: "Nhân đôi",
  group: "Nhóm",
  ungroup: "Rã nhóm",
  front: "Đưa lên trên cùng",
  back: "Đưa xuống dưới cùng",
  forward: "Đưa lên một lớp",
  backward: "Đưa xuống một lớp",
  lock: "Khóa",
  unlock: "Mở khóa",
  delete: "Xóa",
  "select-all": "Chọn tất cả",
} as const;

export type Arrange = "front" | "back" | "forward" | "backward";
export type Alignment =
  | "left"
  | "center"
  | "right"
  | "top"
  | "middle"
  | "bottom"
  | "horizontal"
  | "vertical";
export type Command =
  | keyof typeof ACTIONS
  | `align-${Alignment}`
  | "new"
  | "templates"
  | "library"
  | "backup"
  | "versions"
  | "save"
  | "import-tikz"
  | "import"
  | "json"
  | "image-export"
  | "print"
  | "tikz"
  | "export-tex"
  | "help"
  | "edit-text"
  | "label-math"
  | "edit-plot"
  | "extended-line-intersection"
  | "fit"
  | "actual"
  | "copy-drawing";

export const keyboardCommands: Partial<Record<string, Command>> = {
  z: "undo",
  "shift-z": "redo",
  y: "redo",
  d: "duplicate",
  a: "select-all",
  g: "group",
  "shift-g": "ungroup",
  s: "json",
  o: "import",
  p: "print",
  "shift-s": "save",
  "[": "backward",
  "]": "forward",
  "shift-[": "back",
  "shift-]": "front",
  "0": "fit",
  "1": "actual",
};

/** Clipboard, Duplicate and Alt-drag must remap the same links. The input
 * is resolved so a detached connector keeps its visible endpoints. */
export function copyElements(
  source: DiagramElement[],
  offset = 0,
): DiagramElement[] {
  const ids = new Map(source.map((e) => [e.id, createId(e.type)]));
  const groups = new Map<string, string>();
  return source.map((e) => {
    if (e.groupId && !groups.has(e.groupId))
      groups.set(e.groupId, createId("group"));
    let link = remapLink(e.link, ids);
    if (link && link.kind !== "angle-bisector" && !link.origin.id && offset) {
      const point = link.origin.point;
      link = {
        ...link,
        origin: { point: { x: point.x + offset, y: point.y + offset } },
      };
    }
    return {
      ...e,
      link,
      unresolved: link ? e.unresolved : undefined,
      id: ids.get(e.id)!,
      x: e.x + offset,
      y: e.y + offset,
      locked: false,
      groupId: e.groupId ? groups.get(e.groupId) : undefined,
      fromId: e.fromId ? ids.get(e.fromId) : undefined,
      toId: e.toId ? ids.get(e.toId) : undefined,
      intersectionWith: e.intersectionWith?.flatMap((id) =>
        ids.has(id) ? [ids.get(id)!] : [],
      ),
    };
  });
}

/** Apply one immutable patch. Locked elements may only be unlocked. */
export function patchSelection(
  doc: DiagramDocument,
  ids: ReadonlySet<string>,
  update: Partial<DiagramElement>,
  style?: Partial<ElementStyle>,
) {
  const elements = doc.elements.map((e) => {
    if (!ids.has(e.id) || e.hidden || (e.locked && update.locked !== false))
      return e;
    if (style) {
      if (
        Object.entries(style).every(
          ([key, v]) => e.style[key as keyof ElementStyle] === v,
        )
      )
        return e;
      return { ...e, style: { ...e.style, ...style } };
    }
    if (e.locked) return { ...e, locked: false };
    const geometry =
      update.x !== undefined ||
      update.y !== undefined ||
      update.width !== undefined ||
      update.height !== undefined;
    const next = {
      ...(geometry && (e.fromId || e.toId) ? resolveElement(e, doc) : e),
      ...update,
    };
    if (FIXED_ASPECT_SHAPES.has(e.shape ?? e.type)) {
      if (update.width !== undefined && update.height === undefined)
        next.height = (update.width * e.height) / (e.width || 1);
      if (update.height !== undefined && update.width === undefined)
        next.width = (update.height * e.width) / (e.height || 1);
    }
    if (update.fontSize !== undefined && e.fontSize && TEXT_TYPES.has(e.type)) {
      const ratio = update.fontSize / e.fontSize;
      next.width = e.width * ratio;
      next.height = e.height * ratio;
    }
    return next;
  });
  return { ...doc, elements };
}

/** The drawing order is bottom to top. For a single step, visit the leading
 * edge of each selected block first, keeping relative order intact. */
export function reorder(
  doc: DiagramDocument,
  ids: ReadonlySet<string>,
  direction: Arrange,
) {
  const chosen = (e: DiagramElement) => ids.has(e.id) && !e.locked;
  const elements = [...doc.elements];
  if (direction === "front" || direction === "back") {
    const sign = direction === "front" ? 1 : -1;
    elements.sort((a, b) => sign * (Number(chosen(a)) - Number(chosen(b))));
  } else {
    const step = direction === "forward" ? 1 : -1;
    for (
      let i = step === 1 ? elements.length - 2 : 1;
      i >= 0 && i < elements.length && elements[i + step];
      i -= step
    ) {
      if (chosen(elements[i]) && !chosen(elements[i + step]))
        [elements[i], elements[i + step]] = [elements[i + step], elements[i]];
    }
  }
  return { ...doc, elements };
}

export function translate(
  doc: DiagramDocument,
  movement: ReadonlyMap<string, Point>,
) {
  return {
    ...doc,
    elements: doc.elements.map((e) => {
      const delta = movement.get(e.id);
      if (!delta || e.locked || (!delta.x && !delta.y)) return e;
      return { ...e, x: e.x + delta.x, y: e.y + delta.y };
    }),
  };
}

export function alignSelection(
  doc: DiagramDocument,
  ids: ReadonlySet<string>,
  direction: Alignment,
) {
  const groups = new Map<string, DiagramElement[]>();
  for (const e of doc.elements) {
    if (!ids.has(e.id) || e.hidden || e.fromId || e.toId) continue;
    const key = e.groupId ? "group-" + e.groupId : "element-" + e.id;
    const group = groups.get(key) ?? [];
    group.push(e);
    groups.set(key, group);
  }
  const horizontal = ["left", "center", "right", "horizontal"].includes(
    direction,
  );
  const distribute = direction === "horizontal" || direction === "vertical";
  const boxes = Array.from(groups.values(), (members) => {
    const bounds = members.map(worldBounds);
    const lo = Math.min(...bounds.map((b) => (horizontal ? b.x : b.y)));
    const hi = Math.max(
      ...bounds.map((b) => (horizontal ? b.x + b.width : b.y + b.height)),
    );
    return { members, lo, hi, size: hi - lo };
  });
  if (boxes.length < (distribute ? 3 : 2)) return doc;
  const min = Math.min(...boxes.map((b) => b.lo));
  const max = Math.max(...boxes.map((b) => b.hi));
  const gap =
    (max - min - boxes.reduce((v, b) => v + b.size, 0)) / (boxes.length - 1);
  if (distribute) boxes.sort((a, b) => a.lo - b.lo);
  let offset = min;
  const changes = new Map<string, Point>();
  for (const box of boxes) {
    const start = distribute
      ? offset
      : ["left", "top"].includes(direction)
        ? min
        : ["right", "bottom"].includes(direction)
          ? max - box.size
          : (min + max - box.size) / 2;
    offset += box.size + gap;
    if (box.members.some((e) => e.locked)) continue;
    for (const e of box.members)
      changes.set(
        e.id,
        horizontal ? { x: start - box.lo, y: 0 } : { x: 0, y: start - box.lo },
      );
  }
  return translate(doc, changes);
}
