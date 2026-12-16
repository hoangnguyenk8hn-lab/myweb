import { blankDocument, makeElement } from "./currentDocument";
import { drawElement, pointsBox } from "./sceneGeometry";
import type { DiagramDocument, DiagramElement, Point } from "./types";
import type { Draft } from "./drawingStore";

const ink = "#232b46";
const violet = "#6346df";
const teal = "#008d85";
const orange = "#e37721";

function sheet(): DiagramDocument {
  const doc = blankDocument();
  return {
    ...doc,
    width: 800,
    height: 600,
    grid: { ...doc.grid, pattern: "dots", size: 20 },
  };
}

function polygon(
  name: string,
  vertices: Point[],
  stroke: string,
  fill: string,
) {
  const e = makeElement("polyline", 0, 0);
  return {
    ...e,
    name,
    ...pointsBox(vertices),
    style: { ...e.style, stroke, fill, strokeWidth: 2.4 },
  };
}

function point(name: string, p: Point) {
  const e = makeElement("point", p.x, p.y);
  return {
    ...e,
    name: `Điểm ${name}`,
    pointSize: 1.18,
    style: { ...e.style, stroke: ink },
  };
}

function formula(
  text: string,
  x: number,
  y: number,
  size = 24,
  color = ink,
  width = size * 1.4,
) {
  const height = size * 1.35;
  const e = makeElement("text", x - width / 2, y - height / 2);
  return { ...e, text, width, height, fontSize: size, textColor: color };
}

function segment(
  a: Point,
  b: Point,
  color: string,
  name: string,
  dashed = false,
) {
  const e = makeElement("line", a.x, a.y, b.x - a.x, b.y - a.y);
  e.style = {
    ...e.style,
    stroke: color,
    strokeWidth: dashed ? 1.5 : 2.4,
    dash: dashed ? "dashed" : "solid",
  };
  return { ...e, name };
}

/** The three squares use the same endpoints as the triangle. Generate real
 * editable polygons so the sample needs no special rendering or image URL. */
export function pythagoras(): Draft {
  const doc = sheet();
  const a = { x: 300, y: 370 };
  const b = { x: 300, y: 226 };
  const c = { x: 492, y: 370 };
  const square = (
    start: Point,
    end: Point,
    side: string,
    color: string,
    fill: string,
  ) => {
    const dx = end.y - start.y,
      dy = start.x - end.x;
    const move = (p: Point) => ({ x: p.x + dx, y: p.y + dy });
    return [
      polygon(
        `Hình vuông cạnh ${side}`,
        [start, end, move(end), move(start)],
        color,
        fill,
      ),
      formula(
        `${side}^2`,
        (start.x + end.x + dx) / 2,
        (start.y + end.y + dy) / 2,
        34,
        color,
        62,
      ),
    ];
  };
  doc.elements = [
    ...square(a, b, "a", teal, "#ceefe9"),
    ...square(c, a, "b", orange, "#ffead0"),
    ...square(b, c, "c", violet, "#e1dcff"),
    polygon("Tam giác vuông ABC", [a, b, c], ink, "#ffffff"),
    segment(
      { x: a.x, y: a.y - 19 },
      { x: a.x + 19, y: a.y - 19 },
      ink,
      "Góc vuông",
    ),
    segment(
      { x: a.x + 19, y: a.y - 19 },
      { x: a.x + 19, y: a.y },
      ink,
      "Góc vuông",
    ),
    point("A", a),
    point("B", b),
    point("C", c),
    formula("A", a.x - 20, a.y + 21),
    formula("B", b.x - 18, b.y - 20),
    formula("C", c.x + 20, c.y + 21),
    formula("a", a.x + 17, (a.y + b.y) / 2 + 9, 22),
    formula("b", (a.x + c.x) / 2, a.y - 18, 22),
    formula("c", (b.x + c.x) / 2 - 13, (b.y + c.y) / 2 + 16, 22),
    {
      ...formula("a^2 + b^2 = c^2", 632, 486, 30, ink, 194),
      name: "Định lý Pythagore",
    },
  ];
  return { title: "Định lý Pythagore", document: doc };
}

function circumcircle(): Draft {
  const doc = sheet();
  const o = { x: 400, y: 300 },
    r = 220;
  const circle = drawElement(
    makeElement("shape:circle", 0, 0),
    { x: o.x - r, y: o.y - r },
    { x: o.x + r, y: o.y + r },
  );
  circle.name = "Đường tròn tâm O";
  circle.style = {
    ...circle.style,
    stroke: violet,
    strokeWidth: 2.2,
    fill: "#f5f3ff",
  };
  const vertices = [-112, 147, 27].map((angle) => {
    const rad = (angle * Math.PI) / 180;
    return { x: o.x + r * Math.cos(rad), y: o.y + r * Math.sin(rad) };
  });
  doc.elements = [
    circle,
    polygon("Tam giác ABC", vertices, teal, "#d3f3ed"),
    ...vertices.map((p, i) =>
      segment(o, p, violet, `Bán kính O${"ABC"[i]}`, true),
    ),
    point("O", o),
    formula("O", o.x + 20, o.y - 18),
    ...vertices.flatMap((p, i) => [
      point("ABC"[i], p),
      formula("ABC"[i], p.x + (p.x - o.x) * 0.13, p.y + (p.y - o.y) * 0.13),
    ]),
  ];
  return { title: "Đường tròn ngoại tiếp", document: doc };
}

function waves(): Draft {
  const doc = sheet();
  doc.grid.visible = false;
  const plot = makeElement("plot", 56, 75);
  plot.width = 688;
  plot.height = 450;
  plot.name = "Đồ thị lượng giác";
  plot.plot = {
    ...plot.plot!,
    expressions: ["sin(x)", "cos(x)"],
    xMin: -7,
    xMax: 7,
    yMin: -1.5,
    yMax: 1.5,
    grid: true,
  };
  doc.elements = [
    plot,
    formula("y=\\sin x", 284, 58, 27, violet, 145),
    formula("y=\\cos x", 516, 58, 27, teal, 145),
  ];
  return { title: "Hàm sin và cos", document: doc };
}

function mapping(): Draft {
  const doc = sheet();
  const label = (text: string, x: number, y: number) => {
    const e = formula(text, x, y, 32, ink, 118);
    e.height = 78;
    e.y = y - 39;
    e.textBorder = "rectangle";
    e.cornerRadius = 12;
    e.style = { ...e.style, fill: "#f0edff", stroke: violet, strokeWidth: 2 };
    return e;
  };
  const a = label("A", 215, 160),
    b = label("B", 585, 160),
    c = label("C", 215, 440),
    d = label("D", 585, 440);
  const connect = (from: DiagramElement, to: DiagramElement) => {
    const e = makeElement("arrow", 0, 0);
    return {
      ...e,
      fromId: from.id,
      toId: to.id,
      endMarkerSize: 1.5,
      style: { ...e.style, stroke: ink, strokeWidth: 2 },
    };
  };
  doc.elements = [
    connect(a, b),
    connect(a, c),
    connect(b, d),
    connect(c, d),
    a,
    b,
    c,
    d,
    formula("f", 400, 133),
    formula("g", 187, 300),
    formula("h", 613, 300),
    formula("k", 400, 413),
    formula("h\\circ f = k\\circ g", 400, 300, 27, teal, 182),
  ];
  return { title: "Sơ đồ giao hoán", document: doc };
}

export const TEMPLATES = [
  {
    id: "blank",
    title: "Trang trắng",
    build: () => ({ title: "Bản vẽ chưa đặt tên", document: sheet() }),
  },
  { id: "pythagoras", title: "Định lý Pythagore", build: pythagoras },
  { id: "circumcircle", title: "Đường tròn ngoại tiếp", build: circumcircle },
  { id: "waves", title: "Hàm sin và cos", build: waves },
  { id: "mapping", title: "Sơ đồ giao hoán", build: mapping },
] as const;
