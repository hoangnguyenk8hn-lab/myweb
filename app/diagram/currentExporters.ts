import {
  brokenPath,
  coord,
  numberText as n,
  tikzPrimitive,
} from "./tikzGeometry";
import type { DiagramDocument, DiagramElement } from "./types";
import { visibleElements } from "./documentGraph";
import { MAX_JSON_BYTES, validDocument } from "./documentIO";
export { loadDocument, validDocument } from "./documentIO";
import {
  TEXT_TYPES,
  center,
  resolveElement,
  worldPoint,
  worldBounds,
  pointRadius,
  isPointElement,
  markerDimension,
} from "./sceneGeometry";
import { parseColor } from "./colorModel";
import { collectIntersections, intersectionAppearance } from "./intersections";
import { portableDocument, resolveImageAsset } from "./imageAssets";

export interface ImageOptions {
  format: "png" | "jpeg" | "svg";
  scale: number;
  transparent: boolean;
  grid: boolean;
  selection?: string[];
}
export const DEFAULT_IMAGE_OPTIONS: ImageOptions = {
  format: "png",
  scale: 2,
  transparent: false,
  grid: false,
};
export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
export function fileStem(title = "drawing") {
  return (
    title
      .normalize("NFC")
      .replace(/[\\/:*?"<>|]/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100) || "drawing"
  );
}
export async function downloadJson(data: DiagramDocument, title?: string) {
  if (!validDocument(data))
    throw new Error(
      "Bản vẽ vượt giới hạn. Hoàn tác thao tác gần nhất rồi thử lại.",
    );
  const portable = await portableDocument(data, MAX_JSON_BYTES);
  const blob = new Blob([JSON.stringify(portable)], {
    type: "application/json",
  });
  if (blob.size > MAX_JSON_BYTES)
    throw new Error(
      "Tệp lớn hơn 96 MB. Hãy giảm số ảnh hoặc chia bản vẽ thành các phần nhỏ.",
    );
  download(blob, `${fileStem(title)}.json`);
}
/** The dialog, vector viewBox and raster canvas all share the same bounds.
 * Add a small margin outside the actual contour (including arrowheads).
 * The selected shape can extend beyond the page. */
export function exportRegion(data: DiagramDocument, selection?: string[]) {
  if (!selection?.length)
    return { x: 0, y: 0, width: data.width, height: data.height };
  const ids = new Set(selection);
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const item of data.elements) {
    if (item.hidden || item.unresolved || !ids.has(item.id)) continue;
    const e = resolveElement(item, data);
    const b = worldBounds(e);
    let margin = Math.max(0, e.style.strokeWidth / 2);
    if (isPointElement(e)) margin += pointRadius(e);
    for (const side of ["start", "end", "mid"] as const) {
      const glyph = e[`${side}Head`];
      if (glyph && glyph !== "none")
        margin = Math.max(margin, markerDimension(e, side));
    }
    if (e.rightAngle) margin = Math.max(margin, markerDimension(e, "end"));
    const pad =
      8 + margin * (1 + Math.abs(Math.tan(((e.skewX ?? 0) * Math.PI) / 180)));
    left = Math.min(left, Math.floor(b.x - pad));
    top = Math.min(top, Math.floor(b.y - pad));
    right = Math.max(right, Math.ceil(b.x + b.width + pad));
    bottom = Math.max(bottom, Math.ceil(b.y + b.height + pad));
  }
  if (
    !Number.isFinite(left) ||
    !Number.isFinite(right) ||
    right <= left ||
    bottom <= top
  )
    throw new Error("Không tìm thấy đối tượng để xuất.");
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function allowedImageSize(width: number, height: number, scale: number) {
  const w = Math.round(width * scale),
    h = Math.round(height * scale);
  return w > 0 && h > 0 && w <= 32767 && h <= 32767 && w * h <= 64_000_000;
}

async function waitForMath(source: SVGSVGElement, keep?: Set<string>) {
  const pending = () =>
    [...source.querySelectorAll("[data-formula-pending]")].some(
      (node) =>
        !keep ||
        keep.has(
          node.closest<SVGGElement>("[data-element-id]")?.dataset.elementId ??
            "",
        ),
    );
  if (!pending()) return;
  await new Promise<void>((resolve, reject) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      observer.disconnect();
      if (ok) resolve();
      else
        reject(
          new Error("Công thức chưa sẵn sàng. Thử xuất lại sau khi tải xong."),
        );
    };
    const observer = new MutationObserver(() => {
      if (!pending()) finish(true);
    });
    const timer = setTimeout(() => finish(false), 12000);
    observer.observe(source, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-formula-pending"],
    });
  });
}
export async function svgString(
  source: SVGSVGElement,
  data: DiagramDocument,
  options: ImageOptions = DEFAULT_IMAGE_OPTIONS,
) {
  const keep = options.selection?.length
    ? new Set(options.selection)
    : undefined;
  const region = exportRegion(data, options.selection);
  await waitForMath(source, keep);
  const clone = source.cloneNode(true) as SVGSVGElement;
  if (keep) {
    clone
      .querySelectorAll<SVGGElement>("[data-element-id]")
      .forEach((group) => {
        if (!keep.has(group.dataset.elementId ?? "")) group.remove();
      });
    clone
      .querySelectorAll<SVGGElement>("[data-intersection-owner]")
      .forEach((mark) => {
        if (
          !keep.has(mark.dataset.crossA ?? "") ||
          !keep.has(mark.dataset.crossB ?? "")
        )
          mark.remove();
      });
    for (const rect of clone.querySelectorAll(
      "rect[data-canvas-background],[data-grid] rect",
    )) {
      for (const [key, value] of Object.entries(region))
        rect.setAttribute(key, String(value));
    }
  }
  clone.querySelectorAll("[data-intersection-owner]").forEach((mark) => {
    mark.removeAttribute("data-cross-a");
    mark.removeAttribute("data-cross-b");
  });
  if (clone.querySelector("[data-image-error]"))
    throw new Error("Ảnh không còn khả dụng. Hãy chèn lại ảnh trước khi xuất.");
  await Promise.all(
    Array.from(
      clone.querySelectorAll<SVGImageElement>("image[data-image-asset]"),
    ).map(async (image) => {
      const reference = image.dataset.imageAsset;
      const href = await resolveImageAsset(reference);
      if (!href)
        throw new Error("Thiếu ảnh gốc. Hãy chèn lại ảnh trước khi xuất.");
      image.setAttribute("href", href);
      image.removeAttribute("data-image-asset");
    }),
  );
  clone
    .querySelectorAll("[data-ui],[data-hit-area],.selection-layer")
    .forEach((n) => n.remove());
  if (!options.grid)
    clone.querySelectorAll("[data-grid]").forEach((n) => n.remove());
  else
    clone
      .querySelectorAll("[data-grid]")
      .forEach((n) => n.removeAttribute("visibility"));
  if (options.transparent)
    clone
      .querySelectorAll("[data-canvas-background]")
      .forEach((n) => n.remove());
  ["class", "style", "tabindex", "role", "aria-label"].forEach((a) =>
    clone.removeAttribute(a),
  );
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(region.width));
  clone.setAttribute("height", String(region.height));
  clone.setAttribute(
    "viewBox",
    `${region.x} ${region.y} ${region.width} ${region.height}`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}
export async function exportImage(
  svg: string,
  data: Pick<DiagramDocument, "width" | "height">,
  options: ImageOptions,
  title?: string,
) {
  const name =
    fileStem(title) + (options.selection?.length ? " - vùng chọn" : "");
  if (options.format === "svg") {
    download(
      new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
      `${name}.svg`,
    );
    return;
  }
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Không thể kết xuất ảnh."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    if (!allowedImageSize(data.width, data.height, options.scale))
      throw new Error("Hãy chọn độ phân giải thấp hơn.");
    canvas.width = Math.round(data.width * options.scale);
    canvas.height = Math.round(data.height * options.scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Trình duyệt không hỗ trợ kết xuất ảnh.");
    ctx.scale(options.scale, options.scale);
    if (!options.transparent || options.format === "jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, data.width, data.height);
    }
    ctx.drawImage(image, 0, 0, data.width, data.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Không xuất được ảnh."))),
        `image/${options.format}`,
        0.95,
      ),
    );
    download(blob, `${name}.${options.format === "jpeg" ? "jpg" : "png"}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function color(value: string) {
  const hex = value.match(/^#([\da-f]{6})([\da-f]{2})?$/i);
  if (hex)
    return `{rgb,255:red,${parseInt(hex[1].slice(0, 2), 16)};green,${parseInt(hex[1].slice(2, 4), 16)};blue,${parseInt(hex[1].slice(4, 6), 16)}}`;
  const rgb = value.match(/[\d.]+/g);
  if (value.startsWith("rgb") && rgb && rgb.length >= 3)
    return `{rgb,255:red,${Math.round(+rgb[0])};green,${Math.round(+rgb[1])};blue,${Math.round(+rgb[2])}}`;
  if (/^#[\da-f]{3}$/i.test(value))
    return color(
      "#" +
        value
          .slice(1)
          .split("")
          .map((c) => c + c)
          .join(""),
    );
  return value === "white" ? "white" : "black";
}
const texEscape = (value: string) =>
  value
    .replace(
      /[\\{}$&#%_^~]/g,
      (c) =>
        ({
          "\\": "\\textbackslash{}",
          "{": "\\{",
          "}": "\\}",
          $: "\\$",
          "&": "\\&",
          "#": "\\#",
          "%": "\\%",
          _: "\\_",
          "^": "\\textasciicircum{}",
          "~": "\\textasciitilde{}",
        })[c]!,
    )
    .replace(/\n/g, "\\\\");

/** Preserve native paths, vertices and Bézier handles under the rendered transform. */
export function createTikz(
  source: SVGSVGElement,
  data: DiagramDocument,
): string {
  const commands: string[] = [
    `\\begin{tikzpicture}[x=0.75bp,y=-0.75bp,line cap=round,line join=round]`,
    `\\path[use as bounding box] (0,0) rectangle (${n(data.width)},${n(data.height)});`,
    `\\clip (0,0) rectangle (${n(data.width)},${n(data.height)});`,
  ];
  const rootMatrix = source.getCTM()?.inverse();
  if (!rootMatrix) throw new Error("Trang vẽ chưa sẵn sàng.");
  const geometry = (
    node: SVGGeometryElement,
    element: DiagramElement,
    placed?: DOMMatrix,
  ) => {
    if (
      node.closest("[data-hit-area],[data-node-label]") ||
      (!placed && node.closest("defs, clipPath, mask"))
    )
      return;
    const style = getComputedStyle(node);
    if (style.display === "none") return;
    const matrix = node.getCTM();
    if (!matrix && !placed) return;
    const transform = placed ?? rootMatrix.multiply(matrix!);
    const factor =
      style.vectorEffect === "non-scaling-stroke"
        ? 1
        : Math.sqrt(
            Math.abs(transform.a * transform.d - transform.b * transform.c),
          );
    const fill = style.fill,
      stroke = style.stroke;
    const opacity = element.style.opacity * Number(style.opacity || "1");
    const opts = [
      `draw=${stroke === "none" || stroke === "transparent" ? "none" : color(stroke)}`,
      `fill=${fill === "none" || fill === "transparent" ? "none" : color(fill)}`,
      `line width=${n(parseFloat(style.strokeWidth || "1") * 0.75 * factor)}bp`,
      `draw opacity=${n(opacity * parseColor(stroke).a)}`,
      `fill opacity=${n(opacity * parseColor(fill).a)}`,
      "even odd rule",
    ];
    const paint = fill.startsWith("url(") ? element.style.fillPaint : undefined;
    if (paint?.kind === "gradient") {
      opts[1] = "fill=none";
      opts.push(
        "shade",
        paint.type === "radial"
          ? `shading=radial,inner color=${color(paint.from)},outer color=${color(paint.to)}`
          : `shading=axis,left color=${color(paint.from)},right color=${color(paint.to)},shading angle=${n(-paint.angle)}`,
      );
    } else if (paint?.kind === "pattern") {
      opts[1] = `fill=${paint.background === "transparent" ? "none" : color(paint.background)}`;
      const pattern = {
        diagonal: "north east lines",
        crosshatch: "crosshatch",
        dots: "dots",
        grid: "grid",
      }[paint.type];
      opts.push(
        `pattern=${pattern}`,
        `pattern color=${color(paint.foreground)}`,
      );
    }
    if (style.strokeDasharray && style.strokeDasharray !== "none")
      opts.push(element.style.dash === "dotted" ? "dotted" : "dashed");
    const maskId = node.getAttribute("mask")?.match(/#([^)]+)/)?.[1];
    const cut = maskId
      ? source.querySelector<SVGCircleElement>(`mask[id="${maskId}"] circle`)
      : null;
    const segments = cut
      ? brokenPath(
          node.getAttribute("d") ?? "",
          {
            x: Number(cut.getAttribute("cx")),
            y: Number(cut.getAttribute("cy")),
          },
          Number(cut.getAttribute("r")),
          [
            transform.a,
            transform.b,
            transform.c,
            transform.d,
            transform.e,
            transform.f,
          ],
        )
      : [tikzPrimitive(node, transform)];
    const options = opts.filter(
      (value) =>
        (value !== "draw opacity=1" &&
          value !== "fill opacity=1" &&
          value !== "even odd rule") ||
        (value === "even odd rule" && fill !== "none"),
    );
    for (const segment of segments) {
      if (segment) commands.push(`\\path[${options.join(",")}] ${segment};`);
    }
    if (!placed)
      for (const side of ["start", "end"] as const) {
        const markerId = node
          .getAttribute(`marker-${side}`)
          ?.match(/#([^\)]+)/)?.[1];
        if (!markerId) continue;
        const definition = source.querySelector<SVGMarkerElement>(
          `marker[id="${markerId}"]`,
        );
        if (!definition) continue;
        const length = node.getTotalLength(),
          at = side === "start" ? 0 : length;
        const q = node.getPointAtLength(at),
          near = node.getPointAtLength(
            side === "start" ? Math.min(1, length) : Math.max(0, length - 1),
          );
        const angle = (Math.atan2(q.y - near.y, q.x - near.x) * 180) / Math.PI;
        const placement = transform
          .translate(q.x, q.y)
          .rotate(angle)
          .scale(markerDimension(element, side) / 10)
          .translate(-Number(definition.getAttribute("refX") ?? 8), -5);
        definition
          .querySelectorAll<SVGGeometryElement>("path,circle,rect,ellipse")
          .forEach((child) => geometry(child, element, placement));
      }
  };
  function emitLabel(e: DiagramElement, group: SVGGElement) {
    const label = group.querySelector<SVGGElement>("[data-node-label]");
    const c = label
      ? worldPoint(
          { x: Number(label.dataset.x), y: Number(label.dataset.y) },
          e,
        )
      : center(e);
    const formulaSize = label?.querySelector<SVGGElement>("[data-formula-size]")
      ?.dataset.formulaSize;
    const size =
      (Number(formulaSize ?? label?.dataset.size ?? e.fontSize ?? 17) * 72.27) /
      96;
    const math =
      (e.textMode ?? (e.type === "text" ? "math" : "text")) === "math";
    const text = math
      ? `$${(e.text ?? "").replace(/\$/g, "")}$`
      : texEscape(e.text ?? "");
    commands.push(
      `\\node[inner sep=0pt,align=center,text=${color(e.textColor ?? "#000000")},rotate=${n(-e.rotation)},opacity=${n(e.style.opacity * parseColor(e.textColor ?? "#000000").a)},font=\\fontsize{${n(size)}}{${n(size * 1.2)}}\\selectfont${e.bold ? "\\bfseries" : ""}${e.italic ? "\\itshape" : ""}] at (${n(c.x)},${n(c.y)}) {${text}};`,
    );
  }
  const groups = new Map(
    Array.from(
      source.querySelectorAll<SVGGElement>("[data-element-id]"),
      (group) => [group.dataset.elementId, group] as const,
    ),
  );
  const elements = visibleElements(data).map((element) =>
    resolveElement(element, data),
  );
  for (const e of elements) {
    const group = groups.get(e.id);
    if (!group) continue;
    commands.push(`% ${e.type}${e.shape ? ": " + e.shape : ""}`);
    if (e.type === "image") {
      commands.push(`% Embedded image: export SVG/PNG to preserve this image.`);
      continue;
    }
    if (TEXT_TYPES.has(e.type)) {
      group
        .querySelectorAll<SVGGeometryElement>(
          ":scope > rect:not([data-hit-area]),:scope > ellipse",
        )
        .forEach((node) => geometry(node, e));
      emitLabel(e, group);
      continue;
    }
    group
      .querySelectorAll<SVGGeometryElement>(
        "path,rect,circle,ellipse,polyline,polygon,line",
      )
      .forEach((node) => geometry(node, e));
    if (e.text && group.querySelector("[data-node-label]")) emitLabel(e, group);
    if (e.type === "plot")
      group.querySelectorAll<SVGTextElement>("text").forEach((node) => {
        const matrix = node.getCTM();
        if (!matrix) return;
        const q = new DOMPoint(
          Number(node.getAttribute("x")),
          Number(node.getAttribute("y")),
        ).matrixTransform(rootMatrix.multiply(matrix));
        commands.push(
          `\\node[inner sep=0pt,font=\\tiny,text=gray] at ${coord(q)} {${texEscape(node.textContent ?? "")}};`,
        );
      });
  }
  for (const { point: p, owner: e } of collectIntersections(elements)) {
    if (e.intersectionHidden) continue;
    const { radius: r, strokeWidth } = intersectionAppearance(e),
      c = color(e.style.stroke),
      options = `draw=${c},line width=${n(strokeWidth * 0.75)}bp,opacity=${n(e.style.opacity)}`;
    if (e.intersectionKind === "cross")
      commands.push(
        `\\path[${options}] (${n(p.x - r)},${n(p.y - r)}) -- (${n(p.x + r)},${n(p.y + r)}) (${n(p.x - r)},${n(p.y + r)}) -- (${n(p.x + r)},${n(p.y - r)});`,
      );
    else
      commands.push(
        `\\path[${options},fill=${e.intersectionKind === "dot" ? c : "white"}] (${n(p.x)},${n(p.y)}) circle (${n(r * 0.75)}bp);`,
      );
  }
  commands.push("\\end{tikzpicture}");
  return commands.join("\n");
}
export function latexDocument(tikz: string) {
  return (
    "% Compile with XeLaTeX (supports Unicode text).\n\\RequirePackage{fix-cm}\n\\documentclass[border=2pt]{standalone}\n\\usepackage{fontspec}\n\\usepackage{amsmath,amssymb}\n\\usepackage{tikz}\n\\usetikzlibrary{arrows.meta,patterns,shadings}\n\\begin{document}\n" +
    tikz +
    "\n\\end{document}\n"
  );
}
