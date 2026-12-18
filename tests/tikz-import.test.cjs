const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register-ts.cjs");
const {
  parseTikz,
  placeTikz,
  MAX_TIKZ_CHARS,
} = require("../app/diagram/tikzImport.ts");
const {
  blankDocument,
  makeElement,
} = require("../app/diagram/currentDocument.ts");
const {
  validDocument,
  loadDocument,
} = require("../app/diagram/currentExporters.ts");
const {
  absolutePoints,
  worldBounds,
  movePolygonPoint,
  lineVertices,
} = require("../app/diagram/sceneGeometry.ts");
const { historyReducer } = require("../app/diagram/currentHistory.ts");
const near = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, actual + " vs " + expected);

test("TikZ polygon has directly draggable vertices, orientation, and separately editable labels", () => {
  const cm = 96 / 2.54;
  const { elements } = parseTikz(
    [
      "\\coordinate (C) at (1,2);",
      "\\draw[red, thick, fill=blue!20] (0,0) node[below] {$A$} -- (3,0) -- (C) -- cycle;",
      "\\node[above] at (C) {$C_{1}$};",
    ].join("\n"),
  );
  const [shape, a, c] = elements;
  assert.equal(shape.type, "polyline");
  assert.equal(shape.style.fill, "#ccccff");
  assert.equal(shape.style.stroke, "#ff0000");
  const vertices = absolutePoints(shape);
  near(vertices[2].x, cm);
  near(vertices[2].y, -2 * cm);
  const moved = movePolygonPoint(shape, 2, { x: cm, y: -3 * cm });
  near(absolutePoints(moved)[2].y, -3 * cm);
  assert.deepEqual(absolutePoints(moved)[0], vertices[0]);
  assert.equal(a.type, "text");
  assert.equal(c.text, "C_{1}");
  assert.ok(c.y + c.height < vertices[2].y);
});

test("centimeters, physical units, picture scaling, Bézier controls and arrow styles", () => {
  const {
    elements: [rect, circle, ellipse, curve, line],
  } = parseTikz(
    [
      "\\begin{tikzpicture}[scale=2]",
      "\\draw (2,1) rectangle (0,0);",
      "\\fill[red] (0,0) circle (2mm);",
      "\\draw (1,1) ellipse[x radius=1cm,y radius=.5cm];",
      "\\draw[<->,dashed] (1,1) .. controls (2,2) and (3,0) .. (3,1);",
      "\\draw[->] (2,0) -- (0,0) -- (-1,1);",
      "\\end{tikzpicture}",
    ].join("\n"),
  );
  near(worldBounds(rect).width, (4 * 96) / 2.54);
  near(worldBounds(circle).width, (0.8 * 96) / 2.54);
  near(worldBounds(ellipse).height, (2 * 96) / 2.54);
  near(curve.control1.y, (-2 * 96) / 2.54);
  assert.equal(curve.endHead, "open");
  assert.equal(curve.startHead, "open");
  assert.equal(curve.style.dash, "dashed");
  assert.equal(lineVertices(line).length, 3);
});

test("exported LaTeX wrapper, style options containing commas/semicolons and mixed units", () => {
  const { elements } = parseTikz(
    [
      "\\documentclass{standalone}",
      "\\begin{document}",
      "\\begin{tikzpicture}[x=0.75pt,y=-0.75pt,line cap=round,line join=round]",
      "\\path[use as bounding box] (0,0) rectangle (700,400);",
      "\\clip (0,0) rectangle (700,400);",
      "\\path[draw={rgb,255:red,10;green,20;blue,30},fill=none,line width=1pt,draw opacity=0.5,even odd rule] (10,10) -- (20,30);",
      "\\node[inner sep=0pt,align=center,text=black,rotate=0,opacity=1,font=\\fontsize{12}{14.4}\\selectfont] at (50,50) {$\\frac{1}{2}$};",
      "\\end{tikzpicture}",
      "\\end{document}",
    ].join("\n"),
  );
  assert.equal(elements.length, 2);
  assert.equal(elements[0].style.stroke, "#0a141e80");
  assert.ok(elements[0].height > 0);
  assert.equal(elements[1].text, "\\frac{1}{2}");
});

test("unsupported commands, partial paths, unknown names, unsupported styles and budgets fail explicitly", () => {
  for (const [code, pattern] of [
    [
      "\\draw (0,0) -- (1,1);\n\\foreach \\i in {1,2} {};",
      /Line 2 .*Unsupported command/,
    ],
    ["\\draw (Q) -- (0,0);", /Unknown coordinate/],
    ["\\draw[rotate=20] (0,0) -- (1,0);", /Unsupported style/],
    ["\\draw (0,0) -- (2,1) arc(10:20);", /Expected/],
    ["%%% no objects", /no visible/],
    ["\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);", /Missing/],
    ["\\draw (0,0) -- (999cm,0);", /too large/],
    ["x".repeat(MAX_TIKZ_CHARS + 1), /256 KiB/],
    ["\\draw (0,0) -- (2,2)", /Expected/],
  ])
    assert.throws(() => parseTikz(code), pattern);
});

test("a single import appends, fits, survives a JSON round trip and undoes as one edit", async () => {
  const doc = blankDocument();
  doc.elements.push(makeElement("point", 23, 45));
  const source =
    "\\draw (0,0) -- (23,2);\n\\node at (0,0) {50\\% ; done}; % comment";
  const picture = parseTikz(source);
  const next = placeTikz(doc, picture);
  assert.equal(doc.elements.length, 1);
  assert.equal(next.elements[0], doc.elements[0]);
  assert.equal(next.elements[2].text, "50% ; done");
  assert.ok(next.width > doc.width);
  assert.equal(validDocument(next), true);
  assert.deepEqual(
    (await loadDocument(JSON.parse(JSON.stringify(next)))).elements,
    next.elements.map((e) => JSON.parse(JSON.stringify(e))),
  );
  const state = historyReducer(
    { present: doc, past: [], future: [], gesture: null },
    { type: "commit", next },
  );
  assert.equal(historyReducer(state, { type: "undo" }).present, doc);
  assert.notEqual(parseTikz(source).elements[0].id, picture.elements[0].id);
});

test("TikZ resolves local packages, xcolor values, nested styles and macro arguments without cross-import state", () => {
  const libs = [
    {
      name: "pens.sty",
      source: String.raw`\ProvidesPackage{pens}
\RequirePackage{palette}
\tikzstyle{base}=[draw=Sea,thick]
\tikzset{
  tinted/.style={base,fill=#1!25},
  tinted/.append style={dotted},
  tinted/.default=Sea
}
\newcommand{\boxAt}[2][tinted]{\draw[#1] (#2) rectangle (2,1);}`,
    },
    {
      name: "palette.sty",
      source: String.raw`\definecolor{Teal}{RGB}{0,128,64}
\colorlet{Sea}{Teal!50!black}`,
    },
  ];
  const code = String.raw`\usepackage{pens}
\begin{tikzpicture}
  \boxAt{0,0}
  \boxAt[tinted=red]{1,0}
\end{tikzpicture}`;
  const {
    elements: [a, b],
  } = parseTikz(code, libs);
  assert.equal(a.style.stroke, "#004020");
  assert.equal(a.style.fill, "#bfcfc7");
  assert.equal(a.style.dash, "dotted");
  assert.equal(b.style.fill, "#ffbfbf");
  assert.throws(() => parseTikz(code), /Unsupported command/);
  assert.throws(
    () => parseTikz("\\draw[base] (0,0)--(1,1);"),
    /Unsupported style/,
  );
});

test("TikZ imports individual wrapped pictures with page options, scale compensation and optional label positioning", () => {
  const { pictureLines } = require("../app/diagram/tikzSource.ts");
  const files = [
    {
      name: "sheet.sty",
      source: String.raw`
\newif\ifpocket
\DeclareOption{pocket}{\pockettrue}
\DeclareOption{large}{\pocketfalse}
\ExecuteOptions{pocket}
\ProcessOptions*
\definecolor{Ocean}{HTML}{123456}
\ifpocket
  \def\ratio{.5}
\else
  \def\ratio{1}
\fi
\newcommand{\unitpt}[1]{\fpeval{round(#1/\ratio,5)}pt}
\tikzset{axis/.style={draw=Ocean,line width=\unitpt{.8}},
 hint/.style={axis,dash pattern/.expanded=on 2pt off 1pt}}
\NewDocumentEnvironment{plate}{O{}}{\begin{tikzpicture}[#1]}{\end{tikzpicture}\scalebox{\ratio}{\usebox{\sample}}}
\newcommand{\dotAt}[3][]{%
  \fill[Ocean] (#2) circle[radius=\unitpt{1.25}];
  \node[anchor=west,#1] at (#2) {$#3$};}`,
    },
  ];
  const source = String.raw`\usepackage{sheet}
\begin{plate}
\coordinate (P) at (0,0);
\draw[hint] (P)--(2,0) node[midway,above] {$s$};
\dotAt[text=Ocean]{P}{P}
\end{plate}
\begin{plate}[scale=2]
\draw[axis] (0,0)--(1,1);
\end{plate}`;
  assert.deepEqual(pictureLines(source, files), [2, 7]);
  const [edge, mid, dot, label] = parseTikz(source, files, 0).elements;
  assert.equal(edge.style.dash, "dashed");
  near(edge.style.strokeWidth, (0.8 * 96) / 72.27);
  near(edge.width, 96 / 2.54);
  near(mid.x + mid.width / 2, edge.width / 2);
  near(worldBounds(dot).width, (2.5 * 96) / 72.27);
  assert.ok(label.x > 0);
  assert.equal(label.textColor, "#123456");
  const large = parseTikz(
    source.replace("{sheet}", "[large]{sheet}"),
    files,
    1,
  );
  near(large.elements[0].width, (2 * 96) / 2.54);
  assert.equal(validDocument(placeTikz(blankDocument(), large)), true);
});

test("TikZ multiple subpaths and elliptical arcs preserve endpoint positions and tangent controls", () => {
  const code = String.raw`\draw[blue] (0,0) ellipse (2 and 1) (-2,0)--(-2,-2) arc(180:360:2 and 1)--(2,0);
\draw[dashed] (2,-2) arc[start angle=0,end angle=180,x radius=2,y radius=1];`;
  const { elements } = parseTikz(code);
  assert.deepEqual(
    elements.map((e) => e.type),
    ["shape", "line", "curve", "curve", "line", "curve", "curve"],
  );
  const cm = 96 / 2.54;
  near(elements[2].control1.x, 0);
  near(elements[3].x, 0);
  near(elements[3].y, 3 * cm);
  near(elements[4].x, 2 * cm);
  near(elements[4].y, 2 * cm);
  near(elements[6].y, cm);
  assert.equal(elements[5].style.dash, "dashed");
  assert.equal(
    validDocument(placeTikz(blankDocument(), parseTikz(code))),
    true,
  );
});

test("TikZ coordinate calculations, inline labels, finite point lists and picture styles work together", () => {
  const {
    elements: [line, label, a, b],
  } = parseTikz(String.raw`\begin{tikzpicture}[every node/.style={text=blue}]
\foreach \p/\x in {A/0,B/4} {\coordinate (\p) at (\x,0);}
\draw[->] (A) -- node[above] {$x$} ($(A)!.5!(B)+(0,1)$);
\foreach \p in {A,B} \node[below] at (\p) {$\p$};
\end{tikzpicture}`);
  near(line.width, (2 * 96) / 2.54);
  near(line.height, -96 / 2.54);
  near(label.x + label.width / 2, line.width / 2);
  assert.deepEqual([a.text, b.text], ["A", "B"]);
  assert.equal(b.textColor, "#0000ff");
});

test("TikZ does not execute external inputs, expand cycles or silently accept a partial drawing", () => {
  const file = (source) => [{ name: "test.sty", source }];
  const code = "\\draw[pen] (0,0)--(1,1);";
  assert.throws(
    () =>
      parseTikz(
        code,
        file(String.raw`\tikzset{pen/.style={loop},loop/.style={pen}}`),
      ),
    /Recursive style/,
  );
  assert.throws(
    () => parseTikz("\\loop", file(String.raw`\def\loop{\loop}`)),
    /Recursive macro/,
  );
  assert.throws(
    () => parseTikz(code, file(String.raw`\definecolor{Bad}{HTML}{xyz}`)),
    /test.sty · Line 1/,
  );
  assert.throws(
    () => parseTikz(code, file("\\input{missing.sty}")),
    /Missing style file/,
  );
  assert.throws(
    () => parseTikz("\\draw (0,0)--(1,0);\\write18{test}"),
    /Unsupported command/,
  );
  assert.throws(
    () => parseTikz(code, file("a".repeat(2 * 1024 * 1024 + 1))),
    /Too many style files/,
  );
  const defs = [..."abcdefghijklmno"]
    .map(
      (letter, i, s) =>
        "\\def\\" +
        letter +
        "{" +
        (i ? "\\" + s[i - 1] + " " : "abc").repeat(4) +
        "}",
    )
    .join("\n");
  assert.throws(() => parseTikz("\\o", file(defs)), /Too many expanded/);
});
