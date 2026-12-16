import { memo } from "react";
import {
  DEFAULT_PLOT,
  PLOT_COLORS,
  sampleFunction,
  sampleParametric,
  surfaceMesh,
} from "./plotting";
import { axisTicks, validRange } from "./plotSampling";
import type { PlotSettings, Point } from "./types";

const round = (x: number) => +x.toFixed(4);
const color = (index: number) => PLOT_COLORS[index % PLOT_COLORS.length];

function Pie({ data, x, r }: { data: Point[]; x: number; r: number }) {
  const total = data.reduce((sum, p) => sum + Math.max(0, p.y), 0);
  let angle = -Math.PI / 2;
  return data.map((p, i) => {
    if (!total || p.y <= 0) return null;
    const start = angle;
    const sweep = (p.y / total) * 2 * Math.PI;
    angle += sweep;
    if (sweep >= 2 * Math.PI - 1e-10)
      return <circle key={i} cx={x} cy={50} r={r} fill={color(i)} />;
    return (
      <path
        key={i}
        d={`M${x} 50L${x + r * Math.cos(start)} ${50 + r * Math.sin(start)}A${r} ${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x + r * Math.cos(angle)} ${50 + r * Math.sin(angle)}Z`}
        fill={color(i)}
        stroke="#fff"
        strokeWidth={0.4}
      />
    );
  });
}

/** Use an isotropic frame inside a resized plot. Circles remain circular and
 * tick labels stay proportional even in a landscape or portrait chart. */
export const PlotGraphic = memo(function PlotGraphic({
  settings: s = DEFAULT_PLOT,
  id = "plot",
  aspect = 1,
}: {
  settings?: PlotSettings;
  id?: string;
  aspect?: number;
}) {
  if (!validRange(s.xMin, s.xMax) || !validRange(s.yMin, s.yMax)) return null;
  const ratio = Math.max(0.02, Math.min(50, aspect));
  const frame = `scale(${1 / ratio} 1)`;
  const w = 100 * ratio;
  const scale = Math.min(1, ratio);
  if (s.kind === "pie")
    return (
      <g transform={frame}>
        <Pie data={s.data} x={w / 2} r={44 * scale} />
      </g>
    );
  if (s.kind === "surface")
    return (
      <g transform={frame}>
        <g
          transform={`translate(${(w - 100 * scale) / 2} ${(100 - 100 * scale) / 2}) scale(${scale})`}
        >
          {surfaceMesh(s).map((line, i) => (
            <polyline
              key={i}
              points={line.map((p) => round(p.x) + "," + round(p.y)).join(" ")}
              fill="none"
              stroke={color(i % 2)}
              strokeWidth={0.42}
              opacity={0.86}
            />
          ))}
        </g>
      </g>
    );
  const left = (s.numbers ? 11 : 3) * scale,
    right = w - 4 * scale,
    top = 4 * scale,
    bottom = 100 - (s.numbers ? 10 : 3) * scale;
  const px = (x: number) =>
    round(left + ((x - s.xMin) / (s.xMax - s.xMin)) * (right - left));
  const py = (y: number) =>
    round(bottom - ((y - s.yMin) / (s.yMax - s.yMin)) * (bottom - top));
  const points = (path: Point[]) =>
    path.map((p) => `${px(p.x)},${py(p.y)}`).join(" ");
  const xTicks = axisTicks(s.xMin, s.xMax, Math.max(3, Math.round(ratio * 6)));
  const yTicks = axisTicks(s.yMin, s.yMax);
  const baseline = Math.min(bottom, Math.max(top, py(0)));
  const axisX = Math.min(right, Math.max(left, px(0)));
  const paths =
    s.kind === "function"
      ? s.expressions.map((expr) => sampleFunction(expr, s))
      : s.kind === "parametric"
        ? [sampleParametric(s)]
        : [];
  const bw = Math.min(
    9 * scale,
    ((right - left) * 0.7) / Math.max(1, s.data.length),
  );
  return (
    <g transform={frame}>
      <defs>
        <clipPath id={`plot-clip-${id}`}>
          <rect
            x={left - 0.3}
            y={top - 0.3}
            width={right - left + 0.6}
            height={bottom - top + 0.6}
          />
        </clipPath>
      </defs>
      {s.grid && (
        <g stroke="#dfe3ee" strokeWidth={0.26 * scale} fill="none">
          {xTicks.map((t) => (
            <path key={"x" + t.value} d={`M${px(t.value)} ${top}V${bottom}`} />
          ))}
          {yTicks.map((t) => (
            <path key={"y" + t.value} d={`M${left} ${py(t.value)}H${right}`} />
          ))}
        </g>
      )}
      {s.axes && (
        <path
          d={`M${left} ${baseline}H${right}M${axisX} ${top}V${bottom}`}
          fill="none"
          stroke="#65718b"
          strokeWidth={0.42 * scale}
        />
      )}
      {s.numbers && (
        <g
          fill="#616b83"
          fontFamily="Arial, sans-serif"
          fontSize={3.25 * scale}
        >
          {xTicks.map((t) => (
            <text
              key={"x" + t.value}
              x={px(t.value)}
              y={bottom + 5.6 * scale}
              textAnchor="middle"
            >
              {t.label}
            </text>
          ))}
          {yTicks.map((t) => (
            <text
              key={"y" + t.value}
              x={left - 1.7 * scale}
              y={py(t.value) + 1.1 * scale}
              textAnchor="end"
            >
              {t.label}
            </text>
          ))}
        </g>
      )}
      <g clipPath={`url(#plot-clip-${id})`}>
        {paths.flatMap((segments, i) =>
          segments.map((segment, k) => (
            <polyline
              key={i + "-" + k}
              points={points(segment)}
              fill="none"
              stroke={color(i)}
              strokeWidth={0.78 * scale}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )),
        )}
        {(s.kind === "line" || s.kind === "area") && s.data.length > 0 && (
          <>
            {s.kind === "area" && (
              <polygon
                points={`${px(s.data[0].x)},${baseline} ${points(s.data)} ${px(s.data.at(-1)!.x)},${baseline}`}
                fill={color(0) + "30"}
              />
            )}
            <polyline
              points={points(s.data)}
              fill="none"
              stroke={color(0)}
              strokeWidth={0.72 * scale}
            />
          </>
        )}
        {["scatter", "line", "area"].includes(s.kind) &&
          s.data.map((p, i) => (
            <circle
              key={i}
              cx={px(p.x)}
              cy={py(p.y)}
              r={1.1 * scale}
              fill={color(0)}
            />
          ))}
        {s.kind === "bar" &&
          s.data.map((p, i) => {
            const y = Math.max(top, Math.min(bottom, py(p.y)));
            return (
              <rect
                key={i}
                x={px(p.x) - bw / 2}
                y={Math.min(baseline, y)}
                width={bw}
                height={Math.abs(y - baseline)}
                fill={color(i)}
              />
            );
          })}
      </g>
    </g>
  );
});
