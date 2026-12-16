require("./register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { tikzPath, brokenPath } = require("../app/diagram/tikzGeometry.ts");
const { parseTikz } = require("../app/diagram/tikzImport.ts");
const { IDENTITY } = require("../app/diagram/pathBounds.ts");
const {
  lineVertices,
  worldBounds,
} = require("../app/diagram/sceneGeometry.ts");
const { TIKZ_CM } = require("../app/diagram/tikzStyle.ts");
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + " ≠ " + b);

test("TikZ uses exact endpoints for long segments, polygon sides and subpaths", () => {
  assert.equal(
    tikzPath("M0 0L10000 10M5 9L5 10", IDENTITY),
    "(0,0) -- (10000,10) (5,9) -- (5,10)",
  );
  assert.equal(tikzPath("M1 2H3V5H1Z", IDENTITY), "(1,2) rectangle (3,5)");
  assert.equal(
    tikzPath("M1 2l10 0v7z", [2, 0, 0, 3, 10, -1]),
    "(12,5) -- (32,5) -- (32,26) -- cycle",
  );
});
test("cubic handles, smooth quadratic and affine transforms are preserved", () => {
  assert.equal(
    tikzPath("M0 0 C1 2 3 4 5 6", [2, 1, 0, 1, 10, 0]),
    "(10,0) .. controls (12,3) and (16,7) .. (20,11)",
  );
  assert.equal(
    tikzPath("M0 0Q3 6 6 0T12 0", IDENTITY),
    "(0,0) .. controls (2,4) and (4,4) .. (6,0) .. controls (8,-4) and (10,-4) .. (12,0)",
  );
});
test("axis-aligned ellipses and rotated circles use native radii, tilted ellipses use finite cubics", () => {
  const d = "M90 50A40 40 0 1 1 10 50A40 40 0 1 1 90 50Z";
  const e = tikzPath(d, [2, 0, 0, 1, 0, 0]);
  assert.equal(e, "(100,50) ellipse [x radius=60bp,y radius=30bp]");
  assert.equal(
    tikzPath(d, [0, 1, -1, 0, 100, 0]),
    "(50,50) circle [radius=30bp]",
  );
  const tilt = tikzPath(d, [1, 0.5, 0.25, 1, 0, 0]);
  assert.match(tilt, /controls/);
  assert.doesNotMatch(tilt, /NaN|Infinity/);
  const imported = parseTikz("\\draw " + e + ";").elements[0];
  near(worldBounds(imported).width, 160);
  near(worldBounds(imported).height, 80);
});
test("a tiny masked break is precise even on a 10,000 px line", () => {
  assert.deepEqual(
    brokenPath("M0 0L10000 0", { x: 5044, y: 0 }, 0.5, IDENTITY),
    ["(0,0) -- (5043.5,0)", "(5044.5,0) -- (10000,0)"],
  );
});
test("polar, relative + and ++ and orthogonal corners retain their actual turns", () => {
  const e = parseTikz(
    "\\draw[->] (0,0) -- ++(90:2) -- +(2,0) -| ++(3,1) |- (5,5);",
  ).elements[0];
  assert.equal(e.type, "arrow");
  const actual = lineVertices(e);
  const expected = [
    [0, 0],
    [0, 2],
    [2, 2],
    [3, 2],
    [3, 3],
    [3, 5],
    [5, 5],
  ];
  assert.equal(actual.length, expected.length);
  actual.forEach((p, i) => {
    near(p.x, expected[i][0] * TIKZ_CM);
    near(p.y, -expected[i][1] * TIKZ_CM);
  });
  assert.throws(
    () =>
      parseTikz(
        "\\begin{tikzpicture}[scale=0]\\draw (1,0)--(0,2);\\end{tikzpicture}",
      ),
    /scale/,
  );
});
