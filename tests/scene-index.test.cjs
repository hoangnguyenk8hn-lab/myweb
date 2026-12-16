require("./register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  blankDocument,
  makeElement,
} = require("../app/diagram/currentDocument.ts");
const {
  nearestSnapTarget,
  translationSnap,
  snapPointToScene,
} = require("../app/diagram/snapping.ts");
const {
  connectorAnchor,
  worldPoint,
  localPoint,
  sceneBounds,
  resolveElement,
  pointsBox,
} = require("../app/diagram/sceneGeometry.ts");
const {
  collectIntersections,
  contourIntersections,
  elementSegments,
  segmentIntersection,
} = require("../app/diagram/intersections.ts");

function near(actual, expected, eps = 1e-6) {
  assert.ok(
    Math.hypot(actual.x - expected.x, actual.y - expected.y) < eps,
    JSON.stringify({ actual, expected }),
  );
}
const target = (x, y, id, kind = "vertex", radius = 0) => ({
  point: { x, y },
  kind,
  radius,
  ids: [id],
});
const many = Array.from({ length: 900 }, (_, i) =>
  target(
    (i % 30) * 18 - 280,
    Math.floor(i / 30) * 16 - 230,
    "node" + i,
    i % 4 ? "vertex" : "intersection",
    i % 17,
  ),
);

test("the spatial index matches an exhaustive search at cell edges and a wide range of zooms", () => {
  const skip = new Set(
    many.filter((_, i) => i % 3 === 1).flatMap((a) => a.ids),
  );
  for (const zoom of [0.02, 0.15, 0.5, 1, 2, 4])
    for (let i = 0; i < 125; i++) {
      const p = {
        x: 24 * ((i % 18) - 9) + (i % 5) * 0.012,
        y: ((i * 41) % 485) - 265,
      };
      const result = nearestSnapTarget(p, many, skip, zoom);
      let best = Infinity,
        expected = null;
      for (const t of many) {
        if (skip.has(t.ids[0])) continue;
        const distance = Math.hypot(t.point.x - p.x, t.point.y - p.y);
        if (distance > Math.max(7 / zoom, t.radius + 2 / zoom)) continue;
        if (
          distance < best - 1e-8 ||
          (Math.abs(distance - best) < 1e-8 && t.kind === "intersection")
        ) {
          best = distance;
          expected = t;
        }
      }
      assert.equal(result, expected);
    }
});

test("coincident targets respect scene order, intersection priority and exclusions", () => {
  const a = target(25, 0, "a"),
    b = target(23, 0, "b"),
    c = target(23, 0, "own", "intersection");
  const d = target(25, 0, "other", "intersection");
  const padding = Array.from({ length: 100 }, () => target(500, 500, "far"));
  const p = { x: 24, y: 0 };
  const targets = [a, b, c, d, ...padding];
  assert.equal(nearestSnapTarget(p, targets), d);
  assert.equal(nearestSnapTarget(p, targets, ["own", "other"]), a);
  assert.equal(nearestSnapTarget(p, targets, ["own", "other"], 1, "own"), c);
  assert.deepEqual(
    translationSnap([target(10, 0, "self")], { x: 14, y: 0 }, targets, [
      "own",
      "other",
    ]),
    { target: a, shift: { x: 15, y: 0 } },
  );
});

test("disabling shape alignment suppresses guides and shape anchors but keeps explicit points", () => {
  const elements = [makeElement("shape:rectangle", 0, 0, 120, 120)];
  const grid = { ...blankDocument().grid, snapShapes: false };
  const p = { x: 58, y: 60 };
  const shape = target(60, 60, "shape", "center");
  const point = target(61, 62, "point", "point");
  assert.deepEqual(snapPointToScene(p, { grid, elements, targets: [shape] }), {
    point: p,
    target: null,
    guides: {},
  });
  assert.equal(
    snapPointToScene(p, { grid, elements, targets: [shape, point] }).target,
    point,
  );
  const on = { grid: { ...grid, snapShapes: true }, elements, targets: [] };
  near(snapPointToScene(p, on).point, shape.point);
  near(snapPointToScene(p, { ...on, excluded: [elements[0].id] }).point, p);
  assert.equal(
    translationSnap([shape], { x: 0, y: 0 }, [shape], [], 1, false),
    null,
  );
});

test("arrow endpoints follow the painted edges of transformed ellipses and polygons", () => {
  for (const shape of ["ellipse", "rectangle", "diamond"]) {
    const node = {
      ...makeElement("shape:" + shape, 20, 30, 160, 85),
      rotation: 47,
      skewX: 13,
    };
    const bounds = sceneBounds(node);
    const end = worldPoint({ x: 300, y: 265 }, node);
    const anchor = connectorAnchor(node, end);
    const p = localPoint(anchor, node);
    const x = (p.x - bounds.x - bounds.width / 2) / (bounds.width / 2);
    const y = (p.y - bounds.y - bounds.height / 2) / (bounds.height / 2);
    const radius =
      shape === "ellipse"
        ? Math.hypot(x, y)
        : shape === "diamond"
          ? Math.abs(x) + Math.abs(y)
          : Math.max(Math.abs(x), Math.abs(y));
    assert.ok(Math.abs(radius - 1) < 1e-6);
    const arrow = {
      ...makeElement("arrow", 0, 0, end.x, end.y),
      fromId: node.id,
    };
    const placed = resolveElement(arrow, {
      ...blankDocument(),
      elements: [arrow, node],
    });
    near(placed, anchor);
    near({ x: placed.x + placed.width, y: placed.y + placed.height }, end);
  }
});

test("long contour sweep preserves endpoint and vertical segment intersections", () => {
  const path = (fn) => ({
    ...makeElement("freehand", 0, 0),
    ...pointsBox(Array.from({ length: 162 }, (_, i) => fn(i))),
  });
  const a = path((i) => ({
    x: Math.floor(i / 2) * 2,
    y: Math.cos(i * 0.25) * 40,
  }));
  const b = path((i) => ({ x: i, y: Math.sin(i * 0.2) * 23 }));
  const expected = [];
  const segments = elementSegments(b);
  for (const first of elementSegments(a))
    for (const second of segments) {
      const point = segmentIntersection(first, second);
      if (point) expected.push(point);
    }
  const actual = contourIntersections(a, b);
  assert.ok(expected.length > 5);
  assert.equal(actual.length, expected.length);
  for (const p of actual)
    assert.ok(expected.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-6));
});

test("dense grids deduplicate coincident marks, support one-way links and local line breaks", () => {
  const grid = Array.from({ length: 50 }, (_, i) => ({
    ...makeElement("line", 0, i * 5, 250, 0),
    intersection: true,
  }));
  const columns = Array.from({ length: 50 }, (_, i) =>
    makeElement("line", i * 5, 0, 0, 250),
  );
  assert.equal(
    collectIntersections([
      ...grid,
      ...columns,
      makeElement("line", 100, 0, 0, 250),
    ]).length,
    2500,
  );
  const a = {
    ...makeElement("line", 4, 8, 10, 0),
    intersection: true,
    intersectionWith: [columns[25].id],
  };
  const marks = collectIntersections([columns[25], a]);
  assert.equal(marks.length, 1);
  near(marks[0].point, { x: 125, y: 8 });
  const bent = {
    ...makeElement("line", 0, 0, 100, 100),
    points: [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 1, y: 1 },
    ],
    intersection: true,
    breakSize: 12,
    breakPosition: 50,
  };
  assert.equal(
    collectIntersections([bent, makeElement("line", 50, -20, 0, 100)]).length,
    0,
  );
});
test("every gallery item appears once, fits the drag bounds and has a finite vector export", () => {
  const {
    ALL_SHAPES,
    SHAPE_SECTIONS,
    FIXED_ASPECT_SHAPES,
    shapePath,
  } = require("../app/diagram/shapes.ts");
  const { IDENTITY } = require("../app/diagram/pathBounds.ts");
  const { tikzPath } = require("../app/diagram/tikzGeometry.ts");
  const {
    drawElement,
    worldBounds,
  } = require("../app/diagram/sceneGeometry.ts");
  const { validDocument } = require("../app/diagram/documentIO.ts");
  const items = SHAPE_SECTIONS.flatMap((group) => group.items);
  assert.equal(items.length, ALL_SHAPES.length);
  assert.equal(new Set(items.map((s) => s.id)).size, items.length);
  const elements = items.map(({ id, label }) => {
    const tool = "shape:" + id;
    assert.ok(label, id);
    const element = drawElement(
      makeElement(tool, 0, 0),
      { x: 50, y: 80 },
      { x: 200, y: 190 },
    );
    const b = worldBounds(element);
    assert.ok([b.x, b.y, b.width, b.height].every(Number.isFinite), id);
    assert.ok(b.width > 0 && b.height > 0, id);
    near(b, { x: 50, y: 80 }, 0.01);
    if (!FIXED_ASPECT_SHAPES.has(id))
      near({ x: b.width, y: b.height }, { x: 150, y: 110 }, 0.01);
    const path = tikzPath(shapePath(id), IDENTITY);
    assert.ok(path, id);
    assert.doesNotMatch(path, /NaN|Infinity|undefined/, id);
    return element;
  });
  assert.equal(validDocument({ ...blankDocument(), elements }), true);
});

test("resolving unrelated changes keeps shape identities and only updates affected connectors", () => {
  const a = makeElement("shape:rectangle", 20, 40, 100, 70);
  const b = makeElement("shape:circle", 360, 40, 80, 80);
  const link = { ...makeElement("arrow", 0, 0), fromId: a.id, toId: b.id };
  const doc = { ...blankDocument(), elements: [link, a, b] };
  const resolved = resolveElement(link, doc);
  assert.equal(resolveElement(a, doc), a);
  assert.equal(
    resolveElement(link, {
      ...doc,
      elements: [...doc.elements, makeElement("point", 100, 300)],
    }),
    resolved,
  );
  const moved = resolveElement(link, {
    ...doc,
    elements: [link, a, { ...b, x: 440 }],
  });
  assert.notEqual(moved, resolved);
  assert.ok(moved.width > resolved.width + 70);
  assert.deepEqual(resolveElement(link, doc), resolved);
});
test("inspector fields measure painted bounds and resize without moving the top left", () => {
  const {
    geometryFields,
    changeGeometryField,
    drawElement,
  } = require("../app/diagram/sceneGeometry.ts");
  const {
    ALL_SHAPES,
    FIXED_ASPECT_SHAPES,
  } = require("../app/diagram/shapes.ts");
  for (const { id } of ALL_SHAPES) {
    const e = drawElement(
      makeElement("shape:" + id, 0, 0),
      { x: 120, y: 160 },
      { x: 300, y: 250 },
    );
    const original = geometryFields(e);
    near(original, { x: 120, y: 160 }, 1e-5);
    if (!FIXED_ASPECT_SHAPES.has(id))
      near({ x: original.width, y: original.height }, { x: 180, y: 90 }, 1e-5);
    for (const rotation of [0, 42]) {
      const rotated = { ...e, rotation, skewX: rotation ? 13 : 0 };
      const before = geometryFields(rotated);
      const wide = {
        ...rotated,
        ...changeGeometryField(rotated, "width", 240),
      };
      const fields = geometryFields(wide);
      near(fields, before, 1e-5);
      assert.ok(Math.abs(fields.width - 240) < 1e-5, id);
      const moved = { ...wide, ...changeGeometryField(wide, "x", 32) };
      near(geometryFields(moved), { x: 32, y: fields.y }, 1e-5);
    }
  }
});
