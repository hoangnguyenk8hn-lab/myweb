"use client";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { SceneElement } from "./SceneElement";
import { MAX_TIKZ_CHARS, parseTikz, placeTikz } from "./tikzImport";

import type { DiagramDocument } from "./types";

// Keep parser diagnostics stable for API callers while giving users the
// line number and a concrete next step, including the offending symbol.
function explain(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const line = message.match(/^Line (\d+) · (.+)/);
  const prefix = line ? `Dòng ${line[1]} · ` : "";
  const text = line?.[2] ?? message;
  const value = text.match(/“(.+?)”|\\[A-Za-z]+/)?.[0] ?? "";
  const messages: [RegExp, string][] = [
    [/^Unsupported command/, `Chưa hỗ trợ lệnh ${value}.`],
    [/^Unsupported style/, `Chưa hỗ trợ tuỳ chọn ${value}.`],
    [/^Unsupported color/, `Không đọc được màu ${value}.`],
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

const example = [
  "\\begin{tikzpicture}",
  "  \\coordinate (A) at (0,0);",
  "  \\coordinate (B) at (4,0);",
  "  \\coordinate (C) at (1,2.5);",
  "  \\draw[blue, thick, fill=blue!10] (A) -- (B) -- (C) -- cycle;",
  "  \\node[below] at (A) {$A$};",
  "  \\node[below] at (B) {$B$};",
  "  \\node[above] at (C) {$C$};",
  "\\end{tikzpicture}",
].join("\n");

export default function TikzImportDialog({
  drawing,
  onClose,
  onInsert,
}: {
  drawing: DiagramDocument;
  onClose: () => void;
  onInsert: (next: DiagramDocument, selectedIds: string[]) => void;
}) {
  const [source, setSource] = useState(""),
    [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const deferred = useDeferredValue(source);
  const result = useMemo(() => {
    if (!deferred.trim()) return {};
    try {
      return { picture: parseTikz(deferred) };
    } catch (e) {
      return { message: explain(e) };
    }
  }, [deferred]);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      el.close();
    };
  }, []);
  function update(text: string) {
    revision.current++;
    setError("");
    setSource(text);
  }
  const picture = deferred === source && !error ? result.picture : undefined;
  const bounds = picture?.bounds;
  const message = error || (deferred === source ? result.message : "");
  return (
    <dialog
      ref={dialog}
      className="tikz-import"
      aria-labelledby="import-tikz-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="dialog-heading">
        <strong id="import-tikz-title">Nhập TikZ</strong>
        <button aria-label="Đóng hộp nhập" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="tikz-import-body">
        <div className="tikz-source-pane">
          <label htmlFor="tikz-input">Mã TikZ</label>
          <textarea
            id="tikz-input"
            autoFocus
            spellCheck={false}
            value={source}
            placeholder={"\\draw (0,0) -- (3,1);"}
            aria-invalid={!!message}
            aria-describedby="tikz-import-status"
            onChange={(e) => update(e.target.value)}
          />
          <div className="tikz-source-actions">
            <button onClick={() => input.current?.click()}>Mở tệp .tex</button>
            <button onClick={() => update(example)}>Dùng ví dụ</button>
          </div>
          <input
            hidden
            type="file"
            ref={input}
            accept=".tex,.tikz,text/plain"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (!file) return;
              const id = ++revision.current;
              try {
                if (file.size > MAX_TIKZ_CHARS)
                  throw new Error("Chọn tệp không quá 256 KiB.");
                const text = await file.text();
                if (id === revision.current) update(text);
              } catch (failure) {
                if (id === revision.current)
                  setError(
                    failure instanceof Error
                      ? failure.message
                      : "Không thể đọc tệp.",
                  );
              }
            }}
          />
        </div>
        <div className="tikz-preview-pane">
          <strong>Xem trước</strong>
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
                {message
                  ? "Sửa mã để xem trước hình."
                  : "Dán mã hoặc thử ví dụ tam giác."}
              </span>
            )}
          </div>
        </div>
      </div>
      <p
        id="tikz-import-status"
        aria-live="polite"
        className={message ? "tikz-import-error" : ""}
      >
        {message ||
          (picture
            ? picture.elements.length +
              " đối tượng có thể chỉnh sửa" +
              ". Kéo cạnh để di chuyển hoặc chọn hình để sửa đỉnh."
            : "Hỗ trợ đường thẳng, đa giác, hình tròn, elip, chữ nhật, đường Bézier, văn bản và công thức.")}
      </p>
      <footer className="dialog-actions">
        <button className="secondary" onClick={onClose}>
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
                picture.elements.map((element) => element.id),
              );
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
