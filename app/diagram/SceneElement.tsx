"use client";
import {
  useEffect,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { ArrowHead, DiagramElement } from "./types";
import {
  ellipseArcAngles,
  ellipseArcGeometry,
  ellipseArcPoint,
  isEllipseArc,
  SHAPE_MAP,
  shapePath,
} from "./shapes";
import {
  acceptsLabel,
  absolutePoints,
  center,
  linePoint,
  linePath,
  LINE_TYPES,
  markerDimension,
  pointRadius,
  polycurvePath,
  sceneBounds,
  elementShapeId,
  elementTransform,
  TEXT_TYPES,
} from "./sceneGeometry";
import { MathFormula } from "./MathFormula";
import { PlotGraphic } from "./PlotGraphic";
import { PaintDefinition } from "./PaintDefinition";
import {
  hasArrowHead,
  isRightAngleMarker,
  markerReferenceX,
  rightAngleDecorationPath,
} from "./lineMarkers";
import { resolveImageAsset } from "./imageAssets";
import { elementStrokeMetrics } from "./strokeStyle";

export function MarkerGlyph({
  type,
  color = "currentColor",
}: {
  type: ArrowHead;
  color?: string;
}) {
  const common = { stroke: color, strokeWidth: 1, fill: "none" };
  switch (type) {
    case "arrow":
      return <path d="M1 1L9 5L1 9L3 5Z" fill={color} />;
    case "open":
      return <path d="M1 1L9 5L1 9" {...common} />;
    case "bar":
      return <path d="M7 0V10" {...common} />;
    case "double-bar":
      return <path d="M4 0V10M8 0V10" {...common} />;
    case "double-open":
      return <path d="M0 1L5 5L0 9M4 1L9 5L4 9" {...common} />;
    case "bar-open":
      return <path d="M1 0V10M3 1L9 5L3 9" {...common} />;
    case "circle":
      return <circle cx="5" cy="5" r="3.4" {...common} fill="white" />;
    case "dot":
      return <circle cx="5" cy="5" r="3.5" fill={color} />;
    case "cross":
      return <path d="M1 1L9 9M1 9L9 1" {...common} />;
    case "plus":
      return <path d="M0 5H10M5 0V10" {...common} />;
    case "arc":
      return <path d="M3 0Q10 5 3 10" {...common} />;
    case "right-angle-inside-left":
      return <path d="M5 5V1H1V5" {...common} />;
    case "right-angle-inside-right":
      return <path d="M5 5V9H1V5" {...common} />;
    case "right-angle-outside-left":
      return <path d="M5 5V1H9V5" {...common} />;
    case "right-angle-outside-right":
      return <path d="M5 5V9H9V5" {...common} />;
    default:
      return null;
  }
}

function directEllipseArcPath(element: DiagramElement) {
  const geometry = ellipseArcGeometry("ellipse");
  const { start, sweep } = ellipseArcAngles(element.parameters);
  const from = ellipseArcPoint("ellipse", start);
  const to = ellipseArcPoint("ellipse", start + sweep);
  const point = (value: { x: number; y: number }) => ({
    x: element.x + (element.width * value.x) / 100,
    y: element.y + (element.height * value.y) / 100,
  });
  const a = point(from);
  const b = point(to);
  return `M${a.x} ${a.y}A${(Math.abs(element.width) * geometry.rx) / 100} ${(Math.abs(element.height) * geometry.ry) / 100} 0 ${sweep > 180 ? 1 : 0} 1 ${b.x} ${b.y}`;
}

let measurement: CanvasRenderingContext2D | null = null;
// Text boxes and captions use the same font metrics at the document scale.
export function measuredTextWidth(e: DiagramElement, lines: string[]) {
  if (typeof document === "undefined") return 0;
  measurement ??= document.createElement("canvas").getContext("2d");
  const context = measurement;
  if (!context) return 0;
  context.font = `${e.bold ? "bold " : ""}${e.italic ? "italic " : ""}${e.fontSize ?? 17}px ${e.fontFamily ?? "Arial"}`;
  return lines.reduce(
    (max, line) => Math.max(max, context.measureText(line).width),
    0,
  );
}
function DrawingLabel({ element: e }: { element: DiagramElement }) {
  const attached = acceptsLabel(e);
  const box = attached ? sceneBounds(e) : e;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const math = (e.textMode ?? (e.type === "text" ? "math" : "text")) === "math";
  const diamond = e.shape === "diamond" || e.shape === "decision";
  const available = attached
    ? {
        width: box.width * (diamond ? 0.64 : 0.84),
        height: box.height * (diamond ? 0.44 : 0.78),
      }
    : undefined;
  const lines = (e.text ?? "").split("\n");
  let size = e.fontSize ?? 17;
  if (available && !math) {
    const width = Math.max(1, measuredTextWidth(e, lines));
    size *= Math.min(
      1,
      available.width / width,
      available.height / (size * 1.2 * lines.length),
    );
  }
  const color = e.textColor ?? "#222222";
  return (
    <g data-node-label="" data-x={x} data-y={y} data-size={size}>
      {math ? (
        <MathFormula
          value={e.text ?? ""}
          x={x}
          y={y}
          color={color}
          fontSize={size}
          available={available}
        />
      ) : (
        <text
          x={x}
          y={y - (lines.length - 1) * size * 0.6}
          textAnchor="middle"
          dominantBaseline="central"
          fill={color}
          fontSize={size}
          fontFamily={e.fontFamily ?? "Arial"}
          fontWeight={e.bold ? 700 : 400}
          fontStyle={e.italic ? "italic" : "normal"}
          xmlSpace="preserve"
        >
          {lines.map((line, i) => (
            <tspan x={x} dy={i ? size * 1.2 : 0} key={i}>
              {line}
            </tspan>
          ))}
        </text>
      )}
    </g>
  );
}

function PlacedImage({ element: e }: { element: DiagramElement }) {
  const [href, setHref] = useState<string | null | undefined>();
  useEffect(() => {
    let active = true;
    void resolveImageAsset(e.imageHref)
      .then((url) => {
        if (active) setHref(url);
      })
      .catch(() => {
        if (active) setHref(null);
      });
    return () => {
      active = false;
    };
  }, [e.imageHref]);
  return (
    <>
      <image
        href={href ?? undefined}
        data-image-asset={e.imageHref}
        x={e.x}
        y={e.y}
        width={e.width}
        height={e.height}
        preserveAspectRatio="none"
        onError={() => setHref(null)}
      />
      {href === null && (
        <g data-image-error="" aria-label="Thiếu ảnh gốc" pointerEvents="none">
          <rect
            x={e.x}
            y={e.y}
            width={e.width}
            height={e.height}
            fill="#fff5ed"
            stroke="#cb5932"
            strokeDasharray="6 3"
          />
          <text
            x={e.x + e.width / 2}
            y={e.y + e.height / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={Math.min(16, e.width / 8, e.height / 2)}
            fill="#ae4726"
          >
            Thiếu ảnh gốc
          </text>
        </g>
      )}
    </>
  );
}

export function SceneElement({
  element: e,
  onPointerDown,
  onDoubleClick,
  interactive = true,
}: {
  element: DiagramElement;
  onPointerDown?: (
    event: ReactPointerEvent<SVGGElement>,
    element: DiagramElement,
  ) => void;
  onDoubleClick?: (element: DiagramElement) => void;
  interactive?: boolean;
}) {
  const s = e.style,
    c = center(e),
    b = sceneBounds(e),
    shapeId = elementShapeId(e),
    ellipseArc = isEllipseArc(shapeId, e.parameters),
    strokeMetrics = elementStrokeMetrics(e);
  const id = e.id.replace(/[^a-zA-Z0-9_-]/g, "");
  const paintId = `paint-${id}`;
  const common = {
    stroke: s.stroke === "transparent" ? "none" : s.stroke,
    fill: s.fillPaint
      ? `url(#${paintId})`
      : s.fill === "transparent"
        ? "none"
        : s.fill,
    strokeWidth: strokeMetrics.width,
    strokeDasharray: strokeMetrics.dash,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    shapeRendering: "geometricPrecision" as const,
  };
  const transform = elementTransform(e);
  const markerSize = markerDimension(e, "mid");
  const startHead = isRightAngleMarker(e.startHead)
    ? "none"
    : (e.startHead ?? "none");
  const endHead = isRightAngleMarker(e.endHead)
    ? "none"
    : (e.endHead ?? "none");
  // Construction marks and user-selected Tail/Head marks are independent.
  // Keep right-angle heads out of SVG markerStart/markerEnd so Line does not
  // become Arrow, then draw each corner at its own position and marker size.
  const endpointRightAngles = [
    isRightAngleMarker(e.startHead)
      ? {
          decoration: { marker: e.startHead, at: 0 },
          size: markerDimension(e, "start"),
          key: `tail-${e.startHead}`,
        }
      : null,
    isRightAngleMarker(e.endHead)
      ? {
          decoration: { marker: e.endHead, at: 1 },
          size: markerDimension(e, "end"),
          key: `head-${e.endHead}`,
        }
      : null,
  ].filter((entry): entry is NonNullable<typeof entry> => !!entry);
  const rightAngles = [
    ...endpointRightAngles,
    e.rightAngle &&
    !endpointRightAngles.some(
      ({ decoration }) => Math.abs(decoration.at - e.rightAngle!.at) < 1e-8,
    )
      ? {
          decoration: e.rightAngle,
          size: markerDimension(e, "end"),
          key: `construction-${e.rightAngle.at}-${e.rightAngle.marker}`,
        }
      : null,
  ].filter((entry): entry is NonNullable<typeof entry> => !!entry);
  const marker = (position: string, head: ArrowHead) => (
    <marker
      key={position}
      id={`${position}-${id}`}
      viewBox="0 0 10 10"
      refX={markerReferenceX(head)}
      refY="5"
      markerWidth={markerDimension(e, position === "tail" ? "start" : "end")}
      markerHeight={markerDimension(e, position === "tail" ? "start" : "end")}
      markerUnits="userSpaceOnUse"
      orient="auto-start-reverse"
    >
      <MarkerGlyph type={head} color={s.stroke} />
    </marker>
  );
  const middle = linePoint(e, (e.breakPosition ?? 50) / 100);
  let content: React.ReactNode;

  if (e.type === "point" || e.shape === "point") {
    const r = pointRadius(e);
    content = (
      <>
        <circle
          cx={e.x}
          cy={e.y}
          r={r}
          fill={s.stroke === "transparent" ? "none" : s.stroke}
          stroke="none"
          shapeRendering="geometricPrecision"
        />
        {interactive && (
          <circle
            cx={e.x}
            cy={e.y}
            r={Math.max(6, r + 4)}
            fill="transparent"
            stroke="none"
            pointerEvents="all"
            data-hit-area
          />
        )}
      </>
    );
  } else if (LINE_TYPES.has(e.type)) {
    const d = linePath(e);
    const before = linePoint(
        e,
        Math.max(0, (e.breakPosition ?? 50) / 100 - 0.01),
      ),
      after = linePoint(e, Math.min(1, (e.breakPosition ?? 50) / 100 + 0.01)),
      angle =
        (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI;
    content = (
      <>
        <defs>
          {marker("tail", startHead)}
          {marker("head", endHead)}
          {(e.breakSize ?? 0) > 0 && (
            <mask
              id={`break-${id}`}
              maskUnits="userSpaceOnUse"
              x={b.x - 100}
              y={b.y - 100}
              width={b.width + 200}
              height={b.height + 200}
            >
              <rect
                x={b.x - 100}
                y={b.y - 100}
                width={b.width + 200}
                height={b.height + 200}
                fill="white"
              />
              <circle
                cx={middle.x}
                cy={middle.y}
                r={(e.breakSize ?? 0) / 2}
                fill="black"
              />
            </mask>
          )}
        </defs>
        <path
          d={d}
          {...common}
          fill="none"
          markerStart={hasArrowHead(startHead) ? `url(#tail-${id})` : undefined}
          markerEnd={hasArrowHead(endHead) ? `url(#head-${id})` : undefined}
          mask={(e.breakSize ?? 0) > 0 ? `url(#break-${id})` : undefined}
        />
        {rightAngles.map(({ decoration, size, key }) => (
          <path
            key={key}
            d={rightAngleDecorationPath(e, decoration, size)}
            fill="none"
            stroke={s.stroke}
            strokeWidth={s.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            pointerEvents="none"
          />
        ))}
        {e.midHead && e.midHead !== "none" && (
          <g
            transform={`translate(${middle.x} ${middle.y}) rotate(${angle}) translate(${-markerSize / 2} ${-markerSize / 2}) scale(${markerSize / 10})`}
          >
            <MarkerGlyph type={e.midHead} color={s.stroke} />
          </g>
        )}
        {interactive && (
          <path
            d={d}
            fill="none"
            stroke="transparent"
            strokeWidth={Math.max(10, s.strokeWidth + 6)}
            vectorEffect="non-scaling-stroke"
            pointerEvents="stroke"
            data-hit-area
          />
        )}
      </>
    );
  } else if (TEXT_TYPES.has(e.type)) {
    const border =
      e.textBorder ?? (e.type === "boxed-text" ? "rectangle" : "none");
    content = (
      <>
        {border === "ellipse" || border === "circle" ? (
          <ellipse
            cx={c.x}
            cy={c.y}
            rx={
              border === "circle"
                ? Math.max(e.width, e.height) / 2
                : e.width / 2
            }
            ry={
              border === "circle"
                ? Math.max(e.width, e.height) / 2
                : e.height / 2
            }
            {...common}
          />
        ) : border === "rectangle" ? (
          <rect
            x={e.x}
            y={e.y}
            width={Math.abs(e.width)}
            height={Math.abs(e.height)}
            rx={e.cornerRadius ?? 0}
            {...common}
          />
        ) : (
          (s.fill !== "transparent" || s.fillPaint) && (
            <rect
              x={e.x}
              y={e.y}
              width={Math.abs(e.width)}
              height={Math.abs(e.height)}
              fill={common.fill}
            />
          )
        )}
        <DrawingLabel element={e} />
      </>
    );
  } else if (e.type === "image")
    content = <PlacedImage key={e.imageHref} element={e} />;
  else if (e.type === "plot")
    content = (
      <g
        transform={`translate(${e.x} ${e.y}) scale(${e.width / 100} ${e.height / 100})`}
      >
        <PlotGraphic
          settings={e.plot}
          id={id}
          aspect={Math.abs(e.width / (e.height || 1))}
        />
      </g>
    );
  else if (["polyline", "polycurve", "freehand"].includes(e.type)) {
    const points = absolutePoints(e);
    const d =
      e.type === "polycurve"
        ? polycurvePath(points)
        : points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ") +
          (e.type === "polyline" ? "Z" : "");
    content = (
      <>
        <path
          d={d}
          {...common}
          fill={e.type === "freehand" ? "none" : common.fill}
          pointerEvents="none"
        />
        {interactive && (
          <path
            d={d}
            fill="none"
            stroke="transparent"
            strokeWidth="10"
            vectorEffect="non-scaling-stroke"
            pointerEvents="stroke"
            data-hit-area
          />
        )}
      </>
    );
  } else if (shapeId === "ellipse") {
    const cx = e.x + e.width / 2,
      cy = e.y + e.height / 2,
      rx = Math.abs(e.width) * 0.45,
      ry = Math.abs(e.height) * 0.35,
      arcPath = ellipseArc ? directEllipseArcPath(e) : "";
    content = (
      <>
        {ellipseArc ? (
          <path d={arcPath} {...common} fill="none" pointerEvents="none" />
        ) : (
          <ellipse
            cx={cx}
            cy={cy}
            rx={rx}
            ry={ry}
            {...common}
            pointerEvents="none"
          />
        )}
        {interactive &&
          (ellipseArc ? (
            <path
              d={arcPath}
              fill="none"
              stroke="transparent"
              strokeWidth={Math.max(10, s.strokeWidth + 6)}
              vectorEffect="non-scaling-stroke"
              pointerEvents="stroke"
              data-hit-area
            />
          ) : (
            <ellipse
              cx={cx}
              cy={cy}
              rx={rx}
              ry={ry}
              fill="none"
              stroke="transparent"
              strokeWidth={Math.max(10, s.strokeWidth + 6)}
              vectorEffect="non-scaling-stroke"
              pointerEvents="stroke"
              data-hit-area
            />
          ))}
      </>
    );
  } else {
    const definition = SHAPE_MAP[shapeId];
    content = (
      <g
        transform={`translate(${e.x} ${e.y}) scale(${e.width / 100} ${e.height / 100})`}
      >
        <path
          d={shapePath(shapeId, e.parameters)}
          {...common}
          fill={definition?.open || ellipseArc ? "none" : common.fill}
          fillRule="evenodd"
          pointerEvents="none"
        />
        {interactive && (
          <path
            d={shapePath(shapeId, e.parameters)}
            fill="none"
            stroke="transparent"
            strokeWidth={Math.max(10, s.strokeWidth + 6)}
            vectorEffect="non-scaling-stroke"
            pointerEvents="stroke"
            data-hit-area
          />
        )}
      </g>
    );
  }
  return (
    <g
      data-element-id={e.id}
      data-type={e.type}
      opacity={s.opacity}
      transform={transform}
      onPointerDown={(event) => onPointerDown?.(event, e)}
      onDoubleClick={() => onDoubleClick?.(e)}
      className={interactive ? "scene-element" : undefined}
    >
      <PaintDefinition paint={s.fillPaint} id={paintId} bounds={b} />
      {content}
      {acceptsLabel(e) && e.text && <DrawingLabel element={e} />}
      {interactive &&
        (TEXT_TYPES.has(e.type) || e.type === "image" || e.type === "plot") && (
          <rect
            x={b.x}
            y={b.y}
            width={Math.max(b.width, 8)}
            height={Math.max(b.height, 8)}
            fill="transparent"
            stroke="none"
            pointerEvents="all"
            data-hit-area
          />
        )}
    </g>
  );
}
