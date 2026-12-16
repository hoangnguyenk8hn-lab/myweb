"use client";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { Check, Undo2, X } from "lucide-react";
import { useTouchNavigation } from "./useTouchNavigation";
import { useStableEvent } from "./useStableEvent";
import { appendInkPoint, finishInk, type InkOptions } from "./inkStroke";
import { InlineTextEditor } from "./InlineTextEditor";
import { SceneElement, measuredTextWidth } from "./SceneElement";
import { IntersectionLayer } from "./IntersectionLayer";
import {
  collectIntersections,
  dropLineEndpoint,
  elementTouchesRect,
} from "./intersections";
import {
  collectSnapTargets,
  objectSnapTargets,
  snapPointToScene,
  translationSnap,
  SNAP_LABELS,
  type SnapTarget,
} from "./snapping";
import { isDrawableTool, makeElement } from "./currentDocument";
import { visibleElements } from "./documentGraph";
import { ACTIONS, copyElements, type Command } from "./editorCommands";
import {
  absolutePoints,
  center,
  curveControls,
  drawElement,
  elementShapeId,
  elementTransform,
  isCurve,
  lineVertices,
  LINE_TYPES,
  localPoint,
  moveLineEndpoint,
  moveLineVertex,
  movePolygonPoint,
  pointsBox,
  resolveElement,
  resizeElements,
  sceneBounds,
  TEXT_TYPES,
  acceptsLabel,
  canConnect,
  within,
  worldBounds,
  worldPoint,
} from "./sceneGeometry";
import { normalizeBox } from "./geometryKernel";
import {
  cancelGestureLifecycle,
  commitGestureLifecycle,
  gestureModifiers,
  gestureNeedsFinalMove,
  IDLE_GESTURE_LIFECYCLE,
  moveGestureLifecycle,
  startGestureLifecycle,
  type Box,
  type Gesture,
  type GestureLifecycleState,
} from "./gestureLifecycle";
import {
  ellipseAngleForPoint,
  ellipseArcPoint,
  FIXED_ASPECT_SHAPES,
  isEllipseArc,
} from "./shapes";
import {
  assistedLineRightAngleGuidePath as rightAngleGuidePath,
  RIGHT_ANGLE_MARKERS,
} from "./assistedLine";
import {
  commitConstructionGesture,
  startConstructionGesture,
  tangentConstructionCandidateLine,
  updateConstructionGesture,
  type ConstructionGestureSession,
} from "./constructionGesture";
import {
  isConstructionTool,
  type DiagramDocument,
  type DiagramElement,
  type DiagramTool,
  type Point,
} from "./types";

type Update = DiagramDocument | ((d: DiagramDocument) => DiagramDocument);
interface Props {
  document: DiagramDocument;
  ink: InkOptions;
  tool: DiagramTool;
  selectedIds: string[];
  angleBisectorTargetIds: string[];
  onSelect: (ids: string[]) => void;
  onTool: (tool: DiagramTool) => void;
  onReplace: (next: Update) => void;
  onBegin: () => void;
  onEnd: () => void;
  onCancel: () => void;
  svgRef: RefObject<SVGSVGElement | null>;
  zoom: number;
  onZoom: (zoom: number, client?: Point, origin?: Point) => void;
  guides: boolean;
  editId: string | null;
  onEdit: (id: string | null) => void;
  onPlot: (id: string) => void;
  onCommand: (name: Command) => void;
}
const CIRCULAR_HANDLE_DIRECTIONS = {
  nw: [-Math.SQRT1_2, -Math.SQRT1_2],
  n: [0, -1],
  ne: [Math.SQRT1_2, -Math.SQRT1_2],
  e: [1, 0],
  se: [Math.SQRT1_2, Math.SQRT1_2],
  s: [0, 1],
  sw: [-Math.SQRT1_2, Math.SQRT1_2],
  w: [-1, 0],
} as const;
function union(elements: DiagramElement[]): Box {
  const boxes = elements.map(elements.length === 1 ? sceneBounds : worldBounds);
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(1, Math.max(...boxes.map((b) => b.x + b.width)) - x),
    height: Math.max(1, Math.max(...boxes.map((b) => b.y + b.height)) - y),
  };
}
const RenderElement = memo(SceneElement);

const centeredShapes = new Set([
  "circle",
  "ellipse",
  "rectangle",
  "square",
  "regular-polygon",
  "quadratic",
]);

export function CurrentCanvas(p: Props) {
  const {
    document: d,
    tool,
    selectedIds,
    zoom,
    svgRef,
    guides,
    editId,
    onBegin,
    onCancel,
    onEnd,
    onEdit,
  } = p;
  const viewport = useRef<HTMLDivElement>(null),
    lifecycle = useRef<GestureLifecycleState>(IDLE_GESTURE_LIFECYCLE),
    space = useRef(false),
    polygon = useRef<{ id: string; points: Point[]; tool: DiagramTool } | null>(
      null,
    ),
    textRevision = useRef(0);
  const snappedTarget = useRef<SnapTarget | null>(null),
    gestureTargets = useRef<SnapTarget[]>([]),
    gestureElements = useRef<DiagramElement[]>([]),
    movingAnchors = useRef<SnapTarget[]>([]);
  const [marquee, setMarquee] = useState<Box | null>(null),
    [snapLines, setSnapLines] = useState<{ x?: number; y?: number }>({}),
    [snapPoint, setSnapPoint] = useState<SnapTarget | null>(null),
    [dragging, setDragging] = useState(false),
    [context, setContext] = useState<Point | null>(null),
    [polyPreview, setPolyPreview] = useState<Point | null>(null),
    [polygonPoints, setPolygonPoints] = useState<Point[]>([]),
    [construction, setConstruction] =
      useState<ConstructionGestureSession | null>(null);
  const elements = useMemo(
    () => visibleElements(d).map((e) => resolveElement(e, d)),
    [d],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selected = useMemo(
    () => elements.filter((e) => selectedSet.has(e.id)),
    [elements, selectedSet],
  );
  const intersections = useMemo(
    () => collectIntersections(elements),
    [elements],
  );
  // Pointer previews rerender every frame. Build targets only for a scene
  // that is actually queried, then freeze them until the drag ends.
  const getTargets = useMemo(() => {
    let targets: SnapTarget[] | undefined;
    return () => (targets ??= collectSnapTargets(elements, intersections));
  }, [elements, intersections]);
  const single = selected.length === 1 ? selected[0] : undefined;
  const box = useMemo(
    () => (selected.length ? union(selected) : null),
    [selected],
  );
  const connectionBox = useMemo(
    () =>
      single && !single.locked && canConnect(single)
        ? worldBounds(single)
        : null,
    [single],
  );
  const singleShape = single ? elementShapeId(single) : "";
  const regularPolygonSelection =
    single && singleShape === "regular-polygon"
      ? {
          cx: center(single).x,
          cy: center(single).y,
          r: Math.max(Math.abs(single.width), Math.abs(single.height)) * 0.43,
        }
      : null;
  const ellipseArcSelection =
    single && isEllipseArc(singleShape, single.parameters)
      ? {
          center: {
            x: single.x + single.width / 2,
            y: single.y + single.height / 2,
          },
          start: (() => {
            const point = ellipseArcPoint(
              singleShape,
              single.parameters?.arcStart ?? 30,
            );
            return {
              x: single.x + (point.x * single.width) / 100,
              y: single.y + (point.y * single.height) / 100,
            };
          })(),
          end: (() => {
            const point = ellipseArcPoint(
              singleShape,
              single.parameters?.arcEnd ?? 330,
            );
            return {
              x: single.x + (point.x * single.width) / 100,
              y: single.y + (point.y * single.height) / 100,
            };
          })(),
        }
      : null;
  const showSelectionCenter =
    !!single &&
    (centeredShapes.has(singleShape) ||
      single.textBorder === "circle" ||
      !!single.boxed ||
      !!ellipseArcSelection);
  const edit = elements.find((e) => e.id === editId);
  const activeConstruction = construction?.tool === tool ? construction : null,
    tangentConstruction =
      activeConstruction?.tool === "tangent" ? activeConstruction : null,
    assistedLineConstruction =
      activeConstruction?.tool === "perpendicular" ||
      activeConstruction?.tool === "angle-bisector"
        ? activeConstruction
        : null,
    reflectionConstruction =
      activeConstruction?.tool === "point-reflection"
        ? activeConstruction
        : null,
    tangentStart = tangentConstruction?.start ?? null,
    tangentPreview = tangentConstruction?.preview ?? null,
    perpendicularStart = assistedLineConstruction?.start ?? null,
    perpendicularPreview = assistedLineConstruction?.preview ?? null,
    reflectionStart = reflectionConstruction?.start ?? null,
    reflectionPreview = reflectionConstruction?.preview ?? null;
  const pos = (event: { clientX: number; clientY: number }): Point => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const matrix = svg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix.inverse(),
    );
    return { x: point.x, y: point.y };
  };
  const constrain = (q: Point) => ({
    x: Math.max(0, Math.min(d.width, q.x)),
    y: Math.max(0, Math.min(d.height, q.y)),
  });
  const snap = (q: Point, excluded: string[] = selectedIds): Point => {
    // An endpoint may snap to its own original crossing without chasing a
    // crossing that changes on each frame of the drag.
    const g = lifecycle.current.gesture,
      endpoint = g?.kind === "endpoint";
    const result = snapPointToScene(q, {
      grid: d.grid,
      gridEnabled: d.grid.snap && !lifecycle.current.disableGridSnap,
      elements: g ? gestureElements.current : elements,
      targets:
        g?.kind === "move" ? [] : g ? gestureTargets.current : getTargets(),
      excluded,
      zoom,
      ownIntersectionId: endpoint ? g.original.id : undefined,
    });
    snappedTarget.current = result.target;
    setSnapPoint(result.target);
    setSnapLines(result.guides);
    return result.point;
  };
  const patch = (id: string, update: Partial<DiagramElement>) =>
    p.onReplace((doc) => ({
      ...doc,
      elements: doc.elements.map((e) =>
        e.id === id ? { ...e, ...update } : e,
      ),
    }));
  const updateText = (e: DiagramElement, text: string) => {
    const revision = ++textRevision.current;
    patch(e.id, { text });
    if (acceptsLabel(e)) return;
    const fontSize = e.fontSize ?? 17;
    if ((e.textMode ?? (e.type === "text" ? "math" : "text")) === "math")
      void import("./mathSvg")
        .then(({ renderMathSvg }) => {
          try {
            const { box } = renderMathSvg(text);
            if (revision === textRevision.current)
              patch(e.id, {
                width: Math.max(20, (box[2] * fontSize) / 1000 + 10),
                height: Math.max(26, (box[3] * fontSize) / 1000 + 8),
              });
          } catch {}
        })
        .catch(() => undefined);
    else {
      const lines = text.split("\n");
      patch(e.id, {
        width: Math.max(30, measuredTextWidth(e, lines) + 14),
        height: Math.max(26, lines.length * fontSize * 1.2 + 8),
      });
    }
  };
  const begin = (event: ReactPointerEvent, g: Gesture) => {
    event.preventDefault();
    event.stopPropagation();
    const started = startGestureLifecycle(g, gestureModifiers(event));
    lifecycle.current = started;
    gestureElements.current = elements;
    gestureTargets.current =
      g.kind === "pan" || g.kind === "marquee" || g.kind === "freehand"
        ? []
        : getTargets();
    movingAnchors.current =
      g.kind === "move" ? g.originals.flatMap(objectSnapTargets) : [];
    snappedTarget.current = null;
    setSnapPoint(null);
    if (started.beginTransaction) onBegin();
    // Keep native click and double-click targeted at the scene object.
    // Capturing all moves on the root SVG would retarget pointerup, so
    // the object's edit handler would never see a double-click. Pointer
    // moves on a stable group still bubble to the canvas when off the page.
    const owner = g.kind === "move" ? event.currentTarget : svgRef.current;
    owner?.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const finishPointerGesture = (
    outcome: "commit" | "cancel",
    cancelWithoutTransaction = false,
  ) => {
    const finished =
      outcome === "commit"
        ? commitGestureLifecycle(lifecycle.current)
        : cancelGestureLifecycle(lifecycle.current);
    lifecycle.current = finished;
    gestureTargets.current = [];
    gestureElements.current = [];
    movingAnchors.current = [];
    if (finished.endTransaction) onEnd();
    if (finished.cancelTransaction || cancelWithoutTransaction) onCancel();
  };
  const cancelPolygon = () => {
    if (!polygon.current) return;
    onCancel();
    polygon.current = null;
    setPolygonPoints([]);
    setPolyPreview(null);
    setSnapPoint(null);
    setSnapLines({});
    p.onSelect([]);
    p.onTool("select");
  };
  const undoVertex = () => {
    const current = polygon.current;
    if (!current) return;
    if (current.points.length < 2) {
      cancelPolygon();
      return;
    }
    current.points.pop();
    patch(current.id, pointsBox(current.points));
    setPolygonPoints([...current.points]);
  };
  const finishPolygon = () => {
    if (!polygon.current) return;
    setSnapPoint(null);
    snappedTarget.current = null;
    setSnapLines({});
    if (polygon.current.points.length < 3) {
      cancelPolygon();
      return;
    } else {
      patch(polygon.current.id, pointsBox(polygon.current.points));
      p.onEnd();
    }
    polygon.current = null;
    setPolygonPoints([]);
    setPolyPreview(null);
    p.onTool("select");
  };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target as HTMLElement;
      if (
        target.closest?.(
          "input,textarea,math-field,select,dialog,[contenteditable=true]",
        )
      )
        return;
      if (event.code === "Space" && !target.closest?.("button")) {
        space.current = true;
        event.preventDefault();
      }
      if (event.key === "Escape") {
        snappedTarget.current = null;
        setSnapPoint(null);
        finishPointerGesture("cancel", !lifecycle.current.transactionOpen);
        polygon.current = null;
        setPolygonPoints([]);
        setDragging(false);
        setMarquee(null);
        setPolyPreview(null);
        setConstruction(null);
        setSnapLines({});
        setContext(null);
      }
      if (
        polygon.current &&
        (event.key === "Backspace" ||
          ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z"))
      ) {
        event.preventDefault();
        undoVertex();
      }
      if (
        event.key === "Enter" &&
        polygon.current &&
        !target.closest?.("button")
      ) {
        event.preventDefault();
        finishPolygon();
      }
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.code === "Space") space.current = false;
    };
    const blur = () => {
      space.current = false;
    };
    window.addEventListener("blur", blur);
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    return () => {
      window.removeEventListener("blur", blur);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
    };
  });
  useEffect(() => {
    if (polygon.current && polygon.current.tool !== tool) {
      onCancel();
      polygon.current = null;
      setPolygonPoints([]);
      setPolyPreview(null);
    }
  }, [tool, onCancel]);
  useEffect(() => {
    if (editId) onBegin();
  }, [editId, onBegin]);
  const closeEdit = (cancel = false) => {
    textRevision.current++;
    if (cancel) onCancel();
    else onEnd();
    onEdit(null);
  };
  const targetNode = (point: Point, excluded: string[]) =>
    [...elements]
      .reverse()
      .find(
        (e) =>
          !excluded.includes(e.id) &&
          !LINE_TYPES.has(e.type) &&
          e.type !== "freehand" &&
          within(localPoint(point, e), e, 8 / zoom),
      );
  const tapTool =
    tool === "polyline" || tool === "polycurve" || TEXT_TYPES.has(tool);
  const place = (q: Point) => {
    if (tool === "polyline" || tool === "polycurve") {
      const point = snap(q, polygon.current ? [polygon.current.id] : []);
      if (polygon.current) {
        const points = polygon.current.points;
        const near = (p: Point) =>
          Math.hypot(point.x - p.x, point.y - p.y) < 5 / zoom;
        if (
          points.length >= 3 &&
          (near(points[0]) || near(points[points.length - 1]))
        ) {
          finishPolygon();
          return;
        }
        if (near(points[points.length - 1])) return;
        polygon.current.points.push(point);
        setPolygonPoints([...polygon.current.points]);
        patch(polygon.current.id, pointsBox(polygon.current.points));
      } else {
        const e = makeElement(tool, point.x, point.y, 1, 1);
        e.points = [{ x: 0, y: 0 }];
        p.onBegin();
        p.onReplace((doc) => ({ ...doc, elements: [...doc.elements, e] }));
        polygon.current = { id: e.id, points: [point], tool };
        setPolygonPoints([point]);
        p.onSelect([e.id]);
      }
      return;
    }
    if (!isDrawableTool(tool)) return;
    const start = snap(q, []);
    const e = makeElement(tool, start.x, start.y, 1, 1);
    if (TEXT_TYPES.has(e.type)) {
      p.onBegin();
      p.onReplace((doc) => ({ ...doc, elements: [...doc.elements, e] }));
      p.onSelect([e.id]);
      p.onTool("select");
      p.onEdit(e.id);
      return;
    }
  };
  const backgroundDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button === 2) return;
    setContext(null);
    if (editId) {
      closeEdit();
      return;
    }
    const q = constrain(pos(event));
    if (space.current || event.button === 1 || tool === "hand") {
      begin(event, {
        kind: "pan",
        start: { x: event.clientX, y: event.clientY },
        scroll: {
          x: viewport.current?.scrollLeft ?? 0,
          y: viewport.current?.scrollTop ?? 0,
        },
      });
      return;
    }
    if (tool === "select") {
      if (!event.shiftKey) p.onSelect([]);
      begin(event, {
        kind: "marquee",
        start: q,
        add: event.shiftKey ? selectedIds : [],
      });
      setMarquee({ ...q, width: 0, height: 0 });
      return;
    }
    if (isConstructionTool(tool)) {
      const snapped = snap(q, []);
      const session = startConstructionGesture(tool, {
        rawPoint: q,
        snappedPoint: snapped,
        snappedToTarget: !!snappedTarget.current,
        elements,
        snapTargets: getTargets(),
        zoom,
        angleBisectorTargetIds:
          tool === "angle-bisector" && p.angleBisectorTargetIds.length === 2
            ? p.angleBisectorTargetIds
            : undefined,
      });
      setConstruction(session);
      p.onSelect([]);
      begin(event, session);
      return;
    }
    // Every non-drawable tool must finish in an explicit branch above. This
    // guard prevents a newly-added construction tool from silently creating a
    // fallback rectangle when its interaction handler has not been wired yet.
    if (!isDrawableTool(tool)) return;
    if (tapTool) {
      place(q);
      return;
    }
    const start = tool === "freehand" ? q : snap(q, []);
    const e = makeElement(tool, start.x, start.y, 1, 1);
    if (tool === "freehand") {
      const { stroke, strokeWidth, opacity } = p.ink;
      e.style = { ...e.style, stroke, strokeWidth, opacity };
      Object.assign(e, pointsBox([start, start]));
    }
    begin(event, {
      kind: tool === "freehand" ? "freehand" : "draw",
      id: e.id,
      start,
      points: [start],
      original: e,
    });
    p.onReplace((doc) => ({ ...doc, elements: [...doc.elements, e] }));
    if (tool !== "freehand") p.onSelect([e.id]);
  };
  const elementDown = (
    event: ReactPointerEvent<SVGGElement>,
    e: DiagramElement,
  ) => {
    if (tool !== "select" || space.current || event.button === 1) return;
    if (event.button === 2) {
      if (!selectedIds.includes(e.id)) p.onSelect([e.id]);
      return;
    }
    if (editId) {
      closeEdit();
      return;
    }
    const group = e.groupId
      ? elements.filter((n) => n.groupId === e.groupId).map((n) => n.id)
      : [e.id];
    let ids = selectedIds;
    if (event.shiftKey) {
      ids = selectedIds.includes(e.id)
        ? selectedIds.filter((id) => !group.includes(id))
        : [...new Set([...selectedIds, ...group])];
      p.onSelect(ids);
    } else if (!ids.includes(e.id)) {
      ids = group;
      p.onSelect(ids);
    }
    if (e.locked) {
      event.stopPropagation();
      return;
    }
    const moving = new Set(ids);
    const originals = elements.filter((n) => moving.has(n.id) && !n.locked);
    setContext(null);
    begin(event, {
      kind: "move",
      start: pos(event),
      originals,
      copySource: event.altKey ? originals : undefined,
      copied: false,
    });
  };
  const onElementDown = useStableEvent(elementDown);
  const editObject = useStableEvent((e: DiagramElement) => {
    if (e.locked || tool !== "select") return;
    if (TEXT_TYPES.has(e.type) || acceptsLabel(e)) p.onEdit(e.id);
    if (e.type === "plot") p.onPlot(e.id);
  });
  const scene = useMemo(
    () =>
      elements.map((element) => (
        <RenderElement
          key={element.id}
          element={element}
          onPointerDown={onElementDown}
          onDoubleClick={editObject}
        />
      )),
    [elements, onElementDown, editObject],
  );
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const raw = pos(event);
    if (polygon.current) {
      setPolyPreview(snap(constrain(raw), [polygon.current.id]));
      return;
    }
    const movedLifecycle = moveGestureLifecycle(
      lifecycle.current,
      gestureModifiers(event),
    );
    lifecycle.current = movedLifecycle;
    const g = movedLifecycle.gesture;
    if (!g) {
      if (
        tool !== "select" &&
        tool !== "hand" &&
        tool !== "freehand" &&
        !editId
      )
        snap(constrain(raw), []);
      return;
    }
    if (g.kind === "pan") {
      if (viewport.current) {
        viewport.current.scrollLeft = g.scroll.x - event.clientX + g.start.x;
        viewport.current.scrollTop = g.scroll.y - event.clientY + g.start.y;
      }
      return;
    }
    const q = constrain(raw);
    if (g.kind === "marquee") {
      setMarquee(normalizeBox(g.start, q));
      return;
    }
    if (g.kind === "canvas-size") {
      p.onReplace((doc) => ({
        ...doc,
        width: Math.min(
          10000,
          Math.max(50, Math.round(g.width + raw.x - g.start.x)),
        ),
        height: Math.min(
          10000,
          Math.max(50, Math.round(g.height + raw.y - g.start.y)),
        ),
      }));
      return;
    }
    if (g.kind === "construction") {
      const next = updateConstructionGesture(g, q, {
        elements,
        snapTargets: gestureTargets.current,
        zoom,
      });
      lifecycle.current = { ...lifecycle.current, gesture: next };
      setConstruction(next);
      return;
    }
    if (g.kind === "draw") {
      patch(
        g.id,
        drawElement(g.original, g.start, snap(q, [g.id]), event.shiftKey),
      );
      return;
    }
    if (g.kind === "freehand") {
      const final = event.type === "pointerup";
      const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
      const matrix = samples.length
        ? svgRef.current?.getScreenCTM()?.inverse()
        : null;
      let added = false;
      if (matrix)
        for (const sample of samples) {
          const point = new DOMPoint(
            sample.clientX,
            sample.clientY,
          ).matrixTransform(matrix);
          if (appendInkPoint(g.points, constrain(point), zoom)) added = true;
        }
      if (appendInkPoint(g.points, q, zoom, final) || added || final)
        patch(
          g.id,
          pointsBox(final ? finishInk(g.points, zoom, p.ink.smooth) : g.points),
        );
      return;
    }
    if (g.kind === "move") {
      let insertCopies = false;
      if (g.copySource && !g.copied) {
        if (Math.hypot(q.x - g.start.x, q.y - g.start.y) <= 1 / zoom) return;
        const copies = copyElements(g.copySource);
        g.originals = copies;
        g.copied = true;
        insertCopies = true;
        p.onSelect(copies.map((e) => e.id));
      }
      if (!g.originals.length) return;
      const base = worldBounds(g.originals[0]),
        dx = q.x - g.start.x,
        dy = q.y - g.start.y,
        excludedIds = [
          ...g.originals.map((e) => e.id),
          ...(g.copied ? (g.copySource ?? []).map((e) => e.id) : []),
        ];
      const next = snap({ x: base.x + dx, y: base.y + dy }, excludedIds);
      let shift = { x: next.x - base.x, y: next.y - base.y };
      const aligned = !event.shiftKey
        ? translationSnap(
            movingAnchors.current,
            { x: dx, y: dy },
            gestureTargets.current,
            excludedIds,
            zoom,
            d.grid.snapShapes,
          )
        : null;
      if (aligned) {
        shift = aligned.shift;
        snappedTarget.current = aligned.target;
        setSnapPoint(aligned.target);
        setSnapLines({ x: aligned.target.point.x, y: aligned.target.point.y });
      } else if (event.shiftKey) {
        snappedTarget.current = null;
        setSnapPoint(null);
      }
      if (event.shiftKey)
        shift =
          Math.abs(dx) > Math.abs(dy)
            ? { x: shift.x, y: 0 }
            : { x: 0, y: shift.y };
      const updates = new Map(
        g.originals.map((e) => [e.id, { x: e.x + shift.x, y: e.y + shift.y }]),
      );
      p.onReplace((doc) => ({
        ...doc,
        elements: insertCopies
          ? [
              ...doc.elements,
              ...g.originals.map((e) => ({ ...e, ...updates.get(e.id) })),
            ]
          : doc.elements.map((e) =>
              updates.has(e.id) ? { ...e, ...updates.get(e.id) } : e,
            ),
      }));
      return;
    }
    if (g.kind === "resize") {
      const snapped = snap(
        q,
        g.originals.map((e) => e.id),
      );
      const current = g.local ? localPoint(snapped, g.originals[0]) : snapped;
      const start = g.local ? localPoint(g.start, g.originals[0]) : g.start;
      const local = {
        x:
          g.box.x +
          (g.handle.includes("w")
            ? 0
            : g.handle.includes("e")
              ? g.box.width
              : g.box.width / 2) +
          current.x -
          start.x,
        y:
          g.box.y +
          (g.handle.includes("n")
            ? 0
            : g.handle.includes("s")
              ? g.box.height
              : g.box.height / 2) +
          current.y -
          start.y,
      };
      const end = g.local
        ? localPoint(snap(worldPoint(local, g.originals[0])), g.originals[0])
        : snap(local);
      let x = g.box.x,
        y = g.box.y,
        w = g.box.width,
        h = g.box.height;
      if (g.handle.includes("w")) {
        x = Math.min(end.x, g.box.x + w - 4);
        w = g.box.x + g.box.width - x;
      }
      if (g.handle.includes("e")) w = Math.max(4, end.x - x);
      if (g.handle.includes("n")) {
        y = Math.min(end.y, g.box.y + h - 4);
        h = g.box.y + g.box.height - y;
      }
      if (g.handle.includes("s")) h = Math.max(4, end.y - y);
      if (
        event.shiftKey ||
        g.originals.some((e) => FIXED_ASPECT_SHAPES.has(e.shape ?? e.type))
      ) {
        const ratio = g.box.width / g.box.height;
        if (g.handle === "e" || g.handle === "w") h = w / ratio;
        else if (g.handle === "n" || g.handle === "s") w = h * ratio;
        else if (
          Math.abs(w / g.box.width - 1) >= Math.abs(h / g.box.height - 1)
        )
          h = w / ratio;
        else w = h * ratio;
        if (g.handle.includes("w")) x = g.box.x + g.box.width - w;
        if (g.handle.includes("n")) y = g.box.y + g.box.height - h;
        if (g.handle === "e" || g.handle === "w")
          y = g.box.y + (g.box.height - h) / 2;
        if (g.handle === "n" || g.handle === "s")
          x = g.box.x + (g.box.width - w) / 2;
      }
      const updates = new Map(
        resizeElements(
          g.originals,
          g.box,
          { x, y, width: w, height: h },
          g.local,
          { altKey: event.altKey },
        ).map((e) => [e.id, e]),
      );
      p.onReplace((doc) => ({
        ...doc,
        elements: doc.elements.map((e) =>
          updates.has(e.id) ? { ...e, ...updates.get(e.id) } : e,
        ),
      }));
      return;
    }
    if (g.kind === "rotate") {
      let rotation =
        g.original.rotation +
        (Math.atan2(q.y - g.center.y, q.x - g.center.x) * 180) / Math.PI -
        g.angle;
      if (event.shiftKey) rotation = Math.round(rotation / 15) * 15;
      patch(g.original.id, { rotation: Math.round(rotation * 10) / 10 });
      return;
    }
    if (g.kind === "control") {
      const point = localPoint(snap(q, [g.original.id]), g.original);
      patch(g.original.id, {
        [g.index === 0 ? "control1" : "control2"]: {
          x: point.x - g.original.x,
          y: point.y - g.original.y,
        },
      });
      return;
    }
    if (g.kind === "endpoint") {
      patch(
        g.original.id,
        moveLineEndpoint(g.original, g.index, snap(q, [g.original.id]), {
          altKey: g.constrainToAxis,
        }),
      );
      return;
    }
    if (g.kind === "arc-angle") {
      const local = localPoint(q, g.original);
      const tilePoint = {
        x: ((local.x - g.original.x) * 100) / (g.original.width || 1),
        y: ((local.y - g.original.y) * 100) / (g.original.height || 1),
      };
      const angle =
        Math.round(
          ellipseAngleForPoint(elementShapeId(g.original), tilePoint) * 10,
        ) / 10;
      patch(g.original.id, {
        parameters: {
          ...g.original.parameters,
          arc: 1,
          [g.endpoint === "start" ? "arcStart" : "arcEnd"]: angle,
        },
      });
      return;
    }
    if (g.kind === "point") {
      patch(
        g.original.id,
        LINE_TYPES.has(g.original.type)
          ? moveLineVertex(g.original, g.index, snap(q, [g.original.id]))
          : movePolygonPoint(g.original, g.index, snap(q, [g.original.id])),
      );
      return;
    }
    if (g.kind === "connect") {
      const end = snap(q, [g.id]);
      patch(g.id, {
        width: end.x - g.start.x,
        height: end.y - g.start.y,
        // A deliberately dragged connector follows a node, including when
        // the pointer snaps precisely to its center.
        toId: targetNode(q, [g.from, g.id])?.id,
      });
    }
  };
  const up = (event: ReactPointerEvent<SVGSVGElement>) => {
    const g = lifecycle.current.gesture;
    if (!g) return;
    let outcome: "commit" | "cancel" = "commit";
    const release = pos(event),
      movement =
        g.kind === "move"
          ? Math.hypot(release.x - g.start.x, release.y - g.start.y)
          : 0;
    if (gestureNeedsFinalMove(g, movement, zoom)) move(event);
    const q = constrain(release);
    if (g.kind === "marquee") {
      const b = normalizeBox(g.start, q);
      const dragged = b.width > 1 / zoom || b.height > 1 / zoom;
      const hits = dragged
        ? elements.filter((e) => elementTouchesRect(e, b))
        : [];
      const groups = new Set(
        hits.flatMap((e) => (e.groupId ? [e.groupId] : [])),
      );
      const ids = new Set([...g.add, ...hits.map((e) => e.id)]);
      if (groups.size)
        for (const e of elements)
          if (e.groupId && groups.has(e.groupId)) ids.add(e.id);
      p.onSelect([...ids]);
      setMarquee(null);
    } else if (g.kind === "construction") {
      const committed = commitConstructionGesture(
        g,
        q,
        {
          linked: d.grid.linkedConstructions !== false,
          elements,
          snapTargets: gestureTargets.current,
          zoom,
        },
        gestureModifiers(event),
      );
      if (committed.elements.length > 0) {
        p.onReplace((doc) => ({
          ...doc,
          elements: [...doc.elements, ...committed.elements],
        }));
        p.onSelect(committed.elements.map((element) => element.id));
        p.onTool("select");
      } else outcome = "cancel";
      setConstruction(null);
    } else if (g.kind !== "pan") {
      if (g.kind === "draw" && Math.hypot(q.x - g.start.x, q.y - g.start.y) < 4)
        patch(
          g.id,
          drawElement(g.original, g.start, {
            x: g.start.x + 100,
            y: g.start.y + (LINE_TYPES.has(g.original.type) ? 0 : 70),
          }),
        );
      if (g.kind === "endpoint") {
        const constrained = !!g.constrainToAxis,
          end = constrained ? q : snap(q, [g.original.id]),
          target =
            constrained || !["arrow", "curved-arrow"].includes(g.original.type)
              ? null
              : targetNode(q, [
                  g.original.id,
                  g.index === 0
                    ? (g.original.toId ?? "")
                    : (g.original.fromId ?? ""),
                ]);
        patch(
          g.original.id,
          dropLineEndpoint(
            g.original,
            g.index,
            end,
            constrained ? null : snappedTarget.current,
            target?.id,
            { altKey: constrained },
          ),
        );
      }
      if (
        g.kind === "connect" &&
        Math.hypot(release.x - g.start.x, release.y - g.start.y) * zoom < 3
      ) {
        outcome = "cancel";
        p.onSelect([g.from]);
      }
      if (g.kind === "draw" || g.kind === "freehand" || g.kind === "connect")
        p.onTool("select");
    }
    finishPointerGesture(outcome);
    snappedTarget.current = null;
    setSnapPoint(null);
    setDragging(false);
    setSnapLines({});
    if (svgRef.current?.hasPointerCapture(event.pointerId))
      svgRef.current.releasePointerCapture(event.pointerId);
  };
  const startConnect = (event: ReactPointerEvent, from: DiagramElement) => {
    const start = pos(event);
    const e = makeElement("arrow", start.x, start.y, 0, 0);
    e.fromId = from.id;
    begin(event, { kind: "connect", id: e.id, from: from.id, start });
    p.onReplace((doc) => ({ ...doc, elements: [e, ...doc.elements] }));
    p.onSelect([e.id]);
  };
  const showGrid =
    d.grid.visible &&
    (!d.grid.editOnly || selected.length > 0 || dragging || tool !== "select");
  const cancelPointer = () => {
    if (lifecycle.current.gesture) finishPointerGesture("cancel");
    snappedTarget.current = null;
    setSnapPoint(null);
    setDragging(false);
    setConstruction(null);
    setMarquee(null);
    setSnapLines({});
    setPolyPreview(null);
  };
  const touch = useTouchNavigation({
    viewport,
    zoom,
    position: pos,
    onZoom: p.onZoom,
    onTap: tapTool && !editId ? (q) => place(constrain(q)) : undefined,
    onCancel: () => {
      cancelPointer();
      p.onSelect(selectedIds);
      setContext(null);
    },
  });
  const handle = 8 / zoom;
  return (
    <>
      <div
        {...touch}
        className={`canvas-viewport ${tool === "hand" ? "hand-tool" : tool !== "select" ? "drawing-tool" : ""}`}
        ref={viewport}
        onPointerDown={(event) => {
          if (
            (event.target as Element).closest(
              "svg,.inline-text-editor,.canvas-context-menu,.context-dismiss",
            )
          )
            return;
          if (space.current || tool === "hand" || event.button === 1) {
            begin(event, {
              kind: "pan",
              start: { x: event.clientX, y: event.clientY },
              scroll: {
                x: viewport.current?.scrollLeft ?? 0,
                y: viewport.current?.scrollTop ?? 0,
              },
            });
          } else if (event.button === 0) {
            if (editId) closeEdit();
            p.onSelect([]);
          }
        }}
        data-active-tool={tool}
        data-dragging={dragging}
        onContextMenu={(event) => {
          event.preventDefault();
          setContext({ x: event.clientX, y: event.clientY });
        }}
      >
        <div
          className="canvas-center"
          style={{
            width: `calc(100% + ${d.width * zoom}px)`,
            height: `calc(100% + ${d.height * zoom}px)`,
          }}
        >
          <div
            className="drawing-surface"
            style={{ width: d.width * zoom, height: d.height * zoom }}
          >
            <svg
              ref={svgRef}
              xmlns="http://www.w3.org/2000/svg"
              width={d.width * zoom}
              height={d.height * zoom}
              viewBox={`0 0 ${d.width} ${d.height}`}
              role="application"
              aria-label="Vùng vẽ"
              tabIndex={0}
              onPointerDownCapture={() => {
                // Pointer gestures prevent the browser's default focus change.
                // Return keyboard shortcuts to the canvas after editing a field.
                svgRef.current?.focus({ preventScroll: true });
              }}
              onPointerDown={backgroundDown}
              onPointerMove={move}
              onPointerLeave={() => {
                if (!lifecycle.current.gesture) {
                  snappedTarget.current = null;
                  setSnapPoint(null);
                  setSnapLines({});
                }
              }}
              onPointerUp={up}
              onPointerCancel={cancelPointer}
              onDoubleClick={() => {
                if (polygon.current) finishPolygon();
              }}
            >
              <defs>
                <pattern
                  id="minor-grid"
                  x={d.grid.pattern === "dots" ? -d.grid.size / 2 : 0}
                  y={d.grid.pattern === "dots" ? -d.grid.size / 2 : 0}
                  width={d.grid.size}
                  height={d.grid.size}
                  patternUnits="userSpaceOnUse"
                >
                  {d.grid.pattern === "dots" ? (
                    <circle
                      cx={d.grid.size / 2}
                      cy={d.grid.size / 2}
                      r={0.95}
                      fill="#cfd3e1"
                    />
                  ) : (
                    <path
                      d={`M${d.grid.size} 0H0V${d.grid.size}`}
                      fill="none"
                      stroke="#cfd3e1"
                      strokeWidth=".8"
                    />
                  )}
                </pattern>
                <pattern
                  id="major-grid"
                  width={d.grid.size * 5}
                  height={d.grid.size * 5}
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d={`M${d.grid.size * 5} 0H0V${d.grid.size * 5}`}
                    fill="none"
                    stroke="#bdbdbd"
                    strokeWidth=".6"
                  />
                </pattern>
              </defs>
              <rect
                width={d.width}
                height={d.height}
                fill="white"
                data-canvas-background
              />
              <g data-grid visibility={showGrid ? undefined : "hidden"}>
                <rect
                  width={d.width}
                  height={d.height}
                  fill="url(#minor-grid)"
                />
                {d.grid.major && (
                  <rect
                    width={d.width}
                    height={d.height}
                    fill="url(#major-grid)"
                  />
                )}
              </g>
              {scene}
              <IntersectionLayer marks={intersections} />
              <g className="selection-layer" data-ui>
                {tangentStart && (
                  <g pointerEvents="none" data-tangent-preview>
                    <circle
                      cx={tangentStart.x}
                      cy={tangentStart.y}
                      r={4 / zoom}
                      fill="#ffffff"
                      stroke="var(--construct)"
                      strokeWidth={1.2 / zoom}
                    />
                    {tangentPreview?.candidates.map((candidate, i) => {
                      const active = i === tangentPreview.active;
                      const line = tangentConstruction
                        ? tangentConstructionCandidateLine(
                            tangentConstruction,
                            i,
                            zoom,
                          )
                        : null;
                      if (!line) return null;
                      return (
                        <g
                          key={`${candidate.contact.x}-${candidate.contact.y}-${i}`}
                        >
                          <path
                            d={`M${line.start.x} ${line.start.y}L${line.end.x} ${line.end.y}`}
                            fill="none"
                            stroke={active ? "var(--construct)" : "#8cb99a"}
                            strokeWidth={(active ? 1.7 : 0.9) / zoom}
                            strokeDasharray={
                              active ? undefined : `${4 / zoom} ${3 / zoom}`
                            }
                          />
                          <circle
                            cx={candidate.contact.x}
                            cy={candidate.contact.y}
                            r={(active ? 4 : 3) / zoom}
                            fill={active ? "var(--construct)" : "white"}
                            stroke="var(--construct)"
                            strokeWidth={1 / zoom}
                          />
                        </g>
                      );
                    })}
                    {tangentPreview &&
                      tangentPreview.candidates.length === 0 && (
                        <text
                          x={tangentStart.x + 10 / zoom}
                          y={tangentStart.y - 10 / zoom}
                          fontSize={11 / zoom}
                          fill="#b04a4a"
                          stroke="white"
                          strokeWidth={3 / zoom}
                          paintOrder="stroke"
                        >
                          No tangent
                        </text>
                      )}
                  </g>
                )}
                {perpendicularStart && (
                  <g pointerEvents="none" data-perpendicular-preview>
                    <circle
                      cx={perpendicularStart.x}
                      cy={perpendicularStart.y}
                      r={4 / zoom}
                      fill="#ffffff"
                      stroke="var(--construct)"
                      strokeWidth={1.2 / zoom}
                    />
                    {perpendicularPreview && (
                      <>
                        <path
                          d={`M${perpendicularPreview.target.a.x} ${perpendicularPreview.target.a.y}L${perpendicularPreview.target.b.x} ${perpendicularPreview.target.b.y}`}
                          fill="none"
                          stroke="#8cb99a"
                          strokeWidth={1.2 / zoom}
                        />
                        <path
                          d={`M${perpendicularPreview.start.x} ${perpendicularPreview.start.y}L${perpendicularPreview.end.x} ${perpendicularPreview.end.y}`}
                          fill="none"
                          stroke="var(--construct)"
                          strokeWidth={1.7 / zoom}
                        />
                        {perpendicularPreview.kind === "angle-bisector" &&
                          perpendicularPreview.secondTarget && (
                            <path
                              d={`M${perpendicularPreview.secondTarget.a.x} ${perpendicularPreview.secondTarget.a.y}L${perpendicularPreview.secondTarget.b.x} ${perpendicularPreview.secondTarget.b.y}`}
                              fill="none"
                              stroke="#8cb99a"
                              strokeWidth={1.2 / zoom}
                            />
                          )}
                        {perpendicularPreview.kind === "perpendicular" &&
                          RIGHT_ANGLE_MARKERS.map((marker) => {
                            const active =
                              perpendicularPreview.marker === marker;
                            return (
                              <path
                                key={marker}
                                d={rightAngleGuidePath(
                                  perpendicularPreview,
                                  marker,
                                  9 / zoom,
                                )}
                                fill="none"
                                stroke={active ? "#23864d" : "#9dc6a9"}
                                strokeWidth={(active ? 2.3 : 1.05) / zoom}
                                opacity={active ? 1 : 0.78}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            );
                          })}
                        <circle
                          cx={perpendicularPreview.foot.x}
                          cy={perpendicularPreview.foot.y}
                          r={3 / zoom}
                          fill="var(--construct)"
                          stroke="white"
                          strokeWidth={1 / zoom}
                        />
                      </>
                    )}
                  </g>
                )}
                {reflectionStart && (
                  <g pointerEvents="none" data-point-reflection-preview>
                    <circle
                      cx={reflectionStart.x}
                      cy={reflectionStart.y}
                      r={4 / zoom}
                      fill="white"
                      stroke="var(--construct)"
                      strokeWidth={1.2 / zoom}
                    />
                    {reflectionPreview?.target.kind === "line" && (
                      <path
                        d={`M${reflectionPreview.target.a.x} ${reflectionPreview.target.a.y}L${reflectionPreview.target.b.x} ${reflectionPreview.target.b.y}`}
                        fill="none"
                        stroke="var(--construct)"
                        strokeWidth={1.5 / zoom}
                      />
                    )}
                    {reflectionPreview?.target.kind === "point" && (
                      <circle
                        cx={reflectionPreview.target.point.x}
                        cy={reflectionPreview.target.point.y}
                        r={3.5 / zoom}
                        fill="var(--construct)"
                        stroke="white"
                        strokeWidth={1 / zoom}
                      />
                    )}
                    {reflectionPreview && (
                      <>
                        <path
                          d={`M${reflectionStart.x} ${reflectionStart.y}L${reflectionPreview.result.x} ${reflectionPreview.result.y}`}
                          fill="none"
                          stroke="#9b8ad1"
                          strokeWidth={0.9 / zoom}
                          strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                        />
                        <circle
                          cx={reflectionPreview.result.x}
                          cy={reflectionPreview.result.y}
                          r={4 / zoom}
                          fill="var(--construct)"
                          stroke="white"
                          strokeWidth={1 / zoom}
                        />
                      </>
                    )}
                  </g>
                )}
                {snapPoint && (
                  <g pointerEvents="none" data-snap-kind={snapPoint.kind}>
                    <circle
                      cx={snapPoint.point.x}
                      cy={snapPoint.point.y}
                      r={8 / zoom}
                      fill="none"
                      stroke="#dc55b8"
                      strokeWidth={1.5 / zoom}
                      pointerEvents="none"
                    />
                    <text
                      x={Math.min(
                        snapPoint.point.x + 12 / zoom,
                        d.width - 12 / zoom,
                      )}
                      y={Math.max(16 / zoom, snapPoint.point.y - 12 / zoom)}
                      textAnchor={
                        snapPoint.point.x > d.width - 135 / zoom
                          ? "end"
                          : "start"
                      }
                      fontSize={12 / zoom}
                      fill="#9a2877"
                      stroke="white"
                      strokeWidth={3 / zoom}
                      paintOrder="stroke"
                    >
                      {SNAP_LABELS[snapPoint.kind]}
                    </text>
                  </g>
                )}
                {guides && (
                  <g
                    stroke="#e5b543"
                    strokeWidth={1 / zoom}
                    strokeDasharray={`${3 / zoom} ${3 / zoom}`}
                    pointerEvents="none"
                  >
                    <path
                      d={`M${d.width / 2} 0V${d.height}M0 ${d.height / 2}H${d.width}`}
                    />
                  </g>
                )}
                {snapLines.x !== undefined && (
                  <path
                    d={`M${snapLines.x} 0V${d.height}`}
                    stroke="#dc55b8"
                    strokeWidth={1 / zoom}
                    strokeDasharray="3 3"
                  />
                )}
                {snapLines.y !== undefined && (
                  <path
                    d={`M0 ${snapLines.y}H${d.width}`}
                    stroke="#dc55b8"
                    strokeWidth={1 / zoom}
                    strokeDasharray="3 3"
                  />
                )}
                {marquee && (
                  <rect
                    {...marquee}
                    fill="#6346df15"
                    stroke="var(--accent)"
                    strokeWidth={1 / zoom}
                  />
                )}
                {polygonPoints.length > 0 && polyPreview && (
                  <path
                    d={`M${polygonPoints.map((q) => `${q.x} ${q.y}`).join("L")}L${polyPreview.x} ${polyPreview.y}`}
                    fill="none"
                    stroke="var(--accent)"
                    strokeDasharray="4 3"
                    strokeWidth={1 / zoom}
                  />
                )}
                {box &&
                  tool === "select" &&
                  !edit &&
                  polygonPoints.length === 0 && (
                    <>
                      {selected.length > 1 &&
                        selected.map((e) => (
                          <rect
                            key={e.id}
                            {...sceneBounds(e)}
                            transform={elementTransform(e)}
                            fill="none"
                            stroke="var(--selection)"
                            strokeDasharray="2 2"
                            strokeWidth={0.6 / zoom}
                            pointerEvents="none"
                          />
                        ))}
                      {single &&
                      LINE_TYPES.has(single.type) &&
                      !single.boxed &&
                      !single.locked ? (
                        <g
                          transform={elementTransform(single)}
                          data-line-handles
                        >
                          {isCurve(single) &&
                            (!single.points || single.points.length === 2) &&
                            curveControls(single).map((pt, i) => (
                              <g key={i}>
                                <path
                                  d={`M${i ? lineVertices(single).at(-1)!.x : lineVertices(single)[0].x} ${i ? lineVertices(single).at(-1)!.y : lineVertices(single)[0].y}L${single.x + pt.x} ${single.y + pt.y}`}
                                  stroke="var(--selection)"
                                  strokeWidth={1 / zoom}
                                />
                                <circle
                                  cx={single.x + pt.x}
                                  cy={single.y + pt.y}
                                  r={handle * 0.6}
                                  fill="white"
                                  stroke="var(--accent)"
                                  strokeWidth={1 / zoom}
                                  className="control-handle"
                                  onPointerDown={(event) =>
                                    begin(event, {
                                      kind: "control",
                                      original: single,
                                      index: i,
                                    })
                                  }
                                />
                              </g>
                            ))}
                          {lineVertices(single).map((q, i, vertices) => {
                            const endpoint =
                              i === 0 || i === vertices.length - 1;
                            return (
                              <g key={`vertex-${i}`}>
                                <rect
                                  x={q.x - handle / 2}
                                  y={q.y - handle / 2}
                                  width={handle}
                                  height={handle}
                                  rx={endpoint ? 0 : handle / 2}
                                  fill={
                                    endpoint ? "var(--accent)" : "var(--vertex)"
                                  }
                                  stroke="white"
                                  strokeWidth={1 / zoom}
                                  className="control-handle"
                                  onPointerDown={(event) => {
                                    begin(event, {
                                      kind: endpoint ? "endpoint" : "point",
                                      original: single,
                                      index: endpoint ? (i === 0 ? 0 : 1) : i,
                                    });
                                  }}
                                >
                                  <title>
                                    {endpoint ? "Kéo đầu mút" : "Kéo đỉnh"}
                                  </title>
                                </rect>
                              </g>
                            );
                          })}
                        </g>
                      ) : (
                        <g
                          transform={
                            single ? elementTransform(single) : undefined
                          }
                        >
                          {regularPolygonSelection ? (
                            <circle
                              cx={regularPolygonSelection.cx}
                              cy={regularPolygonSelection.cy}
                              r={regularPolygonSelection.r}
                              fill="none"
                              stroke="var(--selection)"
                              strokeWidth={1 / zoom}
                              pointerEvents="none"
                            />
                          ) : (
                            <rect
                              {...box}
                              fill="none"
                              stroke="var(--selection)"
                              strokeWidth={1 / zoom}
                              pointerEvents="none"
                            />
                          )}
                          {!single?.locked &&
                            (
                              [
                                "nw",
                                "n",
                                "ne",
                                "e",
                                "se",
                                "s",
                                "sw",
                                "w",
                              ] as const
                            ).map((name) => {
                              const direction =
                                CIRCULAR_HANDLE_DIRECTIONS[name];
                              const q = regularPolygonSelection
                                ? {
                                    x:
                                      regularPolygonSelection.cx +
                                      regularPolygonSelection.r * direction[0],
                                    y:
                                      regularPolygonSelection.cy +
                                      regularPolygonSelection.r * direction[1],
                                  }
                                : {
                                    x:
                                      box.x +
                                      (name.includes("w")
                                        ? 0
                                        : name.includes("e")
                                          ? box.width
                                          : box.width / 2),
                                    y:
                                      box.y +
                                      (name.includes("n")
                                        ? 0
                                        : name.includes("s")
                                          ? box.height
                                          : box.height / 2),
                                  };
                              return (
                                <rect
                                  key={name}
                                  x={q.x - handle / 2}
                                  y={q.y - handle / 2}
                                  width={handle}
                                  height={handle}
                                  fill="var(--accent)"
                                  style={{ cursor: `${name}-resize` }}
                                  onPointerDown={(event) => {
                                    // React's ref lint cannot follow that this helper
                                    // is invoked only after the pointer event fires.
                                    // eslint-disable-next-line react-hooks/refs
                                    begin(event, {
                                      kind: "resize",
                                      handle: name,
                                      box,
                                      local: !!single,
                                      originals: selected.filter(
                                        (e) => !e.locked,
                                      ),
                                      // eslint-disable-next-line react-hooks/refs
                                      start: pos(event),
                                    });
                                  }}
                                />
                              );
                            })}
                          {single && !single.locked && (
                            <>
                              <path
                                d={
                                  regularPolygonSelection
                                    ? `M${regularPolygonSelection.cx} ${regularPolygonSelection.cy - regularPolygonSelection.r}v${-22 / zoom}`
                                    : `M${box.x + box.width / 2} ${box.y}v${-22 / zoom}`
                                }
                                stroke="var(--selection)"
                                strokeWidth={1 / zoom}
                              />
                              <circle
                                cx={
                                  regularPolygonSelection
                                    ? regularPolygonSelection.cx
                                    : box.x + box.width / 2
                                }
                                cy={
                                  regularPolygonSelection
                                    ? regularPolygonSelection.cy -
                                      regularPolygonSelection.r -
                                      24 / zoom
                                    : box.y - 24 / zoom
                                }
                                r={4 / zoom}
                                fill="var(--vertex)"
                                stroke="#d38a36"
                                strokeWidth={0.6 / zoom}
                                style={{ cursor: "crosshair" }}
                                onPointerDown={(event) =>
                                  begin(event, {
                                    kind: "rotate",
                                    original: single,
                                    center: center(single),
                                    angle:
                                      (Math.atan2(
                                        pos(event).y - center(single).y,
                                        pos(event).x - center(single).x,
                                      ) *
                                        180) /
                                      Math.PI,
                                  })
                                }
                              />
                            </>
                          )}
                          {single && showSelectionCenter && (
                            <circle
                              pointerEvents="none"
                              data-selection-center
                              cx={center(single).x}
                              cy={center(single).y}
                              r={2.7 / zoom}
                              fill="var(--accent)"
                              opacity={0.65}
                            />
                          )}
                          {single && ellipseArcSelection && !single.locked && (
                            <>
                              <path
                                d={`M${ellipseArcSelection.center.x} ${ellipseArcSelection.center.y}L${ellipseArcSelection.start.x} ${ellipseArcSelection.start.y}M${ellipseArcSelection.center.x} ${ellipseArcSelection.center.y}L${ellipseArcSelection.end.x} ${ellipseArcSelection.end.y}`}
                                fill="none"
                                stroke="var(--selection)"
                                strokeWidth={1 / zoom}
                                strokeDasharray={`${3 / zoom} ${3 / zoom}`}
                                pointerEvents="none"
                              />
                              {(["start", "end"] as const).map((endpoint) => {
                                const point = ellipseArcSelection[endpoint];
                                return (
                                  <circle
                                    key={endpoint}
                                    cx={point.x}
                                    cy={point.y}
                                    r={4 / zoom}
                                    fill={
                                      endpoint === "start"
                                        ? "var(--accent)"
                                        : "var(--vertex)"
                                    }
                                    stroke="white"
                                    strokeWidth={1 / zoom}
                                    className="control-handle"
                                    style={{ cursor: "crosshair" }}
                                    onPointerDown={(event) =>
                                      begin(event, {
                                        kind: "arc-angle",
                                        endpoint,
                                        original: single,
                                      })
                                    }
                                  >
                                    <title>
                                      {endpoint === "start"
                                        ? "Kéo điểm đầu cung"
                                        : "Kéo điểm cuối cung"}
                                    </title>
                                  </circle>
                                );
                              })}
                            </>
                          )}
                          {single &&
                            ["polyline", "polycurve"].includes(single.type) &&
                            absolutePoints(single).map((q, i) => (
                              <circle
                                key={i}
                                cx={q.x}
                                cy={q.y}
                                r={4 / zoom}
                                fill="var(--vertex)"
                                stroke="#d38a36"
                                strokeWidth={0.6 / zoom}
                                className="control-handle"
                                onPointerDown={(event) =>
                                  begin(event, {
                                    kind: "point",
                                    original: single,
                                    index: i,
                                  })
                                }
                              />
                            ))}
                        </g>
                      )}
                      {single &&
                        connectionBox &&
                        !editId &&
                        [
                          ...[0, 180].map((r) => ({
                            x:
                              connectionBox.x +
                              (r === 0
                                ? connectionBox.width + 21 / zoom
                                : -21 / zoom),
                            y: connectionBox.y + connectionBox.height / 2,
                            r,
                          })),
                          {
                            x: connectionBox.x + connectionBox.width / 2,
                            y:
                              connectionBox.y +
                              connectionBox.height +
                              21 / zoom,
                            r: 90,
                          },
                        ].map((q, i) => (
                          <g
                            key={i}
                            className="connection-handle"
                            transform={`translate(${q.x} ${q.y}) rotate(${q.r}) scale(${1 / zoom})`}
                            onPointerDown={(event) => {
                              // React's ref lint cannot follow that this helper
                              // is invoked only after the pointer event fires.
                              // eslint-disable-next-line react-hooks/refs
                              startConnect(event, single);
                            }}
                          >
                            <title>Kéo để nối với đối tượng khác</title>
                            <rect
                              x="-10"
                              y="-9"
                              width="20"
                              height="18"
                              fill="transparent"
                            />
                            <path
                              d="M-8 0H7M2 -4L7 0L2 4"
                              fill="none"
                              stroke="#999"
                              strokeWidth="1.4"
                            />
                          </g>
                        ))}
                    </>
                  )}
                <path
                  d={`M${d.width - 9} ${d.height - 2}l7 -7M${d.width - 5} ${d.height - 2}l3 -3`}
                  stroke="#b8b8b8"
                  strokeWidth={1 / zoom}
                />
                <rect
                  x={d.width - 14}
                  y={d.height - 14}
                  width="14"
                  height="14"
                  fill="transparent"
                  style={{ cursor: "nwse-resize" }}
                  onPointerDown={(event) =>
                    begin(event, {
                      kind: "canvas-size",
                      start: pos(event),
                      width: d.width,
                      height: d.height,
                    })
                  }
                />
              </g>
            </svg>
            {edit && (
              <InlineTextEditor
                key={edit.id}
                element={edit}
                zoom={zoom}
                canvas={svgRef}
                onChange={(text) => updateText(edit, text)}
                close={closeEdit}
              />
            )}
          </div>
        </div>
        {context && (
          <>
            <div
              className="context-dismiss"
              onPointerDown={() => setContext(null)}
            />
            <div
              className="canvas-context-menu"
              style={{
                left: Math.max(8, Math.min(context.x, window.innerWidth - 215)),
                top: Math.max(8, Math.min(context.y, window.innerHeight - 396)),
              }}
            >
              {(
                [
                  "undo",
                  "redo",
                  "copy",
                  "paste",
                  "duplicate",
                  "group",
                  "ungroup",
                  "front",
                  "back",
                  "delete",
                  "select-all",
                ] as const
              ).map((name) => (
                <button
                  key={name}
                  onClick={() => {
                    p.onCommand(name);
                    setContext(null);
                  }}
                >
                  {ACTIONS[name]}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {polygonPoints.length > 0 && (
        <div className="polygon-actions" role="group" aria-label="Đỉnh đa giác">
          <span>{polygonPoints.length} đỉnh</span>
          <button
            aria-label="Bỏ đỉnh cuối"
            title="Bỏ đỉnh cuối"
            className="icon-button"
            onClick={undoVertex}
          >
            <Undo2 />
          </button>
          <button
            aria-label="Hủy đa giác"
            title="Hủy đa giác"
            className="icon-button"
            onClick={cancelPolygon}
          >
            <X />
          </button>
          <button
            className="primary"
            disabled={polygonPoints.length < 3}
            onClick={finishPolygon}
          >
            <Check size={15} />
            Hoàn tất
          </button>
        </div>
      )}
    </>
  );
}
