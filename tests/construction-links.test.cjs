require("./register-ts.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  makeElement,
  blankDocument,
} = require("../app/diagram/currentDocument.ts");
const {
  startConstructionGesture,
  commitConstructionGesture,
} = require("../app/diagram/constructionGesture.ts");
const { collectSnapTargets } = require("../app/diagram/snapping.ts");
const { tangentCandidates } = require("../app/diagram/tangents.ts");
const { updateConstructions } = require("../app/diagram/dynamicGeometry.ts");
const { historyReducer } = require("../app/diagram/currentHistory.ts");
const { copyElements } = require("../app/diagram/editorCommands.ts");
const { validDocument, loadDocument } = require("../app/diagram/documentIO.ts");
const {
  removeElementsFromDocument,
  visibleElements,
} = require("../app/diagram/documentGraph.ts");
const { finishInk, appendInkPoint } = require("../app/diagram/inkStroke.ts");

function near(a, p) {
  for (const [k, v] of Object.entries(p))
    assert.ok(Math.abs(a[k] - v) < 1e-5, k + " " + a[k] + " != " + v);
}
function construct(
  tool,
  start,
  end,
  elements,
  linked = true,
  shiftKey = false,
) {
  const scene = {
    elements,
    snapTargets: collectSnapTargets(elements, []),
    zoom: 1,
    linked,
  };
  const initial = startConstructionGesture(tool, {
    ...scene,
    rawPoint: start,
    snappedPoint: start,
    snappedToTarget: true,
  });
  const result = commitConstructionGesture(initial, end, scene, { shiftKey });
  assert.ok(result.elements.length);
  for (const e of result.elements) assert.equal(!!e.link, linked);
  return result.elements;
}
const doc = (...elements) => ({ ...blankDocument(), elements });
const edit = (d, id, patch) =>
  updateConstructions(
    {
      ...d,
      elements: d.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    },
    d,
  );
const pick = (d, e) => d.elements.find((item) => item.id === e.id);
const at = (e) => ({ x: e.x, y: e.y });
const end = (e) => ({ x: e.x + e.width, y: e.y + e.height });

test("a perpendicular follows its point and base through changes of direction, undo and redo", () => {
  const a = makeElement("point", 35, 10);
  const b = makeElement("line", 10, 90, 210, 0);
  const [e] = construct("perpendicular", at(a), { x: 35, y: 90 }, [a, b]);
  const initial = doc(e, b, a);
  assert.equal(e.link.origin.id, a.id);
  assert.ok(validDocument(initial));
  const step = (state, type, next) => historyReducer(state, { type, next });
  let state = step(null, "load", initial);
  state = step(state, "begin");
  for (const y of [50, 22, 90, 145]) {
    state = step(state, "replace", (d) => ({
      ...d,
      elements: d.elements.map((item) =>
        item.id === b.id ? { ...item, y } : item,
      ),
    }));
    const result = pick(state.present, e);
    assert.equal(result.link.targetId, b.id);
    near(end(result), { x: 35, y });
  }
  state = step(state, "end");
  assert.equal(state.past.length, 1);
  state = step(state, "undo");
  near(end(pick(state.present, e)), { x: 35, y: 90 });
  state = step(state, "redo");
  near(end(pick(state.present, e)), { x: 35, y: 145 });
  const vertical = edit(state.present, b.id, {
    x: 90,
    y: 0,
    width: 0,
    height: 200,
  });
  const changed = edit(vertical, a.id, { x: 46, y: 40 });
  near(pick(changed, e), { x: 46, y: 40, width: 44, height: 0 });
});

test("extended perpendicular keeps its corner mark on the line while a direct edit detaches", () => {
  const b = makeElement("line", 0, 90, 210, 0);
  const [ray] = construct("perpendicular", { x: 35, y: 20 }, { x: 35, y: 90 }, [
    b,
  ]);
  const e = {
    ...ray,
    height: 100,
    rightAngle: { at: 0.7, marker: "right-angle-inside-left" },
    link: { ...ray.link, extension: 30 },
  };
  const a = edit(doc(b, e), b.id, { y: 160 });
  near(pick(a, e), { height: 170 });
  near(pick(a, e).rightAngle, { at: 140 / 170 });
  const own = edit(a, e.id, { x: 70 });
  assert.equal(pick(own, e).link, undefined);
  near(pick(own, e), { x: 70, height: 170 });
  const unlinked = construct(
    "perpendicular",
    { x: 35, y: 20 },
    { x: 35, y: 90 },
    [b],
    false,
  )[0];
  near(pick(edit(doc(b, unlinked), b.id, { y: 120 }), unlinked), {
    height: 70,
  });
});

test("the angle bisector retains its chosen quadrant and recovers after parallel inputs", () => {
  const a = makeElement("line", 0, 100, 200, 0),
    b = makeElement("line", 100, 0, 0, 210);
  const [e] = construct(
    "angle-bisector",
    { x: 100, y: 100 },
    { x: 150, y: 150 },
    [a, b],
  );
  const initial = doc(a, b, e),
    parallel = edit(initial, b.id, { width: 110, height: 0 });
  assert.ok(pick(parallel, e).unresolved);
  assert.equal(visibleElements(parallel).length, 2);
  const restored = edit(parallel, b.id, { x: 134, width: 0, height: 200 });
  near(pick(restored, e), { x: 134, y: 100, width: 50, height: 50 });
  assert.equal(visibleElements(restored).length, 3);
});

test("both tangent branches are independent and disappear when no tangent exists", () => {
  const circle = makeElement("shape:circle", 40, 40, 100, 100),
    point = makeElement("point", 250, 90);
  const [c] = tangentCandidates(at(point), circle);
  const [one, two] = construct(
    "tangent",
    at(point),
    c.contact,
    [point, circle],
    true,
    true,
  );
  const initial = doc(one, two, circle, point);
  const inside = edit(initial, point.id, { x: 90 });
  assert.equal(visibleElements(inside).length, 2);
  const outside = edit(inside, point.id, { x: 270, y: 65 });
  assert.equal(visibleElements(outside).length, 4);
  const candidates = tangentCandidates({ x: 270, y: 65 }, circle);
  for (const e of [one, two]) {
    const next = pick(outside, e),
      contact = candidates[e.link.branch].contact;
    near(next, { x: 270, y: 65 });
    near(
      {
        cross:
          (contact.x - next.x) * next.height -
          (contact.y - next.y) * next.width,
      },
      { cross: 0 },
    );
  }
});

test("reflections propagate in reverse layer order and deleting an input freezes the result", async () => {
  const source = makeElement("point", 25, 20),
    base = makeElement("line", 0, 120, 200, 0);
  const [first] = construct("point-reflection", at(source), { x: 62, y: 120 }, [
    source,
    base,
  ]);
  const center = makeElement("point", 90, 190);
  const [second] = construct("point-reflection", at(first), at(center), [
    source,
    base,
    first,
    center,
  ]);
  const d = doc(second, first, center, base, source);
  assert.ok(validDocument(d));
  const loaded = await loadDocument(JSON.parse(JSON.stringify(d)));
  const changed = edit(loaded, source.id, { x: 31, y: 50 });
  near(pick(changed, first), { x: 31, y: 190 });
  near(pick(changed, second), { x: 149, y: 190 });
  const kept = removeElementsFromDocument(changed, [base.id]);
  assert.ok(validDocument(kept));
  assert.equal(pick(kept, first).link, undefined);
  near(pick(kept, first), { x: 31, y: 190 });
  const all = copyElements(d.elements, 15);
  assert.equal(all[0].link.origin.id, all[1].id);
  assert.equal(all[1].link.targetId, all[3].id);
  assert.ok(validDocument(doc(...all)));
  assert.equal(copyElements([first], 15)[0].link, undefined);
});

test("cycles and malformed link parameters cannot enter a drawing", async () => {
  const a = makeElement("line", 10, 20, 100, 0);
  const b = makeElement("line", 50, 0, 0, 80);
  const constraint = (targetId) => ({
    kind: "perpendicular",
    targetId,
    origin: { point: { x: 10, y: 0 } },
    extension: 0,
  });
  const loop = doc(
    { ...a, link: constraint(b.id) },
    { ...b, link: constraint(a.id) },
  );
  assert.equal(validDocument(loop), false);
  assert.equal(await loadDocument(loop), null);
  for (const patch of [
    { origin: null },
    { extension: -1 },
    { targetId: 1 },
    { kind: "unknown" },
  ]) {
    const d = doc({ ...a, link: { ...constraint(b.id), ...patch } }, b);
    assert.equal(validDocument(d), false);
    assert.equal(await loadDocument(d), null);
  }
});

test("a long pen stroke continues beyond the sampling cap and preserves its ends and sharp turns", () => {
  const points = [];
  for (let i = 0; i <= 13000; i++) appendInkPoint(points, { x: i, y: 0 }, 1);
  assert.ok(points.length <= 5000);
  const result = finishInk(points, 1);
  assert.ok(result.length < points.length * 0.25);
  near(result[0], { x: 0, y: 0 });
  near(result.at(-1), { x: 13000, y: 0 });
  const corner = [
    { x: 1, y: 0 },
    { x: 3, y: 0 },
    { x: 3, y: 5 },
  ];
  assert.deepEqual(finishInk(corner, 1), corner);
  assert.deepEqual(finishInk(corner, 1, false), corner);
});
