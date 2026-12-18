import type { DiagramElement, ElementStyle } from "./types";

const cm = 96 / 2.54;
export const TIKZ_CM = cm;
const units: Record<string, number> = {
  cm,
  mm: cm / 10,
  pt: 96 / 72.27,
  bp: 96 / 72,
  in: 96,
};

export function length(value: string, unit: number, transform = 1) {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(cm|mm|pt|bp|in)?$/.exec(
    value.trim(),
  );
  if (!match)
    throw new Error("Expected a numeric length, got “" + value + "”.");
  const result =
    Number(match[1]) * (match[2] ? units[match[2]] * transform : unit);
  if (!Number.isFinite(result) || Math.abs(result) > 100000)
    throw new Error("The coordinate or length is too large.");
  return result;
}

const colors = new Map(
  Object.entries({
    black: "#000000",
    white: "#ffffff",
    red: "#ff0000",
    green: "#00ff00",
    blue: "#0000ff",
    cyan: "#00ffff",
    magenta: "#ff00ff",
    yellow: "#ffff00",
    orange: "#ff8000",
    brown: "#bf8040",
    violet: "#800080",
    purple: "#bf0040",
    gray: "#808080",
    darkgray: "#404040",
    lightgray: "#bfbfbf",
    teal: "#008080",
    pink: "#ffbfbf",
    lime: "#bfff00",
    olive: "#808000",
    none: "transparent",
  }),
);
function rgbHex(rgb: number[]) {
  return (
    "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")
  );
}
export type Palette = ReadonlyMap<string, string>;
export function defineColor(model: string, value: string) {
  if (model === "HTML" && /^[a-f\d]{6}$/i.test(value))
    return "#" + value.toLowerCase();
  const parts = value.split(",").map((v) => (v.trim() ? Number(v) : NaN));
  if (
    parts.every(
      (n) => Number.isFinite(n) && n >= 0 && n <= (model === "RGB" ? 255 : 1),
    )
  ) {
    if (model === "RGB" && parts.length === 3) return rgbHex(parts);
    if (model === "rgb" && parts.length === 3)
      return rgbHex(parts.map((n) => n * 255));
    if (model === "gray" && parts.length === 1)
      return rgbHex(Array(3).fill(parts[0] * 255));
    if (model === "cmyk" && parts.length === 4)
      return rgbHex(
        parts.slice(0, 3).map((n) => 255 * Math.max(0, 1 - n - parts[3])),
      );
  }
  throw new Error("Unsupported color “" + model + " " + value + "”.");
}
function readColor(value: string, palette?: Palette): string {
  const resolve = (key: string) => palette?.get(key) ?? colors.get(key);
  const name = resolve(value);
  if (name) return name;
  const rgb = /^\{rgb,255:red,(\d+);green,(\d+);blue,(\d+)\}$/.exec(value);
  if (rgb && rgb.slice(1).every((v) => Number(v) <= 255))
    return rgbHex(rgb.slice(1).map(Number));
  if (value.includes("!")) {
    const mix = value.split("!").map((v) => v.trim());
    let a = resolve(mix[0]);
    for (let k = 1; k < mix.length; k += 2) {
      const b = resolve(mix[k + 1] || "white"),
        ratio = Number(mix[k]) / 100;
      if (
        !a?.startsWith("#") ||
        !b?.startsWith("#") ||
        !mix[k] ||
        !(ratio >= 0 && ratio <= 1)
      ) {
        throw new Error("Unsupported color “" + value + "”.");
      }
      const previous = a;
      a = rgbHex(
        [1, 3, 5].map(
          (i) =>
            parseInt(previous.slice(i, i + 2), 16) * ratio +
            parseInt(b.slice(i, i + 2), 16) * (1 - ratio),
        ),
      );
    }
    if (a) return a;
  }
  throw new Error("Unsupported color “" + value + "”.");
}
function alpha(value: string) {
  if (!/^(?:0(?:\.\d*)?|1(?:\.0*)?|\.\d+)$/.test(value))
    throw new Error("Opacity must be between 0 and 1.");
  return Number(value);
}
function withAlpha(color: string, opacity: number) {
  return opacity === 1 || color === "transparent"
    ? color
    : color +
        Math.round(opacity * 255)
          .toString(16)
          .padStart(2, "0");
}

export function pathStyle(
  command: string,
  options: string[],
  palette?: Palette,
) {
  let pen = "#000000",
    draw = ["draw", "filldraw"].includes(command) ? "current" : "none";
  let fill = ["fill", "filldraw"].includes(command) ? "current" : "none";
  let drawOpacity = 1,
    fillOpacity = 1;
  const style: ElementStyle = {
    stroke: "",
    fill: "",
    strokeWidth: length("0.4pt", 1),
    opacity: 1,
    dash: "solid",
  };
  let startHead: DiagramElement["startHead"] = "none",
    endHead: DiagramElement["endHead"] = "none";
  const weights: Record<string, string> = {
    "ultra thin": "0.1pt",
    "very thin": "0.2pt",
    thin: "0.4pt",
    semithick: "0.6pt",
    thick: "0.8pt",
    "very thick": "1.2pt",
    "ultra thick": "1.6pt",
  };
  for (const option of options) {
    const [key, value] = splitOption(option);
    if (key === "draw") draw = value || "current";
    else if (key === "fill") fill = value || "current";
    else if (key === "color") pen = readColor(value, palette);
    else if (key === "line width" || Object.hasOwn(weights, key)) {
      style.strokeWidth = length(weights[key] ?? value, 96 / 72.27);
      if (style.strokeWidth < 0 || style.strokeWidth > 100)
        throw new Error("Line width must be between 0 and 100 px.");
    } else if (key === "opacity") style.opacity = alpha(value);
    else if (key === "draw opacity") drawOpacity = alpha(value);
    else if (key === "fill opacity") fillOpacity = alpha(value);
    else if (
      key === "dash pattern" &&
      /^on\s+[\d.]+(?:pt|mm|cm|bp)\s+off\s+[\d.]+(?:pt|mm|cm|bp)$/.test(value)
    )
      style.dash = "dashed";
    else if (/^(?:(?:densely|loosely) )?(solid|dashed|dotted)$/.test(key))
      style.dash = key.split(" ").pop() as ElementStyle["dash"];
    else if (key === ">" && /^(?:stealth|latex|triangle 45)$/i.test(value))
      continue;
    else if (
      /^(?:\{?(?:stealth|latex)\}?)?-(?:\{?(?:stealth|latex)\}?)?$/i.test(
        key,
      ) &&
      key !== "-"
    ) {
      startHead = key.startsWith("-") ? "none" : "arrow";
      endHead = key.endsWith("-") ? "none" : "arrow";
    } else if (["->", "<-", "<->", "-"].includes(key)) {
      startHead = key.startsWith("<") ? "open" : "none";
      endHead = key.endsWith(">") ? "open" : "none";
    } else if (
      option === "line cap=round" ||
      option === "line join=round" ||
      option === "even odd rule"
    )
      continue;
    else if (colors.has(key) || palette?.has(key) || key.includes("!"))
      pen = readColor(key, palette);
    else throw new Error("Unsupported style “" + option + "”.");
  }
  style.stroke = withAlpha(
    draw === "current" ? pen : readColor(draw, palette),
    drawOpacity,
  );
  style.fill = withAlpha(
    fill === "current" ? pen : readColor(fill, palette),
    fillOpacity,
  );
  return { style, startHead, endHead, color: pen };
}
export function splitOption(option: string) {
  const i = option.indexOf("=");
  return i < 0
    ? [option.trim(), ""]
    : [option.slice(0, i).trim(), option.slice(i + 1).trim()];
}
export { readColor };
