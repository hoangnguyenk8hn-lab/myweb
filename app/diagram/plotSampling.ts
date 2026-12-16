import type { Point, PlotSettings } from "./types";

type Bounds = Pick<PlotSettings, "xMin" | "xMax" | "yMin" | "yMax">;
const isFinitePoint = (p: Point) =>
  Number.isFinite(p.x) && Number.isFinite(p.y);

/** Clip a line to the graph's data viewport before creating SVG coordinates.
 * This also avoids huge off-screen points in TikZ and SVG exports. */
export function clipSegment(
  a: Point,
  b: Point,
  s: Bounds,
): [Point, Point] | null {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  let start = 0,
    end = 1;
  for (const [d, lower, upper] of [
    [dx, s.xMin - a.x, s.xMax - a.x],
    [dy, s.yMin - a.y, s.yMax - a.y],
  ]) {
    if (d === 0) {
      if (lower > 0 || upper < 0) return null;
    } else {
      start = Math.max(start, (d > 0 ? lower : upper) / d);
      end = Math.min(end, (d > 0 ? upper : lower) / d);
      if (start > end) return null;
    }
  }
  const at = (t: number) => ({
    x: Math.min(s.xMax, Math.max(s.xMin, a.x + t * dx)),
    y: Math.min(s.yMax, Math.max(s.yMin, a.y + t * dy)),
  });
  return [start === 0 ? a : at(start), end === 1 ? b : at(end)];
}

export function validRange(a: number, b: number) {
  return (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.max(Math.abs(a), Math.abs(b)) < 1e7 &&
    b - a > Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b)) * 8
  );
}

/** Refine where the graph departs from its chord. Coordinates are normalized
 * on both axes, not compared to an absolute y jump. A steep straight line
 * therefore survives, while unresolved jumps create separate subpaths. */
export function sampleCurve(
  evaluate: (t: number) => Point,
  start: number,
  end: number,
  bounds: Bounds,
) {
  if (
    !validRange(start, end) ||
    !validRange(bounds.xMin, bounds.xMax) ||
    !validRange(bounds.yMin, bounds.yMax)
  )
    return [];
  const dx = bounds.xMax - bounds.xMin,
    dy = bounds.yMax - bounds.yMin;
  const samples: Point[][] = [];
  let run: Point[] | null = null;
  const add = (p: Point, q: Point) => {
    const segment = clipSegment(p, q, bounds);
    if (!segment) {
      run = null;
      return;
    }
    const [a, b] = segment;
    const last = run?.at(-1);
    if (
      !run ||
      !last ||
      Math.abs(a.x - last.x) > dx * 1e-9 ||
      Math.abs(a.y - last.y) > dy * 1e-9
    ) {
      run = [a];
      samples.push(run);
    }
    if (a.x !== b.x || a.y !== b.y) run.push(b);
  };
  let remaining = 0;
  const visit = (l: number, r: number, a: Point, b: Point, depth: number) => {
    if (--remaining < 0) {
      run = null;
      return;
    }
    const mid = (l + r) / 2;
    const c = evaluate(mid);
    const A = isFinitePoint(a),
      B = isFinitePoint(b),
      C = isFinitePoint(c);
    if (!A && !B && !C) {
      run = null;
      return;
    }
    if (A && B && C) {
      const error = (p: Point, t: number) =>
        Math.max(
          Math.abs((p.x - (a.x * (1 - t) + t * b.x)) / dx),
          Math.abs((p.y - (a.y * (1 - t) + t * b.y)) / dy),
        );
      // Probe off the midpoint on every coarse interval to avoid mistaking
      // a symmetric oscillation for a flat chord.
      const extra =
        depth === 0 ? error(evaluate(l + (r - l) * 0.381966), 0.381966) : 0;
      if (Math.max(extra, error(c, 0.5)) <= 0.00065) {
        add(a, b);
        return;
      }
      if (
        depth > 1 &&
        (Math.max(a.x, b.x, c.x) < bounds.xMin ||
          Math.min(a.x, b.x, c.x) > bounds.xMax ||
          Math.max(a.y, b.y, c.y) < bounds.yMin ||
          Math.min(a.y, b.y, c.y) > bounds.yMax)
      ) {
        run = null;
        return;
      }
    }
    if (depth >= 13 || mid === l || mid === r) {
      // No acceptable chord was found. Joining endpoints here would draw a
      // false vertical stroke at a pole or a discontinuous step.
      run = null;
      return;
    }
    visit(l, mid, a, c, depth + 1);
    visit(mid, r, c, b, depth + 1);
  };
  const base = 128;
  let t = start,
    a = evaluate(start);
  for (let i = 1; i <= base; i++) {
    const next = i === base ? end : start + ((end - start) * i) / base;
    const b = evaluate(next);
    remaining = 79;
    visit(t, next, a, b, 0);
    t = next;
    a = b;
  }
  return samples.filter((points) => points.length >= 2);
}

/** Human-readable axis ticks with stable labels across fractional and
 * negative ranges. Index-based iteration avoids floating-point drift. */
export function axisTicks(min: number, max: number, count = 6) {
  if (!validRange(min, max)) return [];
  const step = (max - min) / Math.max(2, Math.min(20, count));
  const p = 10 ** Math.floor(Math.log10(step));
  const size = ([1, 2, 2.5, 5, 10].find((n) => n * p >= step) ?? 10) * p;
  const first = Math.ceil(min / size - 1e-10);
  const last = Math.floor(max / size + 1e-10);
  return Array.from(
    { length: Math.max(0, Math.min(24, last - first + 1)) },
    (_, i) => {
      const value = +(size * (i + first)).toPrecision(14);
      const label =
        Math.abs(value) > 99999 || (value !== 0 && Math.abs(value) < 0.001)
          ? value.toExponential(2).replace(/\.?0+e/, "e")
          : String(value);
      return { value, label };
    },
  );
}
