import type {
  ConstructionLink,
  DiagramDocument,
  DiagramElement,
} from "./types";

/**
 * References that make an element meaningless when their target disappears.
 * Future construction dependencies should be registered here rather than
 * teaching delete/import code about them in several components.
 */
export function hardDependencyIds(element: DiagramElement): string[] {
  return [element.fromId, element.toId].filter(
    (id): id is string => typeof id === "string" && id.length > 0,
  );
}

export function linkIds(link: ConstructionLink): string[] {
  if (link.kind === "angle-bisector") return [link.targetId, link.secondId];
  const source = link.origin?.id;
  return source && source !== link.targetId
    ? [link.targetId, source]
    : [link.targetId];
}

export function remapLink(
  link: ConstructionLink | undefined,
  ids: ReadonlyMap<string, string>,
): ConstructionLink | undefined {
  if (!link || linkIds(link).some((id) => !ids.has(id))) return undefined;
  const targetId = ids.get(link.targetId)!;
  if (link.kind === "angle-bisector")
    return { ...link, targetId, secondId: ids.get(link.secondId)! };
  const origin = link.origin.id
    ? { ...link.origin, id: ids.get(link.origin.id)! }
    : link.origin;
  return { ...link, targetId, origin };
}

/** Order the dynamic subgraph only. Kahn's algorithm detects cyclic files
 * without recursive calls and handles dependencies in any layer order. */
export function constructionOrder(elements: DiagramElement[]) {
  const linked = elements.filter((e) => e.link);
  const ids = new Set(linked.map((e) => e.id));
  const next = new Map<string, DiagramElement[]>();
  const degree = new Map<string, number>();
  const ordered: DiagramElement[] = [];
  for (const element of linked) {
    const parents = linkIds(element.link!).filter((id) => ids.has(id));
    degree.set(element.id, parents.length);
    if (!parents.length) ordered.push(element);
    for (const id of parents) {
      const children = next.get(id);
      if (children) children.push(element);
      else next.set(id, [element]);
    }
  }
  for (const current of ordered) {
    for (const child of next.get(current.id) ?? []) {
      const remaining = degree.get(child.id)! - 1;
      degree.set(child.id, remaining);
      if (!remaining) ordered.push(child);
    }
  }
  return ordered.length === linked.length ? ordered : null;
}

function normalizeElementReferences(
  element: DiagramElement,
  ids: ReadonlySet<string>,
): DiagramElement {
  let next = element;
  const validTarget = (id: string | undefined) =>
    id !== undefined && id !== element.id && ids.has(id);

  // Constructions are soft links. Deleting an input freezes the last
  // valid geometry and keeps subsequent edits possible.
  if (element.link && !linkIds(element.link).every(validTarget))
    next = { ...next, link: undefined, unresolved: undefined };
  if (element.fromId !== undefined && !validTarget(element.fromId))
    next = { ...next, fromId: undefined };
  if (element.toId !== undefined && !validTarget(element.toId))
    next = { ...next, toId: undefined };

  if (element.intersectionWith !== undefined) {
    const links = [
      ...new Set(element.intersectionWith.filter((id) => validTarget(id))),
    ];
    if (
      links.length !== element.intersectionWith.length ||
      links.some((id, index) => id !== element.intersectionWith![index])
    )
      next = { ...next, intersectionWith: links };
  }
  return next;
}

/** Repair references in legacy/untrusted documents before strict validation. */
export function normalizeDocumentReferences(
  document: DiagramDocument,
): DiagramDocument {
  const ids = new Set(document.elements.map((element) => element.id));
  let changed = false;
  const elements = document.elements.map((element) => {
    const next = normalizeElementReferences(element, ids);
    changed ||= next !== element;
    return next;
  });
  return changed ? { ...document, elements } : document;
}

/** Strict invariant used after import normalization and before persistence. */
export function hasValidDocumentReferences(document: DiagramDocument) {
  const ids = new Set(document.elements.map((element) => element.id));
  return (
    document.elements.every((element) => {
      const validTarget = (id: string) => id !== element.id && ids.has(id);
      return (
        (!element.link || linkIds(element.link).every(validTarget)) &&
        hardDependencyIds(element).every(validTarget) &&
        (element.intersectionWith === undefined ||
          (new Set(element.intersectionWith).size ===
            element.intersectionWith.length &&
            element.intersectionWith.every(validTarget)))
      );
    }) && constructionOrder(document.elements) !== null
  );
}

/**
 * Remove requested elements, recursively remove hard dependants, and prune
 * soft links. This keeps the document graph valid after every delete.
 */
export function removeElementsFromDocument(
  document: DiagramDocument,
  requestedIds: Iterable<string>,
): DiagramDocument {
  const removed = new Set(requestedIds);
  if (!removed.size) return document;
  // Walk the reverse adjacency list once, even when a chain is stored in
  // reverse order. Set iteration also visits newly appended dependants.
  const dependants = new Map<string, string[]>();
  for (const element of document.elements) {
    for (const id of hardDependencyIds(element)) {
      const children = dependants.get(id) ?? [];
      children.push(element.id);
      dependants.set(id, children);
    }
  }
  for (const id of removed) {
    for (const child of dependants.get(id) ?? []) removed.add(child);
  }
  const kept = document.elements.filter((element) => !removed.has(element.id));
  if (kept.length === document.elements.length) return document;
  return normalizeDocumentReferences({ ...document, elements: kept });
}

// A document revision never changes in place. Share one index between
// connector resolution, layer operations and export for this revision.
const indexes = new WeakMap<
  DiagramElement[],
  ReadonlyMap<string, DiagramElement>
>();
export function elementIndex(elements: DiagramElement[]) {
  let index = indexes.get(elements);
  if (!index) {
    index = new Map(elements.map((element) => [element.id, element]));
    indexes.set(elements, index);
  }
  return index;
}

/** Hidden objects remain in the document so references, history and JSON
 * stay intact. Only visible objects participate in gestures and rendering. */
export function visibleElements(document: DiagramDocument) {
  return document.elements.filter(
    (element) => !element.hidden && !element.unresolved,
  );
}
