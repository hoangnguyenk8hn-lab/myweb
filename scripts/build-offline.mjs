import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const file = resolve(root, "out/Diagram-Draw.html");
const entry = resolve(root, "diagram-offline.tsx");

// Bundle the very same page and styles as the web editor. The virtual entry
// avoids a second application tree and a dependency on a running web server.
const result = await build({
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: "warn",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    {
      name: "diagram-offline",
      resolveId(id) {
        if (id === entry) return id;
      },
      load(id) {
        if (id !== entry) return;
        return `
        import {createElement} from "react";
        import {createRoot} from "react-dom/client";
        import "mathlive/fonts.css";
        import "mathlive";
        import "./app/layout";
        import Home from "./app/page";
        createRoot(document.getElementById("editor")).render(createElement(Home));
      `;
      },
    },
  ],
  build: {
    write: false,
    cssCodeSplit: false,
    lib: {
      entry,
      formats: ["iife"],
      name: "DiagramDraw",
      fileName: "diagram-draw",
    },
    rolldownOptions: {
      output: { codeSplitting: false },
      onwarn(warning, warn) {
        // The entire offline application runs in the browser. React Server
        // Component boundaries only matter in the web build.
        if (
          warning.code === "MODULE_LEVEL_DIRECTIVE" &&
          warning.message.includes("use client")
        )
          return;
        warn(warning);
      },
    },
  },
});
const outputs = (Array.isArray(result) ? result : [result]).flatMap(
  (item) => item.output,
);
const script = outputs.find((part) => part.type === "chunk" && part.isEntry);
const style = outputs.find(
  (part) => part.type === "asset" && part.fileName.endsWith(".css"),
);
if (
  !script ||
  !style ||
  outputs.length !== 2 ||
  script.imports.length ||
  script.dynamicImports.length
) {
  throw new Error(
    `Bản ngoại tuyến có tài nguyên chưa nhúng: ${outputs.map((part) => part.fileName).join(", ")}`,
  );
}
const icon = await readFile(resolve(root, "public/favicon.svg"));
const notices = await Promise.all(
  [
    "node_modules/react/LICENSE",
    "node_modules/react-dom/LICENSE",
    "node_modules/scheduler/LICENSE",
    "licenses/Inter-LICENSE.txt",
    "licenses/Lucide-LICENSE.txt",
    "licenses/MathLive-LICENSE.txt",
    "licenses/MathJax-LICENSE.txt",
  ].map(
    async (name) => name + "\n" + (await readFile(resolve(root, name), "utf8")),
  ),
);
const escapeScript = (text) => text.replace(/<\/script/gi, "<\\/script");
// MathLive reads document.currentScript.src on startup. A short-lived Blob
// URL works under file: without converting the full app into a huge data URL.
const boot = `(() => {
  const source = document.getElementById("editor-source");
  const script = document.createElement("script");
  const url = URL.createObjectURL(new Blob([source.textContent], { type: "text/javascript" }));
  source.remove();
  script.src = url;
  script.onload = () => URL.revokeObjectURL(url);
  script.onerror = () => {
    URL.revokeObjectURL(url);
    document.getElementById("editor").textContent =
      "Không mở được Diagram Draw. Kiểm tra tệp HTML hoặc mở bằng trình duyệt trên máy tính.";
  };
  document.body.append(script);
})();`;
const bootHash = createHash("sha256").update(boot).digest("base64");
const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${bootHash}' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src data: blob:; base-uri 'none'; form-action 'none'">
<title>Diagram Draw</title>
<link rel="icon" href="data:image/svg+xml;base64,${icon.toString("base64")}">
<style>${String(style.source).replace(/<\/style/gi, "<\\/style")}</style>
</head>
<body>
<div id="editor" style="height:100%"></div>
<noscript>Hãy bật JavaScript để mở Diagram Draw.</noscript>
<script type="text/plain" id="editor-source">${escapeScript(script.code)}</script>
<script>${boot}</script>
<script type="text/plain" id="licenses">${escapeScript(notices.join("\n\n"))}</script>
</body>
</html>`;

await mkdir(resolve(root, "out"), { recursive: true });
const staging = `${file}.${process.pid}.tmp`;
try {
  await writeFile(staging, html);
  await rename(staging, file);
} finally {
  await rm(staging, { force: true });
}
console.log(
  `Đã tạo ${file} (${(Buffer.byteLength(html) / 1048576).toFixed(1)} MB)`,
);
