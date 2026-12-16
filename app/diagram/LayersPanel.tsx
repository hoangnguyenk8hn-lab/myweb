"use client";
import { memo, useMemo, useState } from "react";
import {
  AlertTriangle,
  Link2,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Layers3,
  LockKeyhole,
  LockKeyholeOpen,
  Pencil,
  Search,
  X,
} from "lucide-react";
import { elementLabel, elementTool, ToolIcon, searchTerm } from "./catalog";
import type { DiagramElement } from "./types";
import type { Arrange } from "./editorCommands";
import { useStableEvent } from "./useStableEvent";
import { Dropdown } from "./EditorControls";

export type LayerChange = Partial<
  Pick<DiagramElement, "hidden" | "locked" | "name">
>;
type Props = {
  elements: DiagramElement[];
  selected: ReadonlySet<string>;
  expanded: boolean;
  onExpand: () => void;
  onSelect: (element: DiagramElement, extend: boolean) => void;
  onChange: (id: string, patch: LayerChange) => void;
  onArrange: (id: string, action: Arrange) => void;
};

export function LayersPanel({
  elements,
  selected,
  expanded,
  onExpand,
  onSelect,
  onChange,
  onArrange,
}: Props) {
  const [query, setQuery] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const select = useStableEvent(onSelect);
  const change = useStableEvent(onChange);
  const arrange = useStableEvent(onArrange);
  const rows = useMemo(() => {
    const term = searchTerm(query);
    return elements
      .filter((e) => !term || searchTerm(elementLabel(e)).includes(term))
      .reverse();
  }, [elements, query]);
  return (
    <section className="layers" aria-label="Các lớp">
      <div className="panel-heading">
        <button
          className="layer-toggle"
          onClick={onExpand}
          aria-expanded={expanded}
          title={expanded ? "Hiện thuộc tính" : "Mở rộng danh sách lớp"}
        >
          <Layers3 size={16} /> Lớp{" "}
          <span className="count">{elements.length}</span>
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
        <Dropdown
          title="Tìm lớp"
          label={<Search size={15} />}
          className="layer-search"
          side="left"
        >
          <label>
            <Search size={15} />
            <input
              autoFocus
              placeholder="Tìm theo tên"
              aria-label="Tên lớp cần tìm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </Dropdown>
      </div>
      {query && (
        <button className="filter-chip" onClick={() => setQuery("")}>
          {query}
          <X size={14} />
        </button>
      )}
      <div className="layer-list">
        {!rows.length && (
          <p className="muted">
            {query ? "Không tìm thấy lớp." : "Các hình bạn vẽ sẽ hiện ở đây."}
          </p>
        )}
        {rows.map((e) => (
          <LayerRow
            key={e.id}
            e={e}
            selected={selected.has(e.id)}
            renaming={renaming === e.id}
            setRenaming={setRenaming}
            onSelect={select}
            onChange={change}
            onArrange={arrange}
          />
        ))}
      </div>
    </section>
  );
}

const LayerRow = memo(function LayerRow({
  e,
  selected,
  renaming,
  setRenaming,
  onSelect,
  onArrange,
  onChange,
}: Pick<Props, "onSelect" | "onArrange" | "onChange"> & {
  e: DiagramElement;
  selected: boolean;
  renaming: boolean;
  setRenaming: (id: string | null) => void;
}) {
  const name = elementLabel(e);
  return (
    <div
      className="layer-row"
      key={e.id}
      data-selected={selected}
      data-hidden={!!e.hidden}
    >
      <span
        className="layer-symbol"
        style={{
          color:
            e.textColor ??
            (e.style.stroke === "transparent" ? "#697184" : e.style.stroke),
        }}
      >
        {e.unresolved ? (
          <AlertTriangle
            size={16}
            color="var(--danger)"
            aria-label="Chưa có nghiệm"
          />
        ) : e.link ? (
          <Link2 size={16} aria-label="Hình có liên kết" />
        ) : (
          <ToolIcon tool={elementTool(e)} size={16} />
        )}
      </span>
      {renaming ? (
        <input
          aria-label="Tên lớp"
          maxLength={120}
          autoFocus
          defaultValue={name}
          onFocus={(ev) => ev.target.select()}
          onBlur={(ev) => {
            if (!ev.target.dataset.cancel)
              onChange(e.id, { name: ev.target.value.trim() || undefined });
            setRenaming(null);
          }}
          onKeyDown={(ev) => {
            if (ev.key === "Escape") ev.currentTarget.dataset.cancel = "true";
            if (ev.key === "Enter" || ev.key === "Escape")
              ev.currentTarget.blur();
          }}
        />
      ) : (
        <button
          className="layer-name"
          title={name}
          aria-pressed={selected}
          disabled={e.hidden}
          onDoubleClick={() => setRenaming(e.id)}
          onClick={(ev) => onSelect(e, ev.shiftKey || ev.metaKey || ev.ctrlKey)}
        >
          {name}
        </button>
      )}
      <Dropdown
        title={`Tùy chọn lớp ${name}`}
        side="left"
        className="layer-actions"
        label={<span aria-hidden>···</span>}
      >
        <button
          className="menu-row"
          data-close-menu
          onClick={() => setRenaming(e.id)}
        >
          <Pencil />
          Đổi tên
        </button>
        <button
          className="menu-row"
          disabled={e.locked}
          data-close-menu
          onClick={() => onArrange(e.id, "forward")}
        >
          <ArrowUp />
          Đưa lên một lớp
        </button>
        <button
          className="menu-row"
          disabled={e.locked}
          data-close-menu
          onClick={() => onArrange(e.id, "backward")}
        >
          <ArrowDown />
          Đưa xuống một lớp
        </button>
      </Dropdown>
      <button
        className="icon-button layer-lock"
        title={e.locked ? "Mở khóa" : "Khóa"}
        aria-label={`${e.locked ? "Mở khóa" : "Khóa"} ${name}`}
        aria-pressed={!!e.locked}
        onClick={() => onChange(e.id, { locked: !e.locked })}
      >
        {e.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
      </button>
      <button
        className="icon-button layer-eye"
        title={e.hidden ? "Hiện lớp" : "Ẩn lớp"}
        aria-label={`${e.hidden ? "Hiện" : "Ẩn"} ${name}`}
        aria-pressed={!e.hidden}
        onClick={() => onChange(e.id, { hidden: !e.hidden })}
      >
        {e.hidden ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
});
