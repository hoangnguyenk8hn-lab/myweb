import {
  svgPathSegments,
  svgPathCommands,
  transformPoint,
  type Matrix,
  type PathCommand,
} from "./pathBounds";
import type { Point } from "./types";

type Arc = Extract<PathCommand, { op: "A" }>;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
export const numberText = (v: number) => String(+v.toFixed(4));
export const coord = ({ x, y }: Point) => `(${numberText(x)},${numberText(y)})`;
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

function ellipse(center: Point, u: Point, v: Point) {
  const rx = Math.hypot(u.x, v.x),
    ry = Math.hypot(u.y, v.y);
  // An arbitrary rotation of a circle is still a circle. For a tilted ellipse
  // the two rows aren't orthogonal and a native axis-aligned ellipse is wrong.
  if (Math.abs(u.x * u.y + v.x * v.y) > 1e-7 * rx * ry || !rx || !ry)
    return null;
  const width = numberText(rx * 0.75),
    height = numberText(ry * 0.75);
  return (
    coord(center) +
    (near(rx, ry)
      ? ` circle [radius=${width}bp]`
      : ` ellipse [x radius=${width}bp,y radius=${height}bp]`)
  );
}

function cubic(a: Point, b: Point, to: Point) {
  return `.. controls ${coord(a)} and ${coord(b)} .. ${coord(to)}`;
}

/** Approximate just the arc primitives (at most 45° per cubic). Transforming
 * the control points by the same basis preserves skewed, rotated ellipses. */
function arcCubics({ center, u, v, first, delta, to }: Arc) {
  const count = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 4)));
  const step = delta / count;
  const k = (4 / 3) * Math.tan(step / 4);
  const at = (angle: number, scale = 0) => {
    const x = Math.cos(angle) - scale * Math.sin(angle),
      y = Math.sin(angle) + scale * Math.cos(angle);
    return { x: center.x + u.x * x + v.x * y, y: center.y + u.y * x + v.y * y };
  };
  return Array.from({ length: count }, (_, index) => {
    const start = first + index * step,
      end = start + step;
    return cubic(at(start, k), at(end, -k), index + 1 === count ? to : at(end));
  }).join(" ");
}

/** Export true vertices and Bézier handles. No extra vertices are invented at
 * fixed pixel intervals, and move commands preserve disconnected contours. */
export function tikzPath(path: string, matrix: Matrix) {
  const commands = svgPathCommands(path, matrix);
  const [a, b, c, d, z] = commands;
  if (
    commands.length === 4 &&
    a.op === "M" &&
    b.op === "A" &&
    c.op === "A" &&
    d.op === "Z" &&
    distance(b.center, c.center) < 1e-6 &&
    distance(a.to, c.to) < 1e-6 &&
    distance(b.u, c.u) < 1e-6 &&
    distance(b.v, c.v) < 1e-6 &&
    near(Math.abs(b.delta + c.delta), 2 * Math.PI)
  ) {
    const radial = ellipse(b.center, b.u, b.v);
    if (radial) return radial;
  }
  if (
    commands.length === 5 &&
    a.op === "M" &&
    b.op === "L" &&
    c.op === "L" &&
    d.op === "L" &&
    z.op === "Z" &&
    near(a.to.y, b.to.y) &&
    near(b.to.x, c.to.x) &&
    near(c.to.y, d.to.y) &&
    near(d.to.x, a.to.x)
  )
    return `${coord(a.to)} rectangle ${coord(c.to)}`;
  return commands
    .map((cmd) => {
      switch (cmd.op) {
        case "M":
          return coord(cmd.to);
        case "L":
          return "-- " + coord(cmd.to);
        case "Z":
          return "-- cycle";
        case "C":
          return cubic(cmd.a, cmd.b, cmd.to);
        case "A":
          return arcCubics(cmd);
      }
    })
    .join(" ");
}

export function tikzPrimitive(node: SVGGeometryElement, m: DOMMatrix) {
  const attr = (name: string) => Number(node.getAttribute(name) ?? 0);
  const matrix: Matrix = [m.a, m.b, m.c, m.d, m.e, m.f];
  const point = (x: number, y: number) => transformPoint({ x, y }, matrix);
  const tag = node.localName;
  if (tag === "path") return tikzPath(node.getAttribute("d") ?? "", matrix);
  if (tag === "polygon" || tag === "polyline") {
    const list = (node as SVGPolylineElement).points;
    if (list.numberOfItems < 2) return "";
    const points = Array.from({ length: list.numberOfItems }, (_, i) =>
      coord(transformPoint(list.getItem(i), matrix)),
    );
    return points.join(" -- ") + (tag === "polygon" ? " -- cycle" : "");
  }
  if (tag === "line")
    return `${coord(point(attr("x1"), attr("y1")))} -- ${coord(point(attr("x2"), attr("y2")))}`;
  if (tag === "circle" || tag === "ellipse") {
    const x = attr("cx"),
      y = attr("cy"),
      rx = attr("r") || attr("rx"),
      ry = attr("r") || attr("ry");
    if (!rx || !ry) return "";
    const radial = ellipse(
      point(x, y),
      { x: m.a * rx, y: m.b * rx },
      { x: m.c * ry, y: m.d * ry },
    );
    return (
      radial ??
      tikzPath(
        `M${x + rx} ${y}A${rx} ${ry} 0 1 1 ${x - rx} ${y}A${rx} ${ry} 0 1 1 ${x + rx} ${y}Z`,
        matrix,
      )
    );
  }
  if (tag === "rect") {
    const x = attr("x"),
      y = attr("y"),
      w = attr("width"),
      h = attr("height");
    if (!w || !h) return "";
    const rx = Math.min(w / 2, attr("rx") || attr("ry")),
      ry = Math.min(h / 2, attr("ry") || attr("rx"));
    const turn = `A${rx} ${ry} 0 0 1 `;
    const path =
      !rx || !ry
        ? `M${x} ${y}h${w}v${h}H${x}Z`
        : `M${x + rx} ${y}H${x + w - rx}${turn}${x + w} ${y + ry}V${y + h - ry}${turn}${x + w - rx} ${y + h}H${x + rx}${turn}${x} ${y + h - ry}V${y + ry}${turn}${x + rx} ${y}Z`;
    return tikzPath(path, matrix);
  }
  return "";
}

/** Clip masked lines in the shape's own coordinates. Even a small gap in a
 * very long line has two precise ends. Only masked curves need subdivision. */
export function brokenPath(path: string, center: Point, r: number, m: Matrix) {
  const runs: Point[][] = [];
  function add(a: Point, b: Point) {
    if (distance(a, b) < 1e-9) return;
    const run = runs.at(-1);
    if (run && distance(a, run.at(-1)!) < 1e-7) run.push(b);
    else runs.push([a, b]);
  }
  for (const [a, b] of svgPathSegments(path)) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      length = Math.hypot(dx, dy);
    if (length < 1e-9) continue;
    const ux = dx / length,
      uy = dy / length;
    const x = center.x - a.x,
      y = center.y - a.y;
    const projection = x * ux + y * uy,
      perpendicular = x * uy - y * ux;
    const halfSquared = r * r - perpendicular * perpendicular;
    if (halfSquared <= 0) {
      add(a, b);
      continue;
    }
    const half = Math.sqrt(halfSquared);
    const lo = Math.max(0, projection - half),
      hi = Math.min(length, projection + half);
    if (hi <= lo) {
      add(a, b);
      continue;
    }
    if (lo > 0) add(a, { x: a.x + lo * ux, y: a.y + lo * uy });
    if (hi < length) add({ x: a.x + hi * ux, y: a.y + hi * uy }, b);
  }
  return runs.map((run) =>
    run.map((p) => coord(transformPoint(p, m))).join(" -- "),
  );
}
