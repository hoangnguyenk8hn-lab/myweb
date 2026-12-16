"use client";
import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Check,
  FilePlus2,
  FileUp,
  History,
  Search,
} from "lucide-react";
import type { LibraryBackup } from "./libraryBackup";
import { Dialog } from "./Dialog";
import {
  archiveDrawing,
  listDrawings,
  type Draft,
  type DrawingInfo,
} from "./drawingStore";
import { storageError } from "./drawingWriter";
import { TEMPLATES } from "./templates";
import { SceneElement } from "./SceneElement";
import { resolveElement } from "./sceneGeometry";
import { download, fileStem, latexDocument } from "./currentExporters";
import { TOOL_INFO, searchTerm } from "./catalog";

type Close = { onClose: () => void };
const formatDate = (t: number) =>
  new Date(t).toLocaleString("vi-VN", {
    timeStyle: "short",
    dateStyle: "short",
  });

export function TemplatesDialog({
  onClose,
  onCreate,
}: Close & { onCreate: (draft: Draft) => void }) {
  const templates = useMemo(
    () => TEMPLATES.map((t) => ({ ...t, preview: t.build().document })),
    [],
  );
  return (
    <Dialog title="Tạo bản vẽ" onClose={onClose} className="templates-dialog">
      <div className="dialog-content template-grid">
        {templates.map(({ title, id, preview, build }) => (
          <button key={id} onClick={() => onCreate(build())}>
            <span className="template-sheet">
              {id === "blank" ? (
                <FilePlus2 size={30} />
              ) : (
                <svg
                  viewBox={`0 0 ${preview.width} ${preview.height}`}
                  aria-hidden
                >
                  {preview.elements.map((e) => (
                    <SceneElement
                      key={e.id}
                      element={resolveElement(e, preview)}
                      interactive={false}
                    />
                  ))}
                </svg>
              )}
            </span>
            {title}
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function diskSize(bytes: number) {
  const mb = bytes / (1024 * 1024);
  return mb < 1
    ? "< 1 MB"
    : mb < 1024
      ? `${Math.ceil(mb)} MB`
      : `${(mb / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} GB`;
}

function StorageNotice() {
  const [usage, setUsage] = useState("");
  const [state, setState] = useState<
    "unknown" | "ask" | "waiting" | "persistent" | "denied"
  >("unknown");
  useEffect(() => {
    let active = true;
    const storage = navigator.storage;
    if (storage?.estimate)
      void storage
        .estimate()
        .then(({ usage, quota }) => {
          if (active && usage !== undefined && quota)
            setUsage(
              `Trang này đang dùng ${diskSize(usage)} / ${diskSize(quota)}.`,
            );
        })
        .catch(() => undefined);
    if (
      typeof storage?.persisted === "function" &&
      typeof storage.persist === "function"
    )
      void storage
        .persisted()
        .then((allowed) => {
          if (active) setState(allowed ? "persistent" : "ask");
        })
        .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  if (!usage && state === "unknown") return null;
  async function request() {
    setState("waiting");
    try {
      setState((await navigator.storage.persist()) ? "persistent" : "denied");
    } catch {
      setState("denied");
    }
  }
  return (
    <div className="storage-notice">
      <span className="muted" aria-live="polite">
        {usage}{" "}
        {state === "persistent"
          ? "Đã bật lưu trữ lâu dài."
          : state === "denied"
            ? "Trình duyệt chưa cấp quyền. Hãy sao lưu JSON định kỳ."
            : ""}
      </span>
      {(state === "ask" || state === "waiting") && (
        <button
          className="link"
          disabled={state === "waiting"}
          onClick={() => void request()}
          title="Đề nghị trình duyệt giữ dữ liệu khi máy sắp hết chỗ. Bạn vẫn nên sao lưu JSON."
        >
          {state === "waiting" ? "Đang yêu cầu…" : "Yêu cầu lưu trữ lâu dài"}
        </button>
      )}
    </div>
  );
}

export function LibraryDialog({
  info,
  busy,
  onClose,
  onOpen,
  onNew,
  onImport,
  onBackup,
}: Close & {
  onBackup: (
    selection?: ReadonlySet<string>,
    includeHistory?: boolean,
  ) => Promise<void>;
  busy: boolean;
  info: DrawingInfo | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onImport: () => void;
}) {
  const [items, setItems] = useState<DrawingInfo[] | null>(null);
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [includeHistory, setIncludeHistory] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void listDrawings()
      .then((list) => {
        if (active) setItems(list);
      })
      .catch((err) => {
        if (active) setError(storageError(err));
      });
    return () => {
      active = false;
    };
  }, []);
  const normalizedQuery = searchTerm(query);
  const list = items?.filter(
    (item) =>
      item.archived === archived &&
      searchTerm(item.title).includes(normalizedQuery),
  );
  const selectedArchived =
    items?.filter((item) => item.archived && selected.has(item.id)).length ?? 0;
  const choosing = archived || selected.size > 0;
  function toggleSelection(ids: string[], checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
    setError("");
  }
  const allVisible =
    !!list?.length && list.every((item) => selected.has(item.id));
  const someVisible =
    !allVisible && !!list?.some((item) => selected.has(item.id));
  async function saveSelection() {
    if (busy) return;
    try {
      setError("");
      await onBackup(selected.size ? selected : undefined, includeHistory);
      onClose();
    } catch (err) {
      setError(storageError(err));
    }
  }
  const archive = async (item: DrawingInfo) => {
    try {
      setError("");
      await archiveDrawing(item, !item.archived);
      setItems(await listDrawings());
    } catch (err) {
      setError(storageError(err));
    }
  };
  return (
    <Dialog
      title="Bản vẽ của tôi"
      onClose={onClose}
      busy={busy}
      className="library-dialog"
    >
      <div className="dialog-content" aria-busy={busy}>
        <div className="library-controls">
          <label>
            <Search size={16} />
            <input
              placeholder="Tìm bản vẽ"
              disabled={busy}
              aria-label="Tìm bản vẽ"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            className="secondary"
            aria-pressed={archived}
            disabled={busy}
            onClick={() => setArchived(!archived)}
          >
            <Archive size={15} />
            {archived ? "Về thư viện" : "Kho lưu trữ"}
          </button>
        </div>
        <div className="backup-selection">
          <label>
            <input
              type="checkbox"
              aria-label="Chọn tất cả bản đang hiển thị"
              ref={(input) => {
                if (input) input.indeterminate = someVisible;
              }}
              disabled={busy || !list?.length}
              checked={allVisible}
              onChange={(event) =>
                toggleSelection(
                  list?.map((item) => item.id) ?? [],
                  event.target.checked,
                )
              }
            />
            <span>{list?.length ?? 0} bản vẽ</span>
          </label>
          {selected.size > 0 && (
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                setSelected(new Set());
                setError("");
              }}
            >
              Bỏ chọn tất cả
            </button>
          )}
        </div>
        <div className="document-list">
          {!items && !error && <p>Đang mở thư viện…</p>}
          {list?.length === 0 && (
            <p className="muted">
              {archived ? "Kho lưu trữ trống." : "Không tìm thấy bản vẽ."}
            </p>
          )}
          {list?.map((item) => {
            const active = info?.id === item.id;
            return (
              <div
                className="document-row"
                key={item.id}
                data-active={active}
                data-selected={selected.has(item.id)}
              >
                <label className="backup-check" title="Chọn để sao lưu">
                  <input
                    type="checkbox"
                    disabled={busy}
                    aria-label={`Sao lưu ${item.title}`}
                    checked={selected.has(item.id)}
                    onChange={(event) =>
                      toggleSelection([item.id], event.target.checked)
                    }
                  />
                </label>
                <button
                  disabled={busy}
                  aria-pressed={choosing ? selected.has(item.id) : undefined}
                  onClick={() =>
                    choosing
                      ? toggleSelection([item.id], !selected.has(item.id))
                      : active
                        ? onClose()
                        : onOpen(item.id)
                  }
                >
                  <strong>{item.title}</strong>
                  <small>
                    {item.width} × {item.height} px · {item.count} đối tượng ·{" "}
                    {formatDate(item.updatedAt)}
                  </small>
                </button>
                {active ? (
                  <Check size={16} aria-label="Đang mở" />
                ) : (
                  <button
                    className="icon-button"
                    disabled={busy || selected.size > 0}
                    onClick={() => void archive(item)}
                    title={archived ? "Khôi phục" : "Lưu trữ"}
                    aria-label={`${archived ? "Khôi phục" : "Lưu trữ"} ${item.title}`}
                  >
                    {archived ? <ArchiveRestore /> : <Archive />}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <div className="library-backup">
          <div className="backup-options">
            <p className="muted" aria-live="polite">
              {selected.size
                ? `Đã chọn ${selected.size} bản vẽ${selectedArchived ? `, gồm ${selectedArchived} bản trong kho` : ""}.`
                : "Sao lưu toàn bộ thư viện và kho lưu trữ. Chọn từng bản để tải riêng."}
            </p>
            <label>
              <input
                type="checkbox"
                checked={includeHistory}
                disabled={busy}
                onChange={(event) => {
                  setIncludeHistory(event.target.checked);
                  setError("");
                }}
              />
              Kèm lịch sử phiên bản
            </label>
            {includeHistory && (
              <p className="muted" role="status">
                Các mốc cũ có thể chứa chữ và ảnh bạn đã xóa.
              </p>
            )}
          </div>
          <button
            className="link"
            disabled={busy || !items?.length}
            onClick={() => void saveSelection()}
          >
            {busy
              ? "Đang sao lưu…"
              : selected.size
                ? `Sao lưu ${selected.size} bản`
                : "Sao lưu thư viện"}
          </button>
        </div>
        <StorageNotice />
      </div>
      <footer className="dialog-actions">
        <button className="secondary" disabled={busy} onClick={onImport}>
          <FileUp size={16} />
          Mở JSON
        </button>
        <button className="primary" disabled={busy} onClick={onNew}>
          <FilePlus2 size={16} />
          Bản vẽ mới
        </button>
      </footer>
    </Dialog>
  );
}

export function VersionsDialog({
  info,
  onClose,
  onRestore,
  onSave,
}: Close & {
  info: DrawingInfo;
  onRestore: (revision: number) => void;
  onSave: () => void;
}) {
  return (
    <Dialog
      title="Lịch sử phiên bản"
      onClose={onClose}
      className="library-dialog"
    >
      <div className="dialog-content">
        <h3>{info.title}</h3>
        <p className="muted">
          Giữ tối đa 12 mốc gần nhất. Mở một mốc sẽ tạo bản sao riêng và giữ
          nguyên bản hiện tại.
        </p>
        {!info.versions.length && <p>Chưa có phiên bản cũ.</p>}
        <div className="document-list">
          {info.versions.map((v) => (
            <div key={v.revision} className="document-row">
              <History size={16} />
              <button onClick={() => onRestore(v.revision)}>
                <strong>{formatDate(v.savedAt)}</strong>
                <small>
                  Phiên bản {v.revision} · {v.count} đối tượng
                </small>
              </button>
              <button className="link" onClick={() => onRestore(v.revision)}>
                Mở bản sao
              </button>
            </div>
          ))}
        </div>
      </div>
      <footer className="dialog-actions">
        <button className="secondary" onClick={onClose}>
          Đóng
        </button>
        <button className="primary" onClick={onSave}>
          Lưu mốc mới
        </button>
      </footer>
    </Dialog>
  );
}

export function TikzDialog({
  code,
  title,
  onClose,
}: Close & { code: string; title: string }) {
  const [text, setText] = useState(code);
  const [message, setMessage] = useState("");
  return (
    <Dialog title="Xuất mã TikZ" onClose={onClose} className="tex-dialog">
      <div className="dialog-content">
        <p className="muted">
          Có thể chép đoạn tikzpicture hoặc tải tệp hoàn chỉnh để biên dịch bằng
          XeLaTeX. Ảnh chèn chỉ được giữ trong JSON và các định dạng ảnh.
        </p>
        <textarea
          aria-label="Mã TikZ"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <span role="status">{message}</span>
      </div>
      <footer className="dialog-actions">
        <button
          className="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setMessage("Đã chép mã TikZ.");
            } catch {
              setMessage("Hãy chọn mã và nhấn Ctrl hoặc ⌘ + C để sao chép.");
            }
          }}
        >
          Sao chép
        </button>
        <button
          className="primary"
          onClick={() =>
            download(
              new Blob([latexDocument(text)], { type: "text/x-tex" }),
              fileStem(title) + ".tex",
            )
          }
        >
          Tải tệp .tex
        </button>
      </footer>
    </Dialog>
  );
}

export function HelpDialog({ onClose }: Close) {
  const shortcuts = Object.values(TOOL_INFO).flatMap((info) =>
    info?.key ? [[info.key, info.name]] : [],
  );
  return (
    <Dialog
      title="Phím tắt và thao tác"
      onClose={onClose}
      className="help-dialog"
    >
      <div className="dialog-content">
        <p className="muted">
          Trên macOS, dùng ⌘ thay cho Ctrl. Bấm vào đường viền để chọn hình và
          nháy đúp để sửa chữ hoặc đồ thị.
        </p>
        <div className="shortcut-grid">
          {[
            ...shortcuts,
            ["Esc", "Hủy thao tác"],
            ["Space + kéo", "Di chuyển trang"],
            ["Shift + bấm", "Chọn thêm"],
            ["Alt + kéo", "Nhân đôi khi kéo"],
            ["Shift + kéo", "Giữ tỉ lệ hoặc góc 45°"],
            ["Enter", "Hoàn tất đa giác"],
            ["Ctrl Enter", "Xác nhận nhập chữ"],
            ["Ctrl Z", "Hoàn tác"],
            ["Ctrl Shift Z", "Làm lại"],
            ["Ctrl C / X / V", "Sao chép, cắt, dán"],
            ["Ctrl D", "Nhân đôi"],
            ["Ctrl A", "Chọn tất cả"],
            ["Ctrl G", "Nhóm"],
            ["Ctrl Shift G", "Rã nhóm"],
            ["Ctrl S / O", "Lưu hoặc mở JSON"],
            ["Ctrl Shift S", "Lưu mốc"],
            ["Ctrl P", "In / Lưu PDF"],
            ["Ctrl 0 / 1", "Vừa trang hoặc 100%"],
            ["Ctrl + cuộn", "Thu phóng tại con trỏ"],
            ["← ↑ → ↓", "Dịch 1 px, Shift để dịch 10 px"],
            ["Delete", "Xóa đối tượng"],
          ].map(([key, label]) => (
            <div key={key}>
              <span>{label}</span>
              <kbd>{key}</kbd>
            </div>
          ))}
        </div>
        <p className="muted">
          Chọn hình hoặc nhãn rồi kéo mũi tên bên cạnh tới đối tượng thứ hai để
          nối chúng. Nháy đúp đường viền hình để thêm hoặc sửa nhãn. Giữ Shift
          lúc thả để dựng tất cả tiếp tuyến từ một điểm.
        </p>
      </div>
    </Dialog>
  );
}

export function RestoreLibraryDialog({
  backup,
  onClose,
  onRestore,
  busy,
  error,
}: Close & {
  backup: LibraryBackup;
  onRestore: () => void;
  busy: boolean;
  error: string;
}) {
  const archived = backup.drawings.filter((d) => d.archived).length;
  const versions = backup.drawings.reduce(
    (n, d) => n + (d.history?.versions.length ?? 0),
    0,
  );
  return (
    <Dialog
      title="Khôi phục thư viện"
      className="library-dialog"
      onClose={onClose}
      busy={busy}
    >
      <div className="dialog-content">
        <h3>
          {backup.drawings.length} bản vẽ · {Object.keys(backup.assets).length}{" "}
          ảnh
        </h3>
        <p>
          Các bản vẽ được thêm dưới dạng bản sao. Bản hiện tại và lịch sử chỉnh
          sửa trên máy được giữ nguyên.
        </p>
        {versions > 0 && (
          <p className="muted">
            {versions} mốc phiên bản sẽ được khôi phục cùng các bản sao.
          </p>
        )}
        {archived > 0 && (
          <p className="muted">{archived} bản sẽ được đưa vào kho lưu trữ.</p>
        )}
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
      </div>
      <footer className="dialog-actions">
        <button className="secondary" onClick={onClose} disabled={busy}>
          Hủy
        </button>
        <button className="primary" onClick={onRestore} disabled={busy}>
          {busy ? "Đang thêm…" : "Thêm bản sao"}
        </button>
      </footer>
    </Dialog>
  );
}
