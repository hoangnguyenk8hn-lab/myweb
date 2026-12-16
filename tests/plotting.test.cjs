require("./register-ts.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  compileExpression,
  DEFAULT_PLOT,
  checkPlot,
  parsePlotData,
  sampleFunction,
  sampleParametric,
  surfaceMesh,
} = require("../app/diagram/plotting.ts");
const { axisTicks, clipSegment } = require("../app/diagram/plotSampling.ts");
const near = (a, b, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) < eps, a + " vs " + b);

test("parser respects right associative powers, unary negation, scientific notation and implicit products", () => {
  const evaluate = (source) => compileExpression(source)({ x: 2, y: 3 });
  assert.equal(evaluate("-2^2"), -4);
  assert.equal(evaluate("2^3^2"), 512);
  assert.equal(evaluate("2^-3"), 0.125);
  assert.equal(evaluate("2xy + x² − 1.5e1"), 1);
  near(evaluate("sin(π/2)+sqrt(16)+pow(3,2)+cbrt(27)"), 17);
  assert.equal(evaluate("(x+1)(x-1)"), 3);
});
test("rejects invalid syntax, variable domains, function arity and excessive input", () => {
  for (const s of [
    "1.2.3",
    "2 3",
    "1e309",
    "sin(1,2)",
    "constructor(x)",
    "x.g",
    "x=window(1)",
    "1+".repeat(300) + "2",
    "x".repeat(2001),
  ])
    assert.throws(() => compileExpression(s));
  assert.throws(() => checkPlot({ ...DEFAULT_PLOT, expressions: ["x+t"] }));
  assert.throws(() =>
    checkPlot({ ...DEFAULT_PLOT, kind: "parametric", expressions: ["t"] }),
  );
  assert.throws(() => checkPlot({ ...DEFAULT_PLOT, xMin: 2, xMax: 2 }));
  assert.throws(() =>
    checkPlot({ ...DEFAULT_PLOT, kind: "pie", data: [{ x: 3, y: -2 }] }),
  );
});
test("strict tabular parsing reports the offending row instead of silently skipping it", () => {
  assert.deepEqual(parsePlotData("1\t2\n-3, 2e2\n\n4;5"), [
    { x: 1, y: 2 },
    { x: -3, y: 200 },
    { x: 4, y: 5 },
  ]);
  assert.throws(() => parsePlotData("1,2\n3,"), /2/);
  assert.throws(() => parsePlotData("1,2,3"));
});
test("off-grid poles, step functions and undefined domains do not get bridged", () => {
  const paths = sampleFunction("1/(x-0.031)", DEFAULT_PLOT);
  assert.equal(paths.length, 2);
  assert.ok(
    paths[0].every((p) => p.x < 0.031) && paths[1].every((p) => p.x > 0.031),
  );
  for (const line of sampleFunction("floor(x)", DEFAULT_PLOT))
    assert.ok(line.every((p) => p.y === line[0].y));
  assert.equal(sampleFunction("tan(x)", DEFAULT_PLOT).length, 4);
  assert.ok(
    sampleFunction("sqrt(x)", DEFAULT_PLOT)
      .flat()
      .every((p) => p.x >= 0),
  );
  assert.deepEqual(sampleFunction("sqrt(-1)", DEFAULT_PLOT), []);
});
test("clipping keeps both ends of an extremely steep continuous function", () => {
  const paths = sampleFunction("100000x", DEFAULT_PLOT);
  assert.equal(paths.length, 1);
  near(paths[0][0].y, DEFAULT_PLOT.yMin);
  near(paths[0].at(-1).y, DEFAULT_PLOT.yMax);
  assert.equal(
    clipSegment({ x: 60, y: 10 }, { x: 80, y: 20 }, DEFAULT_PLOT),
    null,
  );
  assert.equal(sampleFunction("x", DEFAULT_PLOT)[0].length < 150, true);
});
test("adaptive curves honor custom parameter ranges and skip invalid branches", () => {
  const data = {
    ...DEFAULT_PLOT,
    kind: "parametric",
    expressions: ["cos(t)", "sin(t)"],
    tMin: 0,
    tMax: Math.PI,
  };
  const points = sampleParametric(data).flat();
  near(points[0].x, 1);
  near(points.at(-1).x, -1);
  assert.ok(points.every((p) => p.y >= 0));
  const branches = sampleParametric({ ...data, expressions: ["t", "1/(t-1)"] });
  assert.equal(branches.length, 2);
  assert.ok(
    branches.flat().every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
  );
});
test("surface projection is finite, bounded, camera-dependent and separates missing data", () => {
  const data = {
    ...DEFAULT_PLOT,
    kind: "surface",
    expressions: ["sqrt(x*x-1)+sin(y)"],
  };
  const mesh = surfaceMesh(data);
  assert.ok(mesh.length >= 40);
  assert.ok(
    mesh
      .flat()
      .every((p) => p.x >= 3.99 && p.x <= 96.01 && p.y >= 3.99 && p.y <= 96.01),
  );
  assert.notDeepEqual(
    mesh,
    surfaceMesh({ ...data, azimuth: 75, elevation: 55 }),
  );
  assert.deepEqual(surfaceMesh({ ...data, expressions: ["0/0"] }), []);
});
test("axis ticks are bounded and uniquely labelled on tiny ranges", () => {
  for (const [a, b] of [
    [-1e-7, 3e-7],
    [-7, 1],
    [-1, 1],
    [0.00002, 0.00005],
  ]) {
    const ticks = axisTicks(a, b);
    assert.ok(ticks.length >= 2 && ticks.length < 20);
    assert.equal(new Set(ticks.map((t) => t.label)).size, ticks.length);
    assert.ok(ticks.every((t) => t.value >= a - 1e-12 && t.value <= b + 1e-12));
  }
  assert.deepEqual(axisTicks(1, 1), []);
});
