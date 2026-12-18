"use client";
import { useState } from "react";
import {
  Archive,
  AlertTriangle,
  BadgeCheck,
  Braces,
  Check,
  ChevronDown,
  CodeXml,
  CopyPlus,
  Download,
  FileDown,
  FileJson,
  FilePlus2,
  FileUp,
  FolderOpen,
  History,
  ImageDown,
  Keyboard,
  LayoutTemplate,
  LoaderCircle,
  Maximize,
  Minus,
  PanelLeft,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Printer,
  Redo2,
  Save,
  Undo2,
} from "lucide-react";
import type { DiagramTool } from "./types";
import type { Command } from "./editorCommands";
import type { DrawingWriter } from "./drawingWriter";
import { TOOL_INFO } from "./catalog";
import { Dropdown } from "./EditorControls";

type Props = {
  status: ReturnType<DrawingWriter["snapshot"]>;
  canUndo: boolean;
  canRedo: boolean;
  onCommand: (command: Command) => void;
  onRename: (title: string) => void;
  onPanel: (panel: "tools" | "inspector") => void;
  panel: "tools" | "inspector" | null;
  inspectorOpen: boolean;
  onInspector: () => void;
};

export function WorkspaceHeader({
  status,
  canUndo,
  canRedo,
  onCommand: run,
  onRename,
  onPanel,
  panel,
  inspectorOpen,
  onInspector,
}: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const accelerator =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform)
      ? "⌘"
      : "Ctrl";
  const item = (
    action: Command,
    Icon: typeof CopyPlus,
    label: string,
    hint?: string,
  ) => (
    <button className="menu-row" data-close-menu onClick={() => run(action)}>
      <Icon />
      {label}
      {hint && <kbd aria-hidden="true">{hint.replace("⌘", accelerator)}</kbd>}
    </button>
  );
  return (
    <header className="workspace-header">
      <div className="brand">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden>
          <rect width="32" height="32" rx="10" fill="currentColor" />
          <g stroke="#102532" strokeWidth="2.2" strokeLinecap="round">
            <path d="M7.5 24 15 8h3L25 24M7 15q8.5 10 19 0" />
            <circle cx="16.5" cy="8.5" r="2.5" fill="currentColor" />
          </g>
        </svg>
        <span>Diagram Draw</span>
      </div>
      <span className="header-divider" />
      <Dropdown
        className="file-menu"
        title="Tệp"
        label={
          <>
            <FolderOpen size={17} />
            <span>Tệp</span>
            <ChevronDown size={14} />
          </>
        }
      >
        {item("new", FilePlus2, "Bản vẽ mới")}
        {item("templates", LayoutTemplate, "Tạo từ mẫu")}
        {item("library", FolderOpen, "Bản vẽ của tôi")}
        {item("copy-drawing", CopyPlus, "Tạo bản sao")}
        <hr />
        {item("import", FileUp, "Mở tệp JSON", "⌘ O")}
        {item("import-tikz", Braces, "Nhập TikZ")}
        {item("json", FileJson, "Tải bản sao JSON", "⌘ S")}
        {item("backup", Archive, "Sao lưu thư viện")}
        <hr />
        {item("save", Save, "Lưu mốc phiên bản")}
        {item("versions", History, "Lịch sử phiên bản")}
        {item("help", Keyboard, "Phím tắt", "?")}
      </Dropdown>
      <div className="title-area">
        {draft === null ? (
          <button
            className="document-title"
            title="Đổi tên bản vẽ"
            onClick={() => setDraft(status.title)}
          >
            {status.title}
          </button>
        ) : (
          <input
            aria-label="Tên bản vẽ"
            maxLength={100}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.dataset.cancel = "true";
                e.currentTarget.blur();
              }
              if (e.key === "Enter" && !e.nativeEvent.isComposing)
                e.currentTarget.blur();
            }}
            onBlur={(e) => {
              if (!e.target.dataset.cancel) onRename(draft);
              setDraft(null);
            }}
          />
        )}
        <button
          data-state={status.status}
          className="save-indicator"
          title={
            status.error ?? "Lưu trong trình duyệt này · Xem lịch sử phiên bản"
          }
          aria-label="Lịch sử phiên bản"
          onClick={() => run(status.status === "error" ? "json" : "versions")}
        >
          {status.status === "error" ? (
            <AlertTriangle />
          ) : status.status === "saved" ? (
            <BadgeCheck />
          ) : (
            <LoaderCircle className="spinning" />
          )}
          <span>
            {status.status === "saved"
              ? "Đã lưu"
              : status.status === "error"
                ? "Lỗi lưu"
                : "Đang lưu"}
          </span>
        </button>
      </div>
      <div className="header-actions">
        <button
          className="icon-button"
          title="Hoàn tác (Ctrl/⌘ Z)"
          aria-label="Hoàn tác"
          disabled={!canUndo}
          onClick={() => run("undo")}
        >
          <Undo2 />
        </button>
        <button
          className="icon-button"
          title="Làm lại (Ctrl/⌘ Shift Z)"
          aria-label="Làm lại"
          disabled={!canRedo}
          onClick={() => run("redo")}
        >
          <Redo2 />
        </button>
        <span className="header-divider" />
        <button
          className="icon-button inspector-toggle"
          aria-label={
            inspectorOpen ? "Ẩn bảng thuộc tính" : "Hiện bảng thuộc tính"
          }
          title={inspectorOpen ? "Ẩn bảng thuộc tính" : "Hiện bảng thuộc tính"}
          aria-expanded={inspectorOpen}
          aria-controls="inspector"
          onClick={onInspector}
        >
          {inspectorOpen ? <PanelRightClose /> : <PanelRightOpen />}
        </button>
        <button
          className="secondary tikz-action"
          onClick={() => run("import-tikz")}
        >
          <CodeXml size={17} />
          Nhập TikZ
        </button>
        <Dropdown
          className="export-menu"
          title="Xuất tệp"
          label={
            <>
              <Download size={16} />
              <span>Xuất tệp</span>
              <ChevronDown size={14} />
            </>
          }
        >
          {item("image-export", ImageDown, "Ảnh PNG, JPEG, SVG")}
          {item("print", Printer, "In / Lưu PDF", "⌘ P")}
          {item("json", FileJson, "JSON có thể chỉnh sửa")}
          {item("tikz", CodeXml, "Xem mã TikZ")}
          {item("export-tex", FileDown, "Tài liệu LaTeX (.tex)")}
        </Dropdown>
      </div>
      <div className="mobile-trigger-row">
        <button
          aria-expanded={panel === "tools"}
          aria-controls="drawing-tools"
          onClick={() => onPanel("tools")}
        >
          <PanelLeft size={16} />
          Công cụ
        </button>
        <button onClick={() => run("import-tikz")}>
          <CodeXml size={16} />
          Nhập TikZ
        </button>
        <button
          aria-expanded={panel === "inspector"}
          aria-controls="inspector"
          onClick={() => onPanel("inspector")}
        >
          <PanelRight size={16} />
          Thuộc tính
        </button>
      </div>
    </header>
  );
}

export function WorkspaceFooter({
  tool,
  selected,
  zoom,
  onZoom,
  onFit,
  autoFit,
  onHelp,
}: {
  tool: DiagramTool;
  selected: number;
  zoom: number;
  onZoom: (zoom: number) => void;
  onFit: () => void;
  autoFit: boolean;
  onHelp: () => void;
}) {
  const info = TOOL_INFO[tool];
  return (
    <footer className="workspace-footer">
      <span className="footer-status">
        <span className="status-dot" />
        {selected && tool === "select" ? `Đã chọn ${selected}` : info?.name}
      </span>
      <span className="tool-hint">
        {info?.hint ?? "Kéo để vẽ · Nhấn Esc để quay lại công cụ chọn"}
      </span>
      <button
        className="footer-help icon-button"
        title="Phím tắt"
        onClick={onHelp}
      >
        <Keyboard />
      </button>
      <div className="zoom-controls">
        <button
          className="icon-button"
          aria-label="Thu nhỏ"
          title="Thu nhỏ"
          disabled={zoom <= 0.02}
          onClick={() => onZoom(zoom / 1.2)}
        >
          <Minus />
        </button>
        <Dropdown
          title="Mức thu phóng"
          className="zoom-picker"
          side="top"
          label={
            <>
              {Math.round(zoom * 100)}% <ChevronDown size={13} />
            </>
          }
        >
          <button className="menu-row" data-close-menu onClick={onFit}>
            Vừa trang {autoFit && <Check />}
          </button>
          {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((z) => (
            <button
              key={z}
              className="menu-row"
              data-close-menu
              onClick={() => onZoom(z)}
            >
              {Math.round(z * 100)}%{z === zoom && <Check />}
            </button>
          ))}
        </Dropdown>
        <button
          className="icon-button"
          aria-label="Phóng to"
          title="Phóng to"
          disabled={zoom >= 4}
          onClick={() => onZoom(zoom * 1.2)}
        >
          <Plus />
        </button>
        <button
          className="icon-button"
          aria-label="Vừa trang"
          title="Vừa trang (Ctrl/⌘ 0)"
          onClick={onFit}
        >
          <Maximize />
        </button>
      </div>
    </footer>
  );
}
