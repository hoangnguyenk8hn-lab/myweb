import { renderMathSvg } from "./mathSvg";
import { makeElement } from "./currentDocument";
import { MAX_ELEMENTS, MAX_PATH_POINTS } from "./documentIO";
import { boxCorners, pointBounds, type Bounds } from "./pathBounds";
import { drawElement, pointsBox, worldBounds } from "./sceneGeometry";
import {
  length,
  pathStyle,
  readColor,
  splitOption,
  TIKZ_CM,
} from "./tikzStyle";
import type { DiagramDocument, DiagramElement, Point } from "./types";
import { Reader, TikzContext, type TikzFile } from "./tikzSource";

export const MAX_TIKZ_CHARS = 256 * 1024;

const namePattern = /^[A-Za-z][\w:-]*$/;
function nodeAt(
  r: Reader,
  at: Point,
  options: string[],
  context: TikzContext,
  printScale: number,
  from: Point = at,
) {
  const body = r.group("{", "}");
  if (body.length > 12000) throw new Error("The label is too long.");
  const isMath = /^\$[\s\S]*\$$/.test(body);
  const e = makeElement(isMath ? "text" : "plain-text", at.x, at.y);
  e.text = isMath
    ? body.slice(1, -1)
    : body.replace(/\\([%$#&_{}])/g, "$1").replace(/\\\\/g, "\n");
  let horizontal = 0,
    vertical = 0;
  let inner = 0,
    outer = 2,
    dist = 0,
    dx = 0,
    dy = 0,
    width = 0,
    height = 0,
    pos = 1;
  const dimension = (s: string) => length(s, 96 / 72.27) * printScale;
  let textColor: string | undefined;
  const styles: string[] = [];
  for (const option of options) {
    const [key, value] = splitOption(option);
    if (/^(above|below)( left| right)?$|^(left|right)$/.test(key)) {
      if (value) dist = dimension(value);
      horizontal = key.includes("left") ? -1 : key.includes("right") ? 1 : 0;
      vertical = key.includes("above") ? -1 : key.includes("below") ? 1 : 0;
    } else if (
      key === "anchor" &&
      /^(?:(north|south)( (east|west))?|east|west|center|base)$/.test(value)
    ) {
      horizontal = value.includes("east") ? -1 : value.includes("west") ? 1 : 0;
      vertical = value.includes("north") ? 1 : value.includes("south") ? -1 : 0;
    } else if (key === "inner sep") inner = dimension(value);
    else if (key === "outer sep") outer = dimension(value);
    else if (key === "minimum width") width = dimension(value);
    else if (key === "minimum height") height = dimension(value);
    else if (key === "minimum size") width = height = dimension(value);
    else if (key === "xshift") dx += dimension(value);
    else if (key === "yshift") dy -= dimension(value);
    else if (key === "rounded corners")
      e.cornerRadius = dimension(value || "4pt");
    else if (key === "midway") pos = 0.5;
    else if (key === "near start") pos = 0.25;
    else if (key === "near end") pos = 0.75;
    else if (key === "pos" && Number(value) >= 0 && Number(value) <= 1)
      pos = Number(value);
    else if (key === "text") textColor = readColor(value, context.colors);
    else if (key === "rotate" && /^[-+]?\d+(\.\d+)?$/.test(value))
      e.rotation = -Number(value);
    else if (key === "font") {
      const font =
        /^\\fontsize\{([\d.]+)(?:pt)?\}\{[\d.]+(?:pt)?\}\\selectfont(\\bfseries)?(\\itshape)?$/.exec(
          value,
        );
      if (font) {
        e.fontSize = length(font[1] + "pt", 1);
        e.bold = !!font[2];
        e.italic = !!font[3];
      } else {
        const sizes = new Map(
          Object.entries({
            tiny: 7,
            scriptsize: 9,
            footnotesize: 11,
            small: 13,
            normalsize: 16,
            large: 19,
            Large: 23,
            LARGE: 27,
            huge: 31,
            Huge: 36,
          }),
        );
        for (const token of value
          .split("\\")
          .map((s) => s.trim())
          .filter(Boolean)) {
          if (sizes.has(token)) e.fontSize = sizes.get(token);
          else if (token === "bfseries") e.bold = true;
          else if (token === "itshape") e.italic = true;
          else if (token === "sffamily") e.fontFamily = "Arial";
          else throw new Error("Unsupported node font.");
        }
      }
    } else if (option === "align=center") continue;
    else if (key === "circle" || key === "rectangle" || key === "ellipse")
      e.textBorder = key;
    else styles.push(option);
  }
  const paint = pathStyle("node", styles, context.colors);
  paint.style.strokeWidth *= printScale;
  e.style = paint.style;
  e.textColor = textColor ?? paint.color;
  if (e.style.stroke !== "transparent" && e.textBorder === "none")
    e.textBorder = "rectangle";
  const size = (e.fontSize ?? 17) * printScale;
  if (size <= 0 || size > 512) throw new Error("Unsupported node font.");
  e.fontSize = size;
  if (isMath) {
    const [, , width, height] = renderMathSvg(e.text).box;
    e.width = Math.max(size / 2, (width * size) / 1000) + 4;
    e.height = Math.max(size, (height * size) / 1000) + 4;
  } else {
    const lines = e.text.split("\n");
    e.width = Math.max(
      size,
      Math.max(...lines.map((line) => line.length)) * size * 0.58 + 6,
    );
    e.height = (lines.length * 1.2 + 0.2) * size;
  }
  e.width = Math.max(width, e.width + 2 * inner, 1);
  e.height = Math.max(height, e.height + 2 * inner, 1);
  if (e.textBorder === "circle")
    e.width = e.height = Math.max(e.width, e.height);
  e.x +=
    dx +
    (from.x - at.x) * (1 - pos) +
    horizontal * (e.width / 2 + outer + dist) -
    e.width / 2;
  e.y +=
    dy +
    (from.y - at.y) * (1 - pos) +
    vertical * (e.height / 2 + outer + dist) -
    e.height / 2;
  return e;
}

// Approximate each sweep of at most 90 degrees by a cubic with exact
// endpoints and endpoint tangents. Each piece retains editable handles.
function arcSegments(
  r: Reader,
  start: Point,
  ux: number,
  uy: number,
  sx: number,
  sy: number,
) {
  let from: string, to: string, rx: string, ry: string;
  const options = r.options();
  if (options.length) {
    const args = new Map(
      options.map((o) => splitOption(o) as [string, string]),
    );
    if (
      options.some(
        (o) =>
          ![
            "start angle",
            "end angle",
            "delta angle",
            "radius",
            "x radius",
            "y radius",
          ].includes(splitOption(o)[0]),
      )
    )
      throw new Error("Expected arc angles and radii.");
    from = args.get("start angle") ?? "0";
    to =
      args.get("end angle") ??
      String(Number(from) + Number(args.get("delta angle")));
    rx = args.get("x radius") ?? args.get("radius") ?? "";
    ry = args.get("y radius") ?? args.get("radius") ?? "";
  } else {
    const parts = r.group("(", ")").trim().split(":");
    if (parts.length !== 3) throw new Error("Expected arc angles and radii.");
    from = parts[0];
    to = parts[1];
    const radii = parts[2].split(/\s+and\s+/);
    if (radii.length > 2) throw new Error("Expected one or two radii.");
    rx = radii[0];
    ry = radii[1] ?? rx;
  }
  const a = (Number(from) * Math.PI) / 180,
    delta = ((Number(to) - Number(from)) * Math.PI) / 180;
  const count = Math.ceil(Math.abs(delta) / (Math.PI / 2));
  if (
    !from.trim() ||
    !to.trim() ||
    !Number.isFinite(a) ||
    !(count >= 1 && count <= 16)
  )
    throw new Error("Expected arc angles and radii.");
  const step = delta / count,
    k = (4 / 3) * Math.tan(step / 4);
  const x = length(rx, Math.abs(ux)) * sx * Math.sign(ux),
    y = -length(ry, Math.abs(uy)) * sy * Math.sign(uy);
  if (!x || !y) throw new Error("Radii must be positive.");
  const cx = start.x - x * Math.cos(a),
    cy = start.y - y * Math.sin(a);
  const segments: DiagramElement[] = [];
  let p = start;
  for (let i = 0; i < count; i++) {
    const t = a + i * step,
      u = t + step;
    const end = { x: cx + x * Math.cos(u), y: cy + y * Math.sin(u) };
    const curve = drawElement(makeElement("curve", 0, 0), p, end);
    curve.control1 = { x: -k * x * Math.sin(t), y: k * y * Math.cos(t) };
    curve.control2 = {
      x: end.x - p.x + k * x * Math.sin(u),
      y: end.y - p.y - k * y * Math.cos(u),
    };
    segments.push(curve);
    p = end;
  }
  return { segments, end: p };
}

function linePath(points: Point[], closed = false) {
  return closed || points.length > 2
    ? {
        ...makeElement(closed ? "polyline" : "line", 0, 0),
        ...pointsBox(points),
      }
    : drawElement(makeElement("line", 0, 0), points[0], points[1]);
}

export function parseTikz(
  source: string,
  files: TikzFile[] = [],
  index?: number,
) {
  if (source.length > MAX_TIKZ_CHARS)
    throw new Error("The source exceeds 256 KiB.");
  const context = new TikzContext();
  const {
    input,
    scale: printScale,
    font,
  } = context.prepare(source, files, index);
  const begin = "\\begin{tikzpicture}",
    end = "\\end{tikzpicture}";
  const start = input.indexOf(begin),
    wrapped = start >= 0;
  if (wrapped && input.indexOf(begin, start + begin.length) !== -1)
    throw new Error("Import one tikzpicture at a time.");
  const r = new Reader(input);
  const elements: DiagramElement[] = [],
    names = new Map<string, Point>();
  let xUnit = TIKZ_CM,
    yUnit = TIKZ_CM,
    scale = printScale,
    xScale = 1,
    yScale = 1,
    totalPoints = 0;
  const globalStyle: string[] = [];
  const nodeStyle = (options: string[]) => [
    ...(font ? ["font=" + font] : []),
    ...globalStyle.filter(
      (o) =>
        !o.startsWith("line cap=") &&
        !o.startsWith("line join=") &&
        !o.startsWith(">="),
    ),
    ...context.options(options, "every node"),
  ];
  let clip: Bounds | undefined;
  function resolvePoint(spec: string, depth = 0): Point {
    if (depth > 8) throw new Error("Too many nested coordinates.");
    if (++totalPoints > 30000)
      throw new Error("This picture contains too many coordinates.");
    const named = names.get(spec);
    if (named) return { ...named };
    const project = /^([\w:]+)\s*([|-][|-])\s*([\w:]+)$/.exec(spec);
    if (project && ["|-", "-|"].includes(project[2])) {
      const a = resolvePoint(project[1], depth + 1),
        b = resolvePoint(project[3], depth + 1);
      return project[2] === "|-" ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
    }
    if (spec.startsWith("$") && spec.endsWith("$")) {
      const expr = new Reader(spec.slice(1, -1));
      const term = () => resolvePoint(expr.group("(", ")").trim(), depth + 1);
      let a = term();
      while (true) {
        expr.skip();
        if (expr.pos === expr.source.length) return a;
        if (expr.take("!")) {
          const ratio = expr.match(/^[+-]?(?:\d+\.?\d*|\.\d+)/)?.[0];
          if (!ratio || Math.abs(Number(ratio)) > 10000)
            throw new Error("Invalid coordinate ratio.");
          expr.expect("!");
          const b = term();
          a = {
            x: a.x + (b.x - a.x) * Number(ratio),
            y: a.y + (b.y - a.y) * Number(ratio),
          };
        } else {
          const sign = expr.take("+") ? 1 : expr.take("-") ? -1 : 0;
          if (!sign) throw new Error("Invalid coordinate expression.");
          const b = term();
          a = { x: a.x + b.x * sign, y: a.y + b.y * sign };
        }
        if (!Number.isFinite(a.x) || !Number.isFinite(a.y))
          throw new Error("Invalid coordinate expression.");
      }
    }
    // TikZ polar coordinates use mathematical angles. Flip the vertical
    // component only once and preserve explicit dimensions on each axis.
    const polar = /^([-+]?(?:\d+\.?\d*|\.\d+))\s*:\s*(.+)$/.exec(spec);
    if (polar) {
      const radians = (Number(polar[1]) * Math.PI) / 180;
      const radii = polar[2].split(/\s+and\s+/);
      if (!Number.isFinite(radians) || radii.length > 2)
        throw new Error("Invalid polar coordinate.");
      const rx = length(radii[0], xUnit) * scale * xScale;
      const ry = length(radii[1] ?? radii[0], yUnit) * scale * yScale;
      return { x: rx * Math.cos(radians), y: -ry * Math.sin(radians) };
    }
    if (namePattern.test(spec))
      throw new Error("Unknown coordinate “" + spec + "”.");
    const xy = spec.split(",");
    if (xy.length !== 2)
      throw new Error("Expected a named point or Cartesian (x,y) coordinate.");
    return {
      x: length(xy[0], xUnit) * scale * xScale,
      y: -length(xy[1], yUnit) * scale * yScale,
    };
  }
  const coordinate = () => resolvePoint(r.group("(", ")").trim());
  const add = (element: DiagramElement) => {
    if (elements.length >= MAX_ELEMENTS)
      throw new Error("A drawing can contain up to 1,500 objects.");
    if (clip) {
      const b = worldBounds(element),
        tolerance = 0.05;
      if (
        b.x < clip.x - tolerance ||
        b.y < clip.y - tolerance ||
        b.x + b.width > clip.x + clip.width + tolerance ||
        b.y + b.height > clip.y + clip.height + tolerance
      )
        throw new Error(
          "This path needs clipping. Import the unclipped geometry separately.",
        );
    }
    elements.push(element);
  };
  function path(command: string, options: string[]) {
    const startPoint = coordinate();
    if (
      command === "clip" ||
      (command === "path" && options.includes("use as bounding box"))
    ) {
      if (options.some((o) => o !== "use as bounding box"))
        throw new Error("Unsupported bounding box or clipping options.");
      r.expect("rectangle");
      const bounds = pointBounds([startPoint, coordinate()]);
      if (command === "clip") {
        if (clip) throw new Error("Multiple clips are not supported.");
        clip = bounds;
      }
      return;
    }
    const paint = pathStyle(
      command,
      [...globalStyle.filter((o) => !o.startsWith("font=")), ...options],
      context.colors,
    );
    paint.style.strokeWidth *= printScale;
    let last = startPoint,
      previous = startPoint,
      e: DiagramElement;
    const labels: DiagramElement[] = [],
      pieces: DiagramElement[] = [];
    const readLabels = () => {
      while (r.match(/^node\b/)) {
        if (labels.length + elements.length >= MAX_ELEMENTS)
          throw new Error("Too many labels.");
        labels.push(
          nodeAt(
            r,
            last,
            nodeStyle(r.options()),
            context,
            printScale,
            previous,
          ),
        );
      }
    };
    readLabels();
    const radial = r.match(/^(circle|ellipse)\b/);
    if (radial) {
      let radii: string[];
      const opts = r.options();
      if (opts.length) {
        const props = new Map(
          opts.map((o) => splitOption(o) as [string, string]),
        );
        if (opts.length === 1 && props.has("radius"))
          radii = [props.get("radius")!];
        else if (
          opts.length === 2 &&
          props.has("x radius") &&
          props.has("y radius")
        )
          radii = [props.get("x radius")!, props.get("y radius")!];
        else throw new Error("Expected radius or x radius and y radius.");
      } else
        radii = r
          .group("(", ")")
          .trim()
          .split(/\s+and\s+/);
      if (radii.length > 2) throw new Error("Expected one or two radii.");
      const rx = length(radii[0], Math.abs(xUnit)) * Math.abs(scale * xScale);
      const ry =
        length(radii[1] ?? radii[0], Math.abs(yUnit)) *
        Math.abs(scale * yScale);
      if (rx <= 0 || ry <= 0) throw new Error("Radii must be positive.");
      e = drawElement(
        makeElement(rx === ry ? "shape:circle" : "shape:ellipse", 0, 0),
        { x: last.x - rx, y: last.y - ry },
        { x: last.x + rx, y: last.y + ry },
      );
    } else if (r.take("rectangle")) {
      last = coordinate();
      e = drawElement(makeElement("shape:rectangle", 0, 0), startPoint, last);
    } else if (r.take("..")) {
      r.expect("controls");
      const c1 = coordinate(),
        c2 = r.take("and") ? coordinate() : c1;
      r.expect("..");
      last = coordinate();
      e = drawElement(makeElement("curve", 0, 0), startPoint, last);
      e.control1 = { x: c1.x - e.x, y: c1.y - e.y };
      e.control2 = { x: c2.x - e.x, y: c2.y - e.y };
      if (paint.style.fill !== "transparent")
        throw new Error("Filled Bézier paths are not supported.");
    } else {
      const points = [startPoint];
      let closed = false;
      let origin = startPoint;
      while (true) {
        if (r.match(/^arc\b/)) {
          if (paint.style.fill !== "transparent")
            throw new Error("Filled Bézier paths are not supported.");
          if (points.length > 1) pieces.push(linePath(points));
          const arc = arcSegments(
            r,
            last,
            xUnit,
            yUnit,
            scale * xScale,
            scale * yScale,
          );
          previous = last;
          last = origin = arc.end;
          points.splice(0, points.length, last);
          pieces.push(...arc.segments);
          if (pieces.length > MAX_ELEMENTS)
            throw new Error("Too many arc segments.");
          readLabels();
          continue;
        }
        const join = r.match(/^(--|\|-|-\|)/)?.[0];
        if (!join) break;
        if (join === "--" && r.take("cycle")) {
          closed = true;
          break;
        }
        // A node between the connector and its destination defaults to
        // halfway along the segment. Keep the text as a separate object.
        const inline: { options: string[]; body: string }[] = [];
        while (join === "--" && r.match(/^node\b/)) {
          inline.push({
            options: nodeStyle(r.options()),
            body: r.group("{", "}"),
          });
          if (inline.length > MAX_ELEMENTS) throw new Error("Too many labels.");
        }
        const relative = r.match(/^\+\+?/)?.[0];
        const p = coordinate();
        const next = relative ? { x: origin.x + p.x, y: origin.y + p.y } : p;
        if (relative !== "+") origin = next;
        if (join !== "--") {
          const corner =
            join === "-|" ? { x: next.x, y: last.y } : { x: last.x, y: next.y };
          if (last.x !== next.x && last.y !== next.y) points.push(corner);
        }
        previous = last;
        last = next;
        for (const item of inline) {
          if (labels.length + elements.length >= MAX_ELEMENTS)
            throw new Error("Too many labels.");
          labels.push(
            nodeAt(
              new Reader("{" + item.body + "}"),
              last,
              ["midway", ...item.options],
              context,
              printScale,
              previous,
            ),
          );
        }
        points.push(last);
        readLabels();
        if (points.length > MAX_PATH_POINTS)
          throw new Error("A path can contain up to 5,000 vertices.");
      }
      if (points.length < 2 && !pieces.length)
        throw new Error(
          "Expected a line, polygon, Bézier, rectangle, circle or ellipse.",
        );
      if (!closed && paint.style.fill !== "transparent") {
        if (paint.style.stroke !== "transparent")
          throw new Error(
            "Add -- cycle to import a filled and outlined polygon.",
          );
        closed = true;
      }
      if (
        closed &&
        points.length > 2 &&
        last.x === startPoint.x &&
        last.y === startPoint.y
      )
        points.pop();
      if (closed && pieces.length)
        throw new Error("Closed Bézier paths are not supported.");
      e = points.length < 2 ? pieces.pop()! : linePath(points, closed);
    }
    pieces.push(e);
    pieces.forEach((piece, i) => {
      const startHead = i === 0 ? paint.startHead : "none",
        endHead = i === pieces.length - 1 ? paint.endHead : "none";
      if (startHead !== "none" || endHead !== "none") {
        if (!["curve", "line"].includes(piece.type))
          throw new Error(
            "Arrowheads are supported on open lines and Bézier curves.",
          );
        piece.type = piece.type === "curve" ? "curved-arrow" : "arrow";
      }
      piece.style = { ...paint.style };
      piece.startHead = startHead;
      piece.endHead = endHead;
      if (
        paint.style.stroke !== "transparent" ||
        paint.style.fill !== "transparent"
      )
        add(piece);
    });
    readLabels();
    labels.forEach(add);
  }
  try {
    if (wrapped) {
      r.pos = start + begin.length;
      for (const option of context.options(r.options(), "every picture")) {
        const [key, value] = splitOption(option);
        if (key === "x" || key === "y") {
          const unit = length(value, TIKZ_CM);
          if (key === "x") xUnit = unit;
          else yUnit = unit;
        } else if (key === "scale" && /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(value))
          scale *= Number(value);
        else if (
          (key === "xscale" || key === "yscale") &&
          /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(value)
        ) {
          if (key === "xscale") xScale *= Number(value);
          else yScale *= Number(value);
        } else {
          globalStyle.push(option);
          if (globalStyle.length > 256)
            throw new Error("Too many global styles.");
        }
        if (
          ![xUnit, yUnit, scale, xScale, yScale].every(
            (v) => Number.isFinite(v) && v !== 0 && Math.abs(v) <= 1e5,
          )
        )
          throw new Error("Invalid picture scale.");
      }
    }
    while (true) {
      r.skip();
      if (wrapped && r.take(end)) break;
      if (r.pos >= input.length) {
        if (wrapped) throw new Error("Missing " + end + ".");
        break;
      }
      const command = r.match(/^\\([A-Za-z]+)/)?.[1];
      if (command === "coordinate") {
        const name = r.group("(", ")").trim();
        if (!namePattern.test(name))
          throw new Error("Invalid coordinate name.");
        r.expect("at");
        names.set(name, coordinate());
      } else if (command === "node") {
        const options = r.options();
        r.skip();
        const name =
          input[r.pos] === "(" ? r.group("(", ")").trim() : undefined;
        r.expect("at");
        const at = coordinate();
        if (name) {
          if (!namePattern.test(name)) throw new Error("Invalid node name.");
          names.set(name, at);
        }
        add(nodeAt(r, at, nodeStyle(options), context, printScale));
      } else if (
        command &&
        ["draw", "fill", "filldraw", "path", "clip"].includes(command)
      ) {
        const options = context.options(
          r.options(),
          command === "clip" ? undefined : "every path",
        );
        do {
          path(command, options);
          r.skip();
        } while (input[r.pos] === "(");
      } else
        throw new Error(
          command
            ? "Unsupported command \\" + command + "."
            : "Expected a TikZ drawing command.",
        );
      r.expect(";");
    }
    if (!elements.length)
      throw new Error("The source contains no visible drawing objects.");
    const bounds = pointBounds(
      elements.flatMap((e) => boxCorners(worldBounds(e))),
    );
    if (
      ![bounds.x, bounds.y, bounds.width, bounds.height].every(
        Number.isFinite,
      ) ||
      Math.max(bounds.width, bounds.height) > 9960
    )
      throw new Error("The picture is too large for the canvas.");
    return { elements, bounds };
  } catch (error) {
    const line = input
      .slice(0, Math.min(r.pos, input.length))
      .split("\n").length;
    throw new Error(
      "Line " +
        line +
        " · " +
        (error instanceof Error ? error.message : "Invalid TikZ."),
    );
  }
}

export function placeTikz(
  doc: DiagramDocument,
  picture: ReturnType<typeof parseTikz>,
) {
  const { bounds } = picture;
  if (doc.elements.length + picture.elements.length > MAX_ELEMENTS)
    throw new Error(
      "Trang vẽ vượt giới hạn 1.500 đối tượng. Hãy chọn trang trống.",
    );
  const width = Math.max(doc.width, Math.ceil(bounds.width + 40));
  const height = Math.max(doc.height, Math.ceil(bounds.height + 40));
  const dx = (width - bounds.width) / 2 - bounds.x;
  const dy = (height - bounds.height) / 2 - bounds.y;
  const elements = picture.elements.map((e) => ({
    ...e,
    x: e.x + dx,
    y: e.y + dy,
  }));
  return { ...doc, width, height, elements: [...doc.elements, ...elements] };
}
