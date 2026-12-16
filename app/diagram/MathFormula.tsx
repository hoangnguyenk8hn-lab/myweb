"use client";
import { useEffect, useState } from "react";
import type { MathSvg } from "./mathSvg";
export function MathFormula({
  value,
  x,
  y,
  fontSize,
  color,
  available,
}: {
  value: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  available?: { width: number; height: number };
}) {
  const [result, setResult] = useState<{
    value: string;
    rendered: MathSvg | null;
  } | null>(null);
  const rendered = result?.value === value ? result.rendered : null;
  useEffect(() => {
    let cancelled = false;
    import("./mathSvg")
      .then(({ renderMathSvg }) => {
        try {
          const next = renderMathSvg(value);
          if (!cancelled) setResult({ value, rendered: next });
        } catch {
          if (!cancelled) setResult({ value, rendered: null });
        }
      })
      .catch(() => {
        if (!cancelled) setResult({ value, rendered: null });
      });
    return () => {
      cancelled = true;
    };
  }, [value]);
  if (!rendered)
    return (
      <text
        data-formula-pending={result?.value !== value ? "" : undefined}
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="Times New Roman,serif"
        fontSize={fontSize}
        fill={color}
      >
        {value}
      </text>
    );
  const [bx, by, bw, bh] = rendered.box;
  const scale = available
    ? Math.min(
        fontSize / 1000,
        available.width / Math.max(1, bw),
        available.height / Math.max(1, bh),
      )
    : fontSize / 1000;
  return (
    <g
      data-formula-size={scale * 1000}
      pointerEvents={available ? "visiblePainted" : "none"}
      color={color}
      fill={color}
      transform={`translate(${x - (bw * scale) / 2} ${y - (bh * scale) / 2}) scale(${scale}) translate(${-bx} ${-by})`}
      dangerouslySetInnerHTML={{ __html: rendered.body }}
    />
  );
}
