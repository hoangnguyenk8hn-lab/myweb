import { defineColor, readColor, splitOption } from "./tikzStyle";

// Consume a small, explicit PGF grammar. Braced text and option values may
// contain commas, semicolons and nested groups, so they are scanned as units.
export class Reader {
  pos = 0;
  constructor(readonly source: string) {}
  skip() {
    while (this.pos < this.source.length && /\s/.test(this.source[this.pos]))
      this.pos++;
  }
  match(re: RegExp) {
    this.skip();
    const m = re.exec(this.source.slice(this.pos));
    if (m) this.pos += m[0].length;
    return m;
  }
  take(s: string) {
    this.skip();
    if (!this.source.startsWith(s, this.pos)) return false;
    this.pos += s.length;
    return true;
  }
  expect(s: string) {
    if (!this.take(s)) throw new Error("Expected “" + s + "”.");
  }
  group(open: string, close: string) {
    this.expect(open);
    const start = this.pos;
    let depth = 1;
    while (this.pos < this.source.length) {
      const c = this.source[this.pos++];
      if (c === "\\") this.pos++;
      else if (c === open) depth++;
      else if (c === close && --depth === 0)
        return this.source.slice(start, this.pos - 1);
    }
    throw new Error("Missing “" + close + "”.");
  }
  options() {
    this.skip();
    if (this.source[this.pos] !== "[") return [];
    this.pos++;
    const parts: string[] = [];
    let start = this.pos,
      depth = 0;
    while (this.pos < this.source.length) {
      const c = this.source[this.pos++];
      if (c === "\\") this.pos++;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (!depth && (c === "," || c === "]")) {
        const part = this.source.slice(start, this.pos - 1).trim();
        if (part) parts.push(part);
        if (c === "]") return parts;
        start = this.pos;
      }
      if (depth < 0) break;
    }
    throw new Error("Unclosed option list.");
  }
}

export type TikzFile = { name: string; source: string };
export const MAX_LIBRARY_CHARS = 2 * 1024 * 1024;
export const MAX_LIBRARY_FILES = 24;
type Macro = { args: number; optional?: string; body: string };
type Wrapper = { options: string; scale?: string; font?: string };
const command = /^\\([a-zA-Z@]+)/;
const stripComments = (s: string) =>
  s
    .replace(/^\uFEFF/, "")
    .replace(/\\[\s\S]|%[^\n]*/g, (s) => (s.startsWith("%") ? "" : s));
const ungroup = (s: string) =>
  s.startsWith("{") && s.endsWith("}") ? s.slice(1, -1).trim() : s;
const list = (s: string) => new Reader("[" + s + "]").options();
const braced = (r: Reader) => r.group("{", "}").trim();
const optional = (r: Reader) => {
  const start = r.pos;
  r.skip();
  if (r.source[r.pos] === "[") return r.group("[", "]");
  r.pos = start;
};
function readWrapper(r: Reader, commandName: string): Wrapper | undefined {
  if (commandName === "NewDocumentEnvironment") braced(r);
  else {
    optional(r);
    optional(r);
  }
  const start = braced(r),
    end = braced(r);
  const picture = /\\begin\{tikzpicture\}(?:\[([^\]]*)\])?/.exec(start);
  if (!picture || !end.includes("\\end{tikzpicture}")) return;
  const scale = /\\scalebox\{(\\[a-zA-Z@]+|[\d.]+)\}/.exec(end)?.[1];
  const font = /(\\[a-zA-Z@]+)\s*$/.exec(start.slice(0, picture.index))?.[1];
  return { options: picture[1] ?? "", scale, font };
}
function atLine(r: Reader, error: unknown, file?: string) {
  const line = r.source.slice(0, r.pos).split("\n").length;
  return new Error(
    (file ? file + " · " : "") +
      "Line " +
      line +
      " · " +
      (error instanceof Error ? error.message : "Invalid TikZ."),
  );
}
function numericExpression(body: string) {
  // Only the elementary, numeric form of xfp round(a/b,n) is supported.
  const m =
    /^round\(\s*([+-]?[\d.]+)\s*([*/+-])\s*([+-]?[\d.]+)\s*,\s*(\d+)\s*\)$/.exec(
      body,
    );
  if (m && +m[4] <= 10) {
    const a = +m[1],
      b = +m[3];
    const n =
      m[2] === "/"
        ? a / b
        : m[2] === "*"
          ? a * b
          : m[2] === "-"
            ? a - b
            : a + b;
    if (Number.isFinite(n) && Math.abs(n) < 1e6)
      return String(+n.toFixed(+m[4]));
  }
  throw new Error("Unsupported numeric expression.");
}

// A fresh environment for each preview. Read declarations as data only.
// Package names and input paths are never passed to a loader or TeX engine.
export class TikzContext {
  colors = new Map<string, string>();
  private styles = new Map<string, string[]>();
  private defaults = new Map<string, string>();
  private macros = new Map<string, Macro>();
  private wrappers = new Map<string, Wrapper>();
  private remaining = 4 * 1024 * 1024;
  private calls = 0;
  private spend(count: number) {
    this.remaining -= count;
    if (this.remaining < 0 || ++this.calls > 80000)
      throw new Error("Too many expanded commands.");
  }

  private substitute(body: string, args: string[]) {
    this.spend(body.length);
    return body.replace(/#([1-9])/g, (_, n) => {
      const arg = args[+n - 1];
      if (arg === undefined) throw new Error("Missing #" + n + ".");
      this.spend(arg.length);
      return arg;
    });
  }
  private repeat(r: Reader, stack: string[]) {
    const variables = r
      .match(/^(?:\\[a-zA-Z@]+)(?:\s*\/\s*\\[a-zA-Z@]+)*\s+in\b/)?.[0]
      .match(/\\[a-zA-Z@]+/g);
    if (!variables) throw new Error("Unsupported command \\foreach.");
    const rows = list(braced(r));
    if (!rows.length || rows.length > 1500 || variables.length > 9)
      throw new Error("Too many loop arguments.");
    r.skip();
    let body: string;
    if (r.source[r.pos] === "{") body = braced(r);
    else {
      const start = r.pos;
      while (r.pos < r.source.length && r.source[r.pos] !== ";") {
        if (r.source[r.pos] === "{") r.group("{", "}");
        else r.pos++;
      }
      r.expect(";");
      body = r.source.slice(start, r.pos);
    }
    if (!body || body.includes("\\foreach"))
      throw new Error("Unsupported command \\foreach.");
    let output = "";
    for (const row of rows) {
      const args = row.split("/").map(ungroup);
      if (args.length !== variables.length || args.includes("..."))
        throw new Error("Unsupported command \\foreach.");
      this.spend(body.length);
      const expanded = body.replace(/\\[a-zA-Z@]+/g, (name) => {
        const value = args[variables.indexOf(name)] ?? name;
        this.spend(value.length);
        return value;
      });
      output += this.expand(expanded, [...stack, "foreach"]);
    }
    return output;
  }
  expand(text: string, stack: string[] = []): string {
    if (stack.length > 24) throw new Error("Too many expanded commands.");
    this.spend(text.length);
    const r = new Reader(text);
    let result = "";
    while (r.pos < text.length) {
      const next = text.indexOf("\\", r.pos);
      if (next < 0) return result + text.slice(r.pos);
      result += text.slice(r.pos, next);
      r.pos = next;
      const name = r.match(command)?.[1];
      if (!name) {
        result += text.slice(next, next + 2);
        r.pos += 2;
        continue;
      }
      const def = this.macros.get(name);
      try {
        if (name === "foreach") {
          result += this.repeat(r, stack);
        } else if (name === "fpeval") {
          result += numericExpression(this.expand(braced(r), [...stack, name]));
        } else if (def) {
          if (stack.length >= 24 || stack.includes(name))
            throw new Error("Recursive macro \\" + name + ".");
          const args: string[] = [];
          if (def.optional !== undefined)
            args.push(optional(r) ?? def.optional);
          while (args.length < def.args) {
            r.skip();
            if (text[r.pos] === "{") args.push(r.group("{", "}"));
            else {
              const arg = r.match(/^\\[a-zA-Z@]+|^[^\s{}]/)?.[0];
              if (!arg) throw new Error("Missing argument for \\" + name + ".");
              args.push(arg);
            }
          }
          result += this.expand(this.substitute(def.body, args), [
            ...stack,
            name,
          ]);
        } else result += "\\" + name;
      } catch (error) {
        if (stack.length) throw error;
        r.pos = next;
        throw atLine(r, error);
      }
    }
    return result;
  }
  private register(option: string) {
    const [key, raw] = splitOption(option.replace(/^\/tikz\//, ""));
    const m = /^(.+)\/\.(style|append style|prefix style|default)$/.exec(key);
    if (!m) return false;
    const name = m[1].trim(),
      value = ungroup(raw);
    if (m[2] === "default") this.defaults.set(name, value);
    else {
      const previous = this.styles.get(name) ?? [];
      const items = list(value);
      if (m[2] === "append style") {
        previous.push(...items);
        this.styles.set(name, previous);
      } else if (m[2] === "prefix style") {
        this.spend(previous.length);
        this.styles.set(name, [...items, ...previous]);
      } else this.styles.set(name, items);
    }
    return true;
  }
  options(values: string[], every?: string): string[] {
    const out: string[] = [];
    const visit = (item: string, stack: string[]) => {
      this.spend(item.length);
      const text = item.replace(/^\/tikz\//, "");
      if (this.register(text)) return;
      const [name, raw] = splitOption(text);
      const key = name.replace(/\/\.expanded$/, "");
      const value = raw.startsWith("{rgb,") ? raw : ungroup(raw);
      const style = this.styles.get(key);
      if (style) {
        if (stack.length >= 24 || stack.includes(key))
          throw new Error("Recursive style “" + key + "”.");
        const arg = value || this.defaults.get(key) || "";
        for (const child of style) {
          const part = this.expand(this.substitute(child, [arg]));
          for (const token of list(part)) visit(token, [...stack, key]);
        }
      } else if (key === "style" && value) {
        if (stack.length >= 24) throw new Error("Too many nested styles.");
        list(value).forEach((o) => visit(o, [...stack, key]));
      } else out.push(value ? key + "=" + value : key);
    };
    if (every && this.styles.has(every)) visit(every, []);
    for (const value of values) visit(value, []);
    return out;
  }

  private macro(r: Reader, kind: string) {
    r.take("*");
    r.skip();
    const name =
      r.source[r.pos] === "{"
        ? braced(r).replace(/^\\/, "")
        : r.match(command)?.[1];
    if (!name) throw new Error("Expected a macro name.");
    let args = 0,
      defaultArg: string | undefined;
    if (kind === "def") {
      const spec = r.match(/^(?:#[1-9])*/)?.[0] ?? "";
      args = spec.length / 2;
      r.skip();
      if (r.source[r.pos] !== "{") return;
    } else if (kind.endsWith("DocumentCommand")) {
      const spec = braced(r).replace(/\s/g, "");
      const m = /^(?:O\{([^{}]*)\})?(m*)$/.exec(spec);
      if (!m) {
        braced(r);
        return;
      }
      defaultArg = m[1];
      args = m[2].length + Number(defaultArg !== undefined);
    } else {
      args = Number(optional(r) ?? 0);
      if (args) defaultArg = optional(r);
    }
    const body = braced(r);
    if (!Number.isInteger(args) || args < 0 || args > 9)
      throw new Error("Too many macro arguments.");
    if (kind !== "providecommand" || !this.macros.has(name))
      this.macros.set(name, { args, optional: defaultArg, body });
  }

  private declaration(r: Reader, key: string) {
    if (
      /^(?:def|newcommand|renewcommand|providecommand|NewDocumentCommand|RenewDocumentCommand)$/.test(
        key,
      )
    )
      this.macro(r, key);
    else if (key === "definecolor" || key === "providecolor") {
      optional(r);
      const name = braced(r),
        model = braced(r),
        spec = braced(r);
      if (key !== "providecolor" || !this.colors.has(name))
        this.colors.set(name, defineColor(model, this.expand(spec)));
    } else if (key === "colorlet") {
      const name = braced(r);
      optional(r);
      this.colors.set(name, readColor(this.expand(braced(r)), this.colors));
    } else if (key === "tikzset" || key === "pgfkeys") {
      for (const item of list(braced(r))) {
        if (!this.register(item) && key === "tikzset")
          throw new Error("Unsupported style “" + item + "”.");
      }
    } else if (key === "tikzstyle") {
      const name = braced(r),
        d = optional(r),
        append = r.take("+");
      r.expect("=");
      this.register(
        name +
          (append ? "/.append style={" : "/.style={") +
          r.group("[", "]") +
          "}",
      );
      if (d !== undefined) this.defaults.set(name, d);
    } else if (key === "NewDocumentEnvironment" || key === "newenvironment") {
      const name = braced(r);
      const wrapper = readWrapper(r, key);
      if (wrapper) this.wrappers.set(name, wrapper);
    } else if (
      [
        "RequirePackage",
        "usepackage",
        "documentclass",
        "usetikzlibrary",
        "input",
      ].includes(key)
    ) {
      optional(r);
      const target = braced(r);
      if (
        key === "input" &&
        !this.fileNames.has(
          target
            .split("/")
            .pop()!
            .replace(/\.sty$/i, ""),
        )
      )
        throw new Error("Missing style file “" + target + "”.");
    } else if (key !== "makeatletter" && key !== "makeatother") return false;
    return true;
  }
  private fileNames = new Set<string>();
  // Load only top-level declarations. In particular a TikZ logo inside a
  // package macro must never be mistaken for the requested drawing.
  private readLibrary(input: string, selected: string[], file?: string) {
    const r = new Reader(input);
    const flags = new Map<string, boolean>(),
      choices = new Map<string, string>();
    const active = [true];
    while (r.pos < input.length) {
      r.skip();
      const pos = r.pos;
      try {
        if (input[r.pos] === "{") {
          braced(r);
          continue;
        }
        const key = r.match(command)?.[1];
        if (!key) {
          if (input[r.pos] === "\\") r.pos += 2;
          else if (!r.match(/^[^{\\]+/)) break;
          continue;
        }
        if (key === "newif") {
          const name = r.match(/^\\if([a-zA-Z@]+)/)?.[1];
          if (name) flags.set(name, false);
        } else if (key === "DeclareOption" && !r.take("*")) {
          const choice = braced(r);
          choices.set(choice, braced(r));
        } else if (key === "ExecuteOptions" || key === "ProcessOptions") {
          const keys =
            key === "ExecuteOptions" ? braced(r).split(",") : selected;
          for (const opt of keys) {
            const body = choices.get(opt.trim());
            const m = body?.match(/^\\([a-zA-Z@]+)(true|false)$/);
            if (m && flags.has(m[1])) flags.set(m[1], m[2] === "true");
          }
        } else if (key.startsWith("if") && flags.has(key.slice(2)))
          active.push(active.at(-1)! && !!flags.get(key.slice(2)));
        else if (key === "else" && active.length > 1)
          active[active.length - 1] = active.at(-2)! && !active.at(-1);
        else if (key === "fi" && active.length > 1) active.pop();
        else if (active.at(-1)) {
          if (key === "endinput") break;
          if (key === "let") {
            const name = r.match(command)?.[1];
            r.take("=");
            const other = r.match(command)?.[1];
            if (name && (other === "@firstoftwo" || other === "@secondoftwo"))
              this.macros.set(name, {
                args: 2,
                body: other === "@firstoftwo" ? "#1" : "#2",
              });
          } else this.declaration(r, key);
        }
      } catch (error) {
        // A prefix before an embedded drawing can end mid-group.
        if (
          !file &&
          r.pos >= input.length &&
          String(error).includes("Missing “}”")
        )
          break;
        r.pos = pos;
        throw atLine(r, error, file);
      }
    }
  }

  private prepareBody(source: string) {
    const r = new Reader(source);
    let text = "";
    while (r.pos < source.length) {
      const next = source.indexOf("\\", r.pos);
      if (next === -1) return text + source.slice(r.pos);
      text += source.slice(r.pos, next);
      r.pos = next;
      const key = r.match(command)?.[1];
      if (!key) {
        text += source.slice(next, next + 2);
        r.pos += 2;
        continue;
      }
      try {
        if (this.declaration(r, key)) {
          text += "\n".repeat(source.slice(next, r.pos).split("\n").length - 1);
        } else text += "\\" + key;
      } catch (error) {
        throw atLine(r, error);
      }
    }
    return text;
  }

  prepare(raw: string, files: TikzFile[], index?: number) {
    if (
      files.length > MAX_LIBRARY_FILES ||
      files.reduce((n, f) => n + f.source.length, 0) > MAX_LIBRARY_CHARS
    )
      throw new Error("Too many style files.");
    const source = stripComments(raw);
    const libs = new Map(files.map((f) => [f.name.replace(/\.sty$/i, ""), f]));
    this.fileNames = new Set(libs.keys());
    const seen = new Set<string>();
    const loadReferences = (s: string) => {
      for (const ref of s.matchAll(
        /\\(?:usepackage|RequirePackage|input)\s*(?:\[([^\]]*)\]\s*)?\{([^{}]*)\}/g,
      )) {
        for (const path of ref[2].split(","))
          load(
            path
              .trim()
              .split("/")
              .pop()!
              .replace(/\.sty$/i, ""),
            ref[1]?.split(",") ?? [],
          );
      }
    };
    const load = (name: string, options: string[]) => {
      const file = libs.get(name);
      if (!file || seen.has(name)) return;
      seen.add(name);
      const content = stripComments(file.source);
      loadReferences(content);
      this.readLibrary(content, options, file.name);
    };
    loadReferences(source);
    for (const name of libs.keys()) load(name, []);
    const pictures = findPictures(source, this.wrappers);
    if (pictures.length > 1500) throw new Error("Too many pictures.");
    let scale = 1,
      font: string | undefined;
    let input = source;
    if (pictures.length) {
      if (pictures.length > 1 && index === undefined)
        throw new Error("Import one tikzpicture at a time.");
      const picture = pictures[index ?? 0];
      if (!picture) throw new Error("Missing tikzpicture.");
      const start = picture.index!,
        name = picture[1];
      const before = source.slice(0, start);
      const header = source.slice(0, pictures[0].index);
      this.readLibrary(header, []);
      const prefix = before.slice(
        Math.max(
          before.lastIndexOf("\\end{"),
          before.lastIndexOf("\\begin{document}"),
          0,
        ),
      );
      // A wrapper can adjust its print scale through a local setter macro.
      for (const call of prefix.matchAll(
        /\\([a-zA-Z@]+)(?:\s*(\{[.\d]+\}))?/g,
      )) {
        const def = this.macros.get(call[1]);
        if (
          def?.args === 0 &&
          /^\\renewcommand\{\\[a-zA-Z@]+\}\{[^#]*\}$/.test(def.body)
        )
          this.prepareBody(def.body);
        else if (
          def?.args === 1 &&
          call[2] &&
          /^\\renewcommand\{\\[a-zA-Z@]+\}\{#1\}$/.test(def.body)
        )
          this.prepareBody(this.substitute(def.body, [ungroup(call[2])]));
      }
      const end = "\\end{" + name + "}";
      const endAt = source.indexOf(end, start + picture[0].length);
      if (endAt < 0 || endAt > (pictures[(index ?? 0) + 1]?.index ?? Infinity))
        throw new Error("Missing " + end + ".");
      const r = new Reader(source.slice(start + picture[0].length, endAt));
      const wrapper = this.wrappers.get(name);
      const opts = optional(r) ?? "";
      const options = wrapper ? this.substitute(wrapper.options, [opts]) : opts;
      if (wrapper?.scale) scale = Number(this.expand(wrapper.scale));
      if (!Number.isFinite(scale) || scale <= 0 || scale > 100)
        throw new Error("Invalid picture scale.");
      if (wrapper?.font && this.macros.has(wrapper.font.slice(1)))
        font = this.expand(wrapper.font);
      input =
        "\n".repeat(before.split("\n").length - 1) +
        "\\begin{tikzpicture}[" +
        options +
        "]" +
        r.source.slice(r.pos) +
        "\\end{tikzpicture}";
    }
    input = this.expand(this.prepareBody(input));
    return { input, scale, font };
  }
}
function findPictures(source: string, wrappers: Map<string, Wrapper>) {
  return [...source.matchAll(/\\begin\s*\{([a-zA-Z@*]+)\}/g)].filter(
    (m) => m[1] === "tikzpicture" || wrappers.has(m[1]),
  );
}

export function pictureLines(source: string, files: TikzFile[]) {
  const wrappers = new Map<string, Wrapper>();
  for (const file of files) {
    const source = stripComments(file.source);
    const r = new Reader(source);
    for (const match of source.matchAll(
      /\\(NewDocumentEnvironment|newenvironment)\s*\{([a-zA-Z@*]+)\}/g,
    )) {
      r.pos = match.index! + match[0].length;
      try {
        const wrapper = readWrapper(r, match[1]);
        if (wrapper) wrappers.set(match[2], wrapper);
      } catch {
        break;
      }
    }
  }
  const clean = stripComments(source);
  let line = 1,
    pos = 0;
  return findPictures(clean, wrappers)
    .slice(0, 1500)
    .map((m) => {
      line += clean.slice(pos, m.index).split("\n").length - 1;
      pos = m.index!;
      return line;
    });
}
