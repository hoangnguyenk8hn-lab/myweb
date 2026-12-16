import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js";
import "mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
// Share the heavy SVG font tables, never the stateful TeX input. Definitions
// and equation labels belong to one editable field, even on the same sheet.
const output = new SVG({ fontCache: "none" });
export type MathSvg = { body: string; box: number[] };
const cache = new Map<string, MathSvg>();
const MAX_ENTRIES = 256;
const MAX_CHARS = 4 * 1024 * 1024;
let cachedChars = 0;

export function renderMathSvg(latex: string): MathSvg {
  const hit = cache.get(latex);
  if (hit) {
    cache.delete(latex);
    cache.set(latex, hit);
    return hit;
  }
  const engine = mathjax.document("", {
    InputJax: new TeX({
      packages: ["base", "ams", "newcommand", "noundefined"],
      maxBuffer: 20000,
      maxMacros: 1000,
    }),
    OutputJax: output,
  });
  const node = engine.convert(latex, {
    display: true,
    em: 16,
    ex: 8,
    containerWidth: 10000,
  });
  const markup = adaptor.outerHTML(node);
  const body = markup.match(/<svg[^>]*>([\s\S]*)<\/svg>/)?.[1] ?? "";
  const box = (markup.match(/viewBox="([^"]+)"/)?.[1] ?? "0 0 1000 1000")
    .split(/\s+/)
    .map(Number);
  const result = { body, box };
  // A short formula can expand to many SVG paths. Bound both the number of
  // labels and the total retained text, without limiting what can be drawn.
  const chars = latex.length + body.length;
  if (chars <= MAX_CHARS) {
    cache.set(latex, result);
    cachedChars += chars;
    while (cache.size > MAX_ENTRIES || cachedChars > MAX_CHARS) {
      const [oldest, value] = cache.entries().next().value!;
      cachedChars -= oldest.length + value.body.length;
      cache.delete(oldest);
    }
  }
  return result;
}
