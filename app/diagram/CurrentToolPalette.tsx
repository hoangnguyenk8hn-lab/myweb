"use client";
import { useState } from "react";
import { BASIC_SHAPES, SHAPE_SECTIONS, COORDINATE_SHAPES } from "./shapes";
import { Dialog } from "./Dialog";
import {
  CopyPlus,
  Search,
  Trash2,
  ChartSpline,
  ChevronRight,
  Keyboard,
  Shapes,
  X,
} from "lucide-react";
import { PLOTS, TOOL_INFO, ToolIcon, ShapeIcon, searchTerm } from "./catalog";
import { Dropdown } from "./EditorControls";
import type { DiagramTool, PlotSettings } from "./types";

const groups = [
  {
    title: "Nét vẽ",
    tools: [
      "line",
      "arrow",
      "curve",
      "curved-arrow",
      "point",
      "polyline",
      "polycurve",
      "freehand",
    ],
  },
  {
    title: "Hình cơ bản",
    tools: BASIC_SHAPES.map((item) => `shape:${item.id}` as const),
    gallery: true,
  },
  {
    title: "Dựng hình",
    tools: ["tangent", "perpendicular", "angle-bisector", "point-reflection"],
  },
] as const;

type Props = {
  activeTool: DiagramTool;
  onSelect: (tool: DiagramTool) => void;
  onImage: () => void;
  onPlot: (kind: PlotSettings["kind"]) => void;
  onHelp: () => void;
  onGallery: () => void;
  onClose: () => void;
};

export function CurrentToolPalette({
  activeTool,
  onSelect,
  onImage,
  onPlot,
  onHelp,
  onGallery,
  onClose,
}: Props) {
  const [tip, setTip] = useState<{ top: number; title: string } | null>(null);
  function showTip(target: EventTarget) {
    const button = (target as Element).closest("button");
    if (
      !button?.closest("#drawing-tools") ||
      !window.matchMedia("(min-width: 1001px) and (hover: hover)").matches
    )
      return;
    const box = button.getBoundingClientRect();
    setTip({
      top: box.top + box.height / 2,
      title: button.title || button.getAttribute("aria-label") || "",
    });
  }
  function action(tool: DiagramTool, named = false) {
    const info = TOOL_INFO[tool]!;
    const title = info.name + (info.key ? ` (${info.key})` : "");
    return (
      <button
        key={tool}
        data-tool={tool}
        title={title}
        aria-label={info.name}
        aria-pressed={activeTool === tool}
        data-close-menu
        className={named ? "palette-row" : "palette-icon"}
        onClick={() => (tool === "image" ? onImage() : onSelect(tool))}
      >
        <ToolIcon tool={tool} size={named ? 18 : 20} />
        {named && (
          <>
            <span>{info.name}</span>
            {info.key && <kbd>{info.key}</kbd>}
          </>
        )}
      </button>
    );
  }
  return (
    <aside
      className="tool-palette"
      id="drawing-tools"
      aria-label="Công cụ vẽ"
      onMouseOver={(e) => showTip(e.target)}
      onMouseOut={() => setTip(null)}
      onPointerDown={() => setTip(null)}
      onFocus={(e) => {
        if (e.target.matches(":focus-visible")) showTip(e.target);
      }}
      onBlur={() => setTip(null)}
      onScrollCapture={() => setTip(null)}
    >
      {tip?.title && (
        <span className="tool-tip" aria-hidden style={{ top: tip.top }}>
          {tip.title}
        </span>
      )}
      <div className="panel-mobile-heading">
        Công cụ
        <button
          className="icon-button"
          aria-label="Đóng công cụ"
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      <div className="palette-scroll">
        <div className="palette-nav">
          {action("select", true)}
          {action("hand", true)}
        </div>
        {groups.map((group) => (
          <section key={group.title} className="tool-section">
            <h2>{group.title}</h2>
            <div className="tool-grid">
              {group.tools.map((tool) => action(tool))}
            </div>
            {"gallery" in group && (
              <button
                aria-label="Thư viện hình"
                onClick={onGallery}
                className="gallery-trigger"
              >
                <Shapes size={15} /> Thư viện
              </button>
            )}
          </section>
        ))}
        <section className="tool-section insert-tools">
          <h2>Chèn</h2>
          {action("plain-text", true)}
          {action("text", true)}
          {action("boxed-text", true)}
          <Dropdown
            className="palette-dropdown"
            title="Hệ tọa độ"
            side="right"
            label={
              <>
                <ToolIcon tool="shape:axis" size={18} />
                <span>Hệ tọa độ</span>
                <ChevronRight size={15} />
              </>
            }
          >
            {COORDINATE_SHAPES.map((shape) =>
              action(`shape:${shape.id}`, true),
            )}
          </Dropdown>
          <Dropdown
            className="palette-dropdown"
            title="Đồ thị"
            side="right"
            label={
              <>
                <ChartSpline size={18} />
                <span>Đồ thị</span>
                <ChevronRight size={15} />
              </>
            }
          >
            {Object.entries(PLOTS).map(([kind, { name, icon: Icon }]) => (
              <button
                key={kind}
                className="palette-row"
                data-close-menu
                onClick={() => onPlot(kind as PlotSettings["kind"])}
              >
                <Icon size={17} />
                {name}
              </button>
            ))}
          </Dropdown>
          {action("image", true)}
        </section>
      </div>
      <div className="palette-footer">
        <button className="palette-row" aria-label="Phím tắt" onClick={onHelp}>
          <Keyboard size={18} />
          <span>Phím tắt</span>
          <kbd>?</kbd>
        </button>
      </div>
    </aside>
  );
}

export function QuickTools({
  activeTool,
  onSelect,
  selected,
  onDuplicate,
  onDelete,
}: Pick<Props, "activeTool" | "onSelect"> & {
  selected: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const editing = selected && activeTool === "select";
  const tools: DiagramTool[] = editing
    ? ["select", "hand", "freehand", "line", "shape:circle"]
    : [
        "select",
        "hand",
        "freehand",
        "line",
        "arrow",
        "shape:rectangle",
        "shape:circle",
        "plain-text",
      ];
  return (
    <div className="quick-tools" role="group" aria-label="Công cụ nhanh">
      {tools.map((tool) => (
        <button
          key={tool}
          data-tool={tool}
          className="icon-button"
          title={TOOL_INFO[tool]?.name}
          aria-label={TOOL_INFO[tool]?.name}
          aria-pressed={activeTool === tool}
          onClick={() => onSelect(tool)}
        >
          <ToolIcon tool={tool} size={19} />
        </button>
      ))}
      {editing && (
        <>
          <span className="mini-divider" />
          <button
            className="icon-button"
            aria-label="Nhân đôi"
            onClick={onDuplicate}
          >
            <CopyPlus />
          </button>
          <button
            className="icon-button danger"
            aria-label="Xóa"
            onClick={onDelete}
          >
            <Trash2 />
          </button>
        </>
      )}
    </div>
  );
}
export function ShapeGallery({
  onSelect,
  onClose,
}: Pick<Props, "onSelect" | "onClose">) {
  const [query, setQuery] = useState("");
  const [section, setSection] = useState("");
  const filter = searchTerm(query);
  const items = SHAPE_SECTIONS.filter(
    (s) => !section || section === s.name,
  ).flatMap((group) =>
    group.items.filter(
      (shape) =>
        !filter || searchTerm(`${shape.label} ${shape.id}`).includes(filter),
    ),
  );
  function choose(id: string) {
    onClose();
    onSelect(`shape:${id}`);
  }
  return (
    <Dialog title="Thư viện hình" className="shape-gallery" onClose={onClose}>
      <div className="gallery-controls">
        <label>
          <Search size={17} />
          <input
            aria-label="Tìm hình"
            placeholder="Tìm hình, ký hiệu, lưu đồ…"
            value={query}
            type="search"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (
                !e.nativeEvent.isComposing &&
                e.key === "Enter" &&
                items.length === 1
              )
                choose(items[0].id);
            }}
          />
          <span aria-live="polite">{items.length} hình</span>
        </label>
        <div role="group" aria-label="Nhóm hình">
          {["", ...SHAPE_SECTIONS.map((s) => s.name)].map((name) => (
            <button
              key={name}
              aria-pressed={section === name}
              onClick={() => setSection(name)}
            >
              {name || "Tất cả"}
            </button>
          ))}
        </div>
      </div>
      <div key={section + filter} className="shape-browser">
        {items.map((shape) => (
          <button
            key={shape.id}
            onClick={() => choose(shape.id)}
            title={shape.label}
            aria-label={shape.label}
            data-tool={`shape:${shape.id}`}
          >
            <ShapeIcon id={shape.id} size={34} />
            <span>{shape.label}</span>
          </button>
        ))}
        {!items.length && (
          <div className="gallery-empty">
            <p>Không tìm thấy hình phù hợp.</p>
            <button
              className="link"
              onClick={() => {
                setQuery("");
                setSection("");
              }}
            >
              Xem tất cả
            </button>
          </div>
        )}
      </div>
      <p className="gallery-hint">
        Chọn hình, sau đó bấm hoặc kéo trên trang để vẽ.
      </p>
    </Dialog>
  );
}
