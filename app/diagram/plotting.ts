import { sampleCurve, validRange } from "./plotSampling";
import type { Point, PlotSettings } from "./types";

/** Small numeric expression parser. User expressions are never executed as JS. */
export function compileExpression(
  source: string,
  allowed: readonly string[] = ["x", "y", "t"],
): (variables: Record<string, number>) => number {
  if (source.length > 2000) throw new Error("Biểu thức dài quá 2.000 ký tự.");
  const input = source
    .replace(/^\s*[xyz]\s*=\s*/, "")
    .replace(/π/g, "pi")
    .replace(/[−–]/g, "-")
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/\*\*/g, "^")
    .toLowerCase();
  const raw =
    input.match(/(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?|[a-z]+|[+\-*/^(),]/g) ??
    [];
  if (raw.join("") !== input.replace(/\s/g, ""))
    throw new Error("Biểu thức chứa ký tự không hỗ trợ.");
  const tokens = raw.flatMap((t) =>
    /^[xyt]{2,}$/.test(t) ? Array.from(t) : [t],
  );
  if (tokens.length > 500) throw new Error("Biểu thức quá phức tạp.");
  if (
    tokens.some(
      (t, index) =>
        index > 0 && isFinite(Number(t)) && isFinite(Number(tokens[index - 1])),
    )
  )
    throw new Error("Kiểm tra dấu thập phân hoặc thêm phép nhân giữa hai số.");
  let i = 0;
  type Expr = (v: Record<string, number>) => number;
  const funcs: Record<string, (...n: number[]) => number> = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    pow: Math.pow,
    hypot: Math.hypot,
    abs: Math.abs,
    exp: Math.exp,
    ln: Math.log,
    log: Math.log10,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
    sign: Math.sign,
    min: Math.min,
    max: Math.max,
  };
  function primary(): Expr {
    const token = tokens[i++];
    if (!token) throw new Error("Biểu thức chưa hoàn chỉnh.");
    if (token === "(") {
      const expr = sum();
      if (tokens[i++] !== ")") throw new Error("Thiếu dấu đóng ngoặc.");
      return expr;
    }
    if (!isNaN(Number(token))) {
      const n = Number(token);
      if (!Number.isFinite(n)) throw new Error("Giá trị số quá lớn.");
      return () => n;
    }
    if (["x", "y", "t"].includes(token)) {
      if (!allowed.includes(token))
        throw new Error(
          `Chỉ dùng biến ${allowed.join(", ")} trong biểu thức này.`,
        );
      return (v) => v[token] ?? NaN;
    }
    if (token === "pi") return () => Math.PI;
    if (token === "e") return () => Math.E;
    if (Object.hasOwn(funcs, token)) {
      if (tokens[i++] !== "(") throw new Error("Viết hàm theo dạng sin(x).");
      const args = [sum()];
      while (tokens[i] === ",") {
        i++;
        args.push(sum());
      }
      if (tokens[i++] !== ")") throw new Error("Thiếu dấu đóng ngoặc.");
      const fn = funcs[token];
      const variadic = ["min", "max", "hypot"].includes(token);
      if (!variadic && args.length !== fn.length)
        throw new Error(`Hàm ${token} cần ${fn.length} đối số.`);
      if (args.length === 1) return (v) => fn(args[0](v));
      if (args.length === 2) return (v) => fn(args[0](v), args[1](v));
      return (v) => fn(...args.map((a) => a(v)));
    }
    throw new Error(`Không nhận ra ký hiệu ${token}`);
  }
  function power(): Expr {
    const left = primary();
    if (tokens[i] === "^") {
      i++;
      const right = unary();
      return (v) => left(v) ** right(v);
    }
    return left;
  }
  function unary(): Expr {
    if (tokens[i] === "+") {
      i++;
      return unary();
    }
    if (tokens[i] === "-") {
      i++;
      const e = unary();
      return (v) => -e(v);
    }
    return power();
  }
  function product(): Expr {
    let left = unary();
    while (i < tokens.length) {
      const op = tokens[i];
      const implicit = /^(?:[a-z]|\d|\.|\()/.test(op);
      if (op !== "*" && op !== "/" && !implicit) break;
      if (!implicit) i++;
      const right = unary();
      const prev = left;
      left = op === "/" ? (v) => prev(v) / right(v) : (v) => prev(v) * right(v);
    }
    return left;
  }
  function sum(): Expr {
    let left = product();
    while (tokens[i] === "+" || tokens[i] === "-") {
      const op = tokens[i++];
      const right = product();
      const prev = left;
      left = op === "+" ? (v) => prev(v) + right(v) : (v) => prev(v) - right(v);
    }
    return left;
  }
  const result = sum();
  if (i !== tokens.length)
    throw new Error("Kiểm tra lại dấu ngoặc hoặc phép tính.");
  return result;
}

export const DEFAULT_PLOT: PlotSettings = {
  kind: "function",
  expressions: ["x^2"],
  data: [
    { x: 1, y: 2 },
    { x: 2, y: 5 },
    { x: 3, y: 3 },
    { x: 4, y: 7 },
  ],
  xMin: -5,
  xMax: 5,
  yMin: -3,
  yMax: 7,
  axes: true,
  grid: false,
  numbers: true,
};
export const PLOT_COLORS = [
  "#6346df",
  "#008d85",
  "#e37721",
  "#a2509d",
  "#df9639",
  "#31aaa7",
];

export function sampleFunction(expression: string, s: PlotSettings): Point[][] {
  try {
    const f = compileExpression(expression, ["x"]);
    return sampleCurve((x) => ({ x, y: f({ x }) }), s.xMin, s.xMax, s);
  } catch {
    return [];
  }
}

export function sampleParametric(s: PlotSettings): Point[][] {
  try {
    const fx = compileExpression(s.expressions[0], ["t"]);
    const fy = compileExpression(s.expressions[1], ["t"]);
    return sampleCurve(
      (t) => ({ x: fx({ t }), y: fy({ t }) }),
      s.tMin ?? 0,
      s.tMax ?? 2 * Math.PI,
      s,
    );
  } catch {
    return [];
  }
}

/** Rotate a sampled mesh about its centre. Scale after projection so the
 * configured domain is entirely visible. Preserve gaps at non-finite samples. */
export function surfaceMesh(s: PlotSettings): Point[][] {
  if (!validRange(s.xMin, s.xMax) || !validRange(s.yMin, s.yMax)) return [];
  let f: ReturnType<typeof compileExpression>;
  try {
    f = compileExpression(s.expressions[0], ["x", "y"]);
  } catch {
    return [];
  }
  const az = ((s.azimuth ?? 45) * Math.PI) / 180;
  const el = ((s.elevation ?? 28) * Math.PI) / 180;
  const n = 40;
  const samples = Array.from({ length: n + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => {
      const x = s.xMin + (i / n) * (s.xMax - s.xMin),
        y = s.yMin + (j / n) * (s.yMax - s.yMin);
      return { u: i / n - 0.5, v: j / n - 0.5, z: f({ x, y }) };
    }),
  );
  const values = samples
    .flat()
    .map((p) => p.z)
    .filter((z) => Number.isFinite(z) && Math.abs(z) < 1e10);
  if (!values.length) return [];
  const min = Math.min(...values),
    max = Math.max(...values);
  const lines: Point[][] = [];
  let extent = 0;
  for (const rows of [false, true]) {
    for (let i = 0; i <= n; i += 2) {
      let line: Point[] = [];
      for (let j = 0; j <= n; j++) {
        const { u, v, z } = rows ? samples[i][j] : samples[j][i];
        if (!Number.isFinite(z) || Math.abs(z) >= 1e10) {
          if (line.length > 1) lines.push(line);
          line = [];
          continue;
        }
        const h = max === min ? 0 : ((z - min) / (max - min) - 0.5) * 0.6;
        const x = u * Math.cos(az) - v * Math.sin(az);
        const y =
          (u * Math.sin(az) + v * Math.cos(az)) * Math.sin(el) -
          h * Math.cos(el);
        extent = Math.max(extent, Math.abs(x), Math.abs(y));
        line.push({ x, y });
      }
      if (line.length > 1) lines.push(line);
    }
  }
  if (!extent) return [];
  return lines.map((line) =>
    line.map((p) => ({
      x: 50 + (46 * p.x) / extent,
      y: 50 + (46 * p.y) / extent,
    })),
  );
}

export function checkPlot(s: PlotSettings) {
  if (!validRange(s.xMin, s.xMax) || !validRange(s.yMin, s.yMax))
    throw new Error(
      "Chọn khoảng trục tăng dần với giá trị tuyệt đối nhỏ hơn 10 triệu.",
    );
  if (
    s.kind === "parametric" &&
    !validRange(s.tMin ?? 0, s.tMax ?? 2 * Math.PI)
  )
    throw new Error("Giá trị cuối của t phải lớn hơn giá trị đầu.");
  if (["function", "parametric", "surface"].includes(s.kind)) {
    if (!s.expressions.length || s.expressions.length > 30)
      throw new Error("Nhập từ 1 đến 30 biểu thức.");
    if (s.kind === "parametric" && s.expressions.length !== 2)
      throw new Error(
        "Nhập hai biểu thức x(t) và y(t), mỗi biểu thức một dòng.",
      );
    if (s.kind === "surface" && s.expressions.length !== 1)
      throw new Error("Nhập một biểu thức z theo x và y.");
    const variables =
      s.kind === "surface"
        ? ["x", "y"]
        : s.kind === "parametric"
          ? ["t"]
          : ["x"];
    s.expressions.forEach((expr) => compileExpression(expr, variables));
    return;
  }
  if (
    !s.data.length ||
    s.data.length > 10000 ||
    s.data.some(
      (p) => ![p.x, p.y].every((v) => Number.isFinite(v) && Math.abs(v) < 1e7),
    )
  )
    throw new Error("Nhập từ 1 đến 10.000 cặp số hợp lệ.");
  if (
    s.kind === "pie" &&
    (s.data.some((p) => p.y < 0) || !s.data.some((p) => p.y > 0))
  )
    throw new Error("Biểu đồ tròn cần giá trị không âm và tổng lớn hơn 0.");
}

export function parsePlotData(text: string): Point[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 10001) throw new Error("Tối đa 10.000 dòng dữ liệu.");
  return lines.flatMap((line, i) => {
    if (!line.trim()) return [];
    const parts = line.trim().split(/\s*[,;]\s*|\s+/);
    if (
      parts.length !== 2 ||
      parts.some(
        (value) =>
          !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value) ||
          !Number.isFinite(+value),
      )
    )
      throw new Error("Dòng " + (i + 1) + " cần đúng hai số x và y.");
    return [{ x: Number(parts[0]), y: Number(parts[1]) }];
  });
}
