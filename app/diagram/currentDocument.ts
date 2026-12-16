import { createId, DEFAULT_STYLE } from "./defaultDocument";
import { DEFAULT_PLOT } from "./plotting";
import { SHAPE_MAP } from "./shapes";
import { DEFAULT_POINT_SIZE } from "./sceneGeometry";
import {
  CURRENT_DOCUMENT_VERSION,
  isElementType,
  type DiagramDocument,
  type DiagramElement,
  type DrawableTool,
} from "./types";

export const CURRENT_STORAGE_KEY = "diagram-draw-current-v3";
export function blankDocument(): DiagramDocument {
  return {
    version: CURRENT_DOCUMENT_VERSION,
    width: 700,
    height: 400,
    grid: {
      visible: true,
      major: false,
      size: 10,
      snap: false,
      snapShapes: true,
      editOnly: false,
    },
    elements: [],
  };
}

/** Runtime guard shared by the canvas and element factory. */
export function isDrawableTool(tool: unknown): tool is DrawableTool {
  return (
    typeof tool === "string" &&
    (tool.startsWith("shape:")
      ? Object.hasOwn(SHAPE_MAP, tool.slice(6))
      : tool !== "shape" && isElementType(tool))
  );
}

export function makeElement(
  tool: DrawableTool,
  x: number,
  y: number,
  width = 100,
  height = 70,
): DiagramElement {
  if (!isDrawableTool(tool))
    throw new Error(`Cannot create an element from tool: ${tool}`);
  const shape = tool.startsWith("shape:") ? tool.slice(6) : undefined;
  let type: DiagramElement["type"];
  if (tool === "point") type = "point";
  else if (shape) type = "shape";
  else if (isElementType(tool)) type = tool;
  else throw new Error(`Cannot resolve element type from tool: ${tool}`);
  const text = ["text", "plain-text", "boxed-text"].includes(type);
  const line = ["line", "arrow", "curve", "curved-arrow"].includes(type);
  const point = type === "point";
  return {
    id: createId(point ? "point" : type),
    type,
    shape,
    x,
    y,
    width: point ? 0 : text ? (type === "text" ? 24 : 80) : width,
    height: point ? 0 : text ? 29 : height,
    rotation: 0,
    style: {
      ...DEFAULT_STYLE,
      stroke: "#000000",
      strokeWidth: 1,
      fill: "transparent",
    },
    ...(point ? { pointSize: DEFAULT_POINT_SIZE } : {}),
    ...(text
      ? {
          text: type === "text" ? "x" : "Văn bản",
          fontSize: 17,
          textMode: type === "text" ? "math" : "text",
          textBorder: type === "boxed-text" ? "rectangle" : "none",
          textColor: "#000000",
        }
      : {}),
    ...(line
      ? {
          startHead: "none",
          endHead:
            type === "arrow" || type === "curved-arrow" ? "open" : "none",
          markerSize: 9,
        }
      : {}),
    ...(type === "plot"
      ? { plot: structuredClone(DEFAULT_PLOT), width: 320, height: 230 }
      : {}),
    ...(shape === "regular-polygon"
      ? { parameters: { sides: 5 }, height: width }
      : {}),
  };
}
