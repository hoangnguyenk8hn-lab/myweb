"use client";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { SceneElement } from "./SceneElement";
import { MAX_TIKZ_CHARS, parseTikz, placeTikz } from "./tikzImport";
import {
  MAX_LIBRARY_CHARS,
  MAX_LIBRARY_FILES,
  pictureLines,
  type TikzFile,
} from "./tikzSource";
import {
  CodeXml,
  FileCode2,
  Files,
  UploadCloud,
  Shapes,
  X,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

import type { DiagramDocument } from "./types";

// Keep parser diagnostics stable for API callers while giving users the
// line number and a concrete next step, including the offending symbol.
function explain(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const line = message.match(/^(?:(.*?\.sty) · )?Line (\d+) · (.+)/i);
  const prefix = line
    ? (line[1] ? line[1] + " · " : "") + `Dòng ${line[2]} · `
    : "";
  const text = line?.[3] ?? message;
  const value = text.match(/“(.+?)”|\\[A-Za-z]+/)?.[0] ?? "";
  const messages: [RegExp, string][] = [
    [
      /^Unsupported command/,
      `Chưa nhận ra lệnh ${value}. Kiểm tra tệp .sty đi kèm.`,
    ],
    [
      /^Unsupported style/,
      `Chưa nhận ra kiểu ${value}. Thêm tệp .sty hoặc kiểm tra khai báo.`,
    ],
    [
      /^Unsupported color/,
      `Không đọc được màu ${value}. Kiểm tra khai báo màu trong .sty.`,
    ],
    [/^Recursive/, `Phát hiện định nghĩa lặp ở ${value}.`],
    [/^Missing style file/, `Cần chọn thêm tệp ${value}.`],
    [/^Unsupported numeric/, "Chưa hỗ trợ phép tính trong macro này."],
    [/^Expected arc/, "Kiểm tra góc bắt đầu, góc kết thúc và bán kính cung."],
    [/^Expected “/, `Cần có ${value} ở vị trí này.`],
    [/^Missing /, `Thiếu ${text.slice(8)}`],
    [/Unclosed option/, "Thiếu dấu đóng ngoặc vuông trong phần tuỳ chọn."],
    [/^Unknown coordinate/, `Chưa khai báo điểm ${value}.`],
    [/^Expected a numeric/, `Độ dài ${value} không hợp lệ.`],
    [/opacity/i, "Độ đục phải nằm trong khoảng từ 0 đến 1."],
    [/Line width/, "Độ dày nét phải nằm trong khoảng 0–100 px."],
    [/too large/, "Hình hoặc tọa độ quá lớn. Hãy giảm tỉ lệ."],
    [/256 KiB/, "Mã vượt quá 256 KiB."],
    [/one tikzpicture/, "Chỉ nhập một khối tikzpicture mỗi lần."],
    [/no visible/, "Cần có ít nhất một đối tượng nhìn thấy được."],
    [
      /too many|up to|too long/i,
      "Hình có quá nhiều dữ liệu. Hãy tách thành nhiều phần.",
    ],
    [/clipp?ing|clips/, "Tách phần bị cắt ra khỏi lệnh clip rồi nhập lại."],
    [
      /coordinate|scale|node name/,
      "Kiểm tra tên điểm, tỉ lệ và các giá trị tọa độ.",
    ],
    [
      /Bézier|drawing command/,
      "Kiểm tra cú pháp đường, điểm và nhãn. Chỉ dùng các lệnh vẽ được hỗ trợ.",
    ],
    [/radii|radius/i, "Kiểm tra bán kính. Hãy nhập một hoặc hai số dương."],
    [/cycle/, "Thêm -- cycle để khép kín đa giác."],
    [/font/, "Kiểu chữ này chưa được hỗ trợ."],
  ];
  return (
    prefix +
    (messages.find(([pattern]) => pattern.test(text))?.[1] ??
      "Mã TikZ chưa hợp lệ hoặc chứa cú pháp chưa hỗ trợ.")
  );
}

export type TikzWorkspace = {
  drawing: TikzFile;
  libraries: TikzFile[];
  index: number;
};
const empty: TikzWorkspace = {
  drawing: { name: "", source: "" },
  libraries: [],
  index: 0,
};
const example: TikzWorkspace = {
  drawing: {
    name: "tam-giac.tikz",
    source: String.raw`\begin{tikzpicture}
  \coordinate (A) at (0,0);
  \coordinate (B) at (4,0);
  \coordinate (C) at (1,2.5);
  \draw[mat] (A) -- (B) -- (C) -- cycle;
  \nhan{below}{A}
  \nhan{below}{B}
  \nhan{above}{C}
\end{tikzpicture}`,
  },
  libraries: [
    {
      name: "mau.sty",
      source: String.raw`\definecolor{Bien}{HTML}{007E77}
\tikzset{
  mat/.style={draw=Bien,very thick,fill=Bien!15}
}
\newcommand{\nhan}[2]{\node[#1] at (#2) {$#2$};}`,
    },
  ],
  index: 0,
};

async function readBundle(files: File[], current: TikzWorkspace) {
  if (files.length > MAX_LIBRARY_FILES + 1)
    throw new Error("Chọn tối đa 24 tệp .sty và một tệp hình.");
  const styles = new Map(current.libraries.map((f) => [f.name, f]));
  let drawing: File | undefined;
  const incoming = new Map<string, File>();
  for (const f of files) {
    if (/\.sty$/i.test(f.name)) {
      if (incoming.has(f.name))
        throw new Error("Trùng tên tệp " + f.name + ".");
      incoming.set(f.name, f);
    } else if (/\.(?:tex|tikz|txt)$/i.test(f.name)) {
      if (drawing)
        throw new Error(
          "Mỗi lần chọn một tệp .tikz hoặc .tex cùng các tệp .sty.",
        );
      if (f.size > MAX_TIKZ_CHARS)
        throw new Error("Tệp hình vượt quá 256 KiB.");
      drawing = f;
    } else throw new Error("Hãy chọn tệp .sty, .tikz, .tex hoặc .txt.");
  }
  const kept = [...styles.values()].filter((f) => !incoming.has(f.name));
  if (
    kept.length + incoming.size > MAX_LIBRARY_FILES ||
    kept.reduce((n, f) => n + new Blob([f.source]).size, 0) +
      [...incoming.values()].reduce((n, f) => n + f.size, 0) >
      MAX_LIBRARY_CHARS
  )
    throw new Error("Chỉ dùng tối đa 24 tệp .sty, tổng dung lượng 2 MiB.");
  async function read(f: File) {
    try {
      const source = new TextDecoder("utf-8", { fatal: true }).decode(
        await f.arrayBuffer(),
      );
      if (source.includes("\0")) throw new Error();
      return { name: f.name, source };
    } catch {
      throw new Error(
        "Không đọc được " + f.name + ". Hãy lưu tệp ở dạng UTF-8.",
      );
    }
  }
  for (const f of incoming.values()) styles.set(f.name, await read(f));
  return {
    drawing: drawing ? await read(drawing) : current.drawing,
    libraries: [...styles.values()],
    index: drawing ? 0 : current.index,
  };
}

export default function TikzImportDialog({
  drawing,
  initial,
  onRemember,
  onClose,
  onInsert,
}: {
  drawing: DiagramDocument;
  initial?: TikzWorkspace;
  onRemember: (state: TikzWorkspace) => void;
  onClose: () => void;
  onInsert: (next: DiagramDocument, selectedIds: string[]) => void;
}) {
  const [bundle, setBundle] = useState(initial ?? empty);
  const [active, setActive] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const code = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const deferred = useDeferredValue(bundle);
  const { drawing: main, libraries } = bundle;
  const editor = libraries.find((f) => f.name === active) ?? main;
  const result = useMemo(() => {
    const source = deferred.drawing.source;
    if (source.length > MAX_TIKZ_CHARS)
      return { lines: [], message: "Mã hình vượt quá 256 KiB." };
    if (!source.trim()) return { lines: [] };
    const lines = pictureLines(source, deferred.libraries);
    try {
      const index = Math.min(deferred.index, Math.max(0, lines.length - 1));
      return { lines, picture: parseTikz(source, deferred.libraries, index) };
    } catch (e) {
      return { lines, message: explain(e) };
    }
  }, [deferred]);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      el.close();
    };
  }, []);
  const pending = reading || deferred !== bundle;
  const message = error || (!pending ? result.message : "");
  const picture = !pending && !message ? result.picture : undefined;
  const bounds = picture?.bounds;
  function update(next: TikzWorkspace, tab = "") {
    revision.current++;
    setActive(tab);
    setReading(false);
    setError("");
    setBundle(next);
  }
  function selectPicture(index: number) {
    update({ ...bundle, index });
    const line = result.lines[index];
    requestAnimationFrame(() => {
      const el = code.current;
      if (!el || !line) return;
      const height = parseFloat(getComputedStyle(el).lineHeight);
      el.scrollTop = Math.max(0, (line - 2) * height);
    });
  }
  async function load(files: File[]) {
    if (!files.length) return;
    const id = ++revision.current;
    setReading(true);
    setError("");
    try {
      const next = await readBundle(files, bundle === example ? empty : bundle);
      if (id === revision.current) update(next);
    } catch (e) {
      if (id === revision.current) {
        setReading(false);
        setError(e instanceof Error ? e.message : "Không thể đọc tệp.");
      }
    }
  }
  function close() {
    onRemember(bundle === example ? empty : bundle);
    onClose();
  }
  return (
    <dialog
      ref={dialog}
      className="tikz-import"
      aria-labelledby="import-tikz-title"
      data-dragging={dragging}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (
          !(e.relatedTarget instanceof Node) ||
          !e.currentTarget.contains(e.relatedTarget)
        )
          setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void load(Array.from(e.dataTransfer.files));
      }}
    >
      <header className="dialog-heading">
        <strong id="import-tikz-title">
          <CodeXml size={20} />
          Nhập TikZ
        </strong>
        <button aria-label="Đóng hộp nhập" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <div className="tikz-content">
        <button
          className="tikz-drop"
          onClick={() => input.current?.click()}
          disabled={reading}
        >
          <UploadCloud size={24} />
          <span>
            <b>
              {reading
                ? "Đang đọc tệp…"
                : "Chọn hoặc thả tệp .tikz, .tex và .sty"}
            </b>
            <small>
              Chọn tệp hình và các tệp kiểu cùng lúc hoặc thêm lần lượt.
            </small>
          </span>
          <span className="tikz-browse">Chọn tệp</span>
        </button>
        <input
          type="file"
          multiple
          hidden
          ref={input}
          aria-label="Chọn tệp TikZ và kiểu"
          accept=".sty,.tex,.tikz,.txt,text/plain"
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            void load(files);
          }}
        />
        <div className="tikz-import-body">
          <div className="tikz-source-pane">
            <div className="tikz-pane-heading">
              <label htmlFor="tikz-input">
                {active ? "Mã kiểu" : "Mã TikZ"}
              </label>
              <button className="link" onClick={() => update(example)}>
                Dùng ví dụ
              </button>
              {(main.source || libraries.length > 0 || error) && (
                <button
                  className="link reset-source"
                  onClick={() => update(empty)}
                >
                  Làm trống
                </button>
              )}
            </div>
            <div className="tikz-editor">
              <div
                className="source-tabs"
                role="group"
                aria-label="Các tệp đã mở"
              >
                <button
                  aria-pressed={!active}
                  onClick={() => setActive("")}
                  title={main.name || "Mã TikZ"}
                >
                  <FileCode2 size={14} />
                  <span>{main.name || "Hình.tikz"}</span>
                </button>
                {libraries.map((file) => (
                  <div key={file.name}>
                    <button
                      aria-pressed={active === file.name}
                      onClick={() => setActive(file.name)}
                      title={file.name}
                    >
                      <Files size={13} />
                      <span>{file.name}</span>
                    </button>
                    <button
                      aria-label={"Gỡ " + file.name}
                      title="Gỡ tệp kiểu"
                      onClick={() =>
                        update({
                          ...bundle,
                          libraries: libraries.filter((f) => f !== file),
                        })
                      }
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <textarea
                ref={code}
                id="tikz-input"
                key={active}
                spellCheck={false}
                readOnly={!!active}
                value={editor.source}
                placeholder={
                  "Dán mã TikZ vào đây…\n\n\\begin{tikzpicture}\n  \\draw (0,0) -- (3,1);\n\\end{tikzpicture}"
                }
                aria-invalid={!!message}
                aria-describedby="tikz-import-status"
                onChange={(e) =>
                  update({
                    ...bundle,
                    drawing: { ...main, source: e.target.value },
                    index: e.target.value ? bundle.index : 0,
                  })
                }
              />
            </div>
            <small className="source-hint">
              {active
                ? "Chỉ xem. Chọn lại tệp cùng tên để cập nhật."
                : "Các tệp đã chọn được giữ trong bộ nhớ đến khi tải lại trang."}
            </small>
          </div>
          <div className="tikz-preview-pane">
            <div className="tikz-pane-heading">
              <strong>Xem trước</strong>
              {result.lines.length > 1 && (
                <select
                  aria-label="Chọn hình TikZ"
                  value={Math.min(bundle.index, result.lines.length - 1)}
                  onChange={(e) => selectPicture(Number(e.target.value))}
                >
                  {result.lines.map((line, i) => (
                    <option key={i} value={i}>
                      Hình {i + 1} · dòng {line}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="tikz-preview-surface">
              {picture && bounds ? (
                <svg
                  role="img"
                  aria-label="Xem trước TikZ"
                  viewBox={[
                    bounds.x - 10,
                    bounds.y - 10,
                    bounds.width + 20,
                    bounds.height + 20,
                  ].join(" ")}
                >
                  {picture.elements.map((e) => (
                    <SceneElement key={e.id} element={e} interactive={false} />
                  ))}
                </svg>
              ) : (
                <span>
                  <Shapes size={32} />
                  {pending
                    ? "Đang chuyển hình…"
                    : message
                      ? "Kiểm tra mã và tệp kiểu."
                      : libraries.length
                        ? "Đã nhận tệp kiểu. Thêm mã hoặc tệp hình."
                        : "Hình sẽ hiện ở đây khi có mã TikZ."}
                </span>
              )}
            </div>
            <small className="source-hint">
              {picture
                ? Math.round(bounds!.width) +
                  " × " +
                  Math.round(bounds!.height) +
                  " px · " +
                  picture.elements.length +
                  " đối tượng"
                : "Hỗ trợ kiểu nét, màu, macro đơn giản và công thức."}
            </small>
          </div>
        </div>
      </div>
      <footer className="dialog-actions">
        <p
          id="tikz-import-status"
          aria-live="polite"
          className={message ? "tikz-import-error" : ""}
        >
          {message ? (
            <AlertCircle size={16} />
          ) : picture ? (
            <CheckCircle2 size={16} />
          ) : null}
          {message ||
            (picture
              ? "Có thể chỉnh sửa từng đối tượng sau khi thêm."
              : "Tệp hình tối đa 256 KiB · Các tệp .sty tối đa 2 MiB.")}
        </p>
        <button className="secondary" onClick={close}>
          Hủy
        </button>
        <button
          className="primary tikz-add"
          disabled={!picture}
          onClick={() => {
            if (!picture) return;
            try {
              onInsert(
                placeTikz(drawing, picture),
                picture.elements.map((e) => e.id),
              );
              onRemember(bundle === example ? empty : bundle);
            } catch (e) {
              setError(e instanceof Error ? e.message : "Không thể thêm hình.");
            }
          }}
        >
          Thêm vào trang
        </button>
      </footer>
    </dialog>
  );
}
