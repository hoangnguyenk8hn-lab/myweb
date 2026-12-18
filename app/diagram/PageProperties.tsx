import {
  ArrowLeftRight,
  Grid2X2,
  MoreHorizontal,
  Scan,
  Frame,
  Magnet,
  Grid3X3,
} from "lucide-react";
import type { DiagramDocument, GridSettings } from "./types";
import { Dropdown, NumberControl } from "./EditorControls";

type Props = {
  document: DiagramDocument;
  guides: boolean;
  onGuides: (value: boolean) => void;
  onGrid: (patch: Partial<GridSettings>) => void;
  onSize: (width: number, height: number) => void;
};

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

export function PageProperties({
  document: d,
  guides,
  onGuides,
  onGrid,
  onSize,
}: Props) {
  return (
    <>
      <section className="inspector-section">
        <div className="panel-heading">
          <h2 className="property-heading">
            <Frame />
            Trang vẽ
          </h2>
          <Dropdown
            className="page-options"
            title="Khổ trang có sẵn"
            label={<MoreHorizontal size={17} />}
          >
            {(
              [
                ["Tiêu chuẩn", 800, 600],
                ["Màn hình 16∶9", 1280, 720],
                ["Vuông", 900, 900],
                ["A4 dọc", 794, 1123],
                ["A4 ngang", 1123, 794],
              ] as const
            ).map(([name, w, h]) => (
              <button
                key={name}
                className="menu-row"
                data-close-menu
                onClick={() => onSize(w, h)}
              >
                {name}
                <small>
                  {w} × {h}
                </small>
              </button>
            ))}
          </Dropdown>
        </div>
        <div className="size-pair">
          <NumberControl
            label="Chiều rộng trang"
            value={d.width}
            min={50}
            max={10000}
            icon="W"
            unit="px"
            onChange={(width) => onSize(width, d.height)}
          />
          <NumberControl
            label="Chiều cao trang"
            value={d.height}
            min={50}
            max={10000}
            icon="H"
            unit="px"
            onChange={(height) => onSize(d.width, height)}
          />
          <button
            className="icon-button"
            title="Đổi chiều trang"
            aria-label="Đổi chiều trang"
            onClick={() => onSize(d.height, d.width)}
          >
            <ArrowLeftRight />
          </button>
        </div>
      </section>
      <section className="inspector-section">
        <div className="panel-heading">
          <h2 className="property-heading">
            <Grid3X3 />
            Lưới
          </h2>
          <Dropdown
            className="grid-options"
            title="Tùy chỉnh lưới"
            label={<MoreHorizontal size={17} />}
          >
            <Toggle
              label="Lưới chính mỗi 5 ô"
              checked={!!d.grid.major}
              onChange={(major) => onGrid({ major })}
            />
            <Toggle
              label="Chỉ hiện khi chỉnh sửa"
              checked={d.grid.editOnly}
              onChange={(editOnly) => onGrid({ editOnly })}
            />
          </Dropdown>
        </div>
        <div className="segmented grid-pattern">
          <button
            aria-pressed={!d.grid.visible}
            onClick={() => onGrid({ visible: false })}
          >
            <Scan />
            Tắt
          </button>
          <button
            aria-pressed={d.grid.visible && d.grid.pattern === "dots"}
            onClick={() => onGrid({ visible: true, pattern: "dots" })}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              {Array.from({ length: 9 }, (_, i) => (
                <circle
                  key={i}
                  cx={3 + 5 * (i % 3)}
                  cy={3 + 5 * Math.floor(i / 3)}
                  r={1.15}
                  fill="currentColor"
                />
              ))}
            </svg>
            Chấm
          </button>
          <button
            aria-pressed={d.grid.visible && d.grid.pattern !== "dots"}
            onClick={() => onGrid({ visible: true, pattern: "lines" })}
          >
            <Grid2X2 />Ô vuông
          </button>
        </div>
        <div className="setting-row">
          <span>Kích thước ô</span>
          <NumberControl
            label="Kích thước ô"
            value={d.grid.size}
            min={2}
            max={200}
            onChange={(size) => onGrid({ size })}
            unit="px"
          />
        </div>
      </section>
      <section className="inspector-section">
        <h2 className="property-heading">
          <Magnet />
          Hỗ trợ vẽ
        </h2>
        <Toggle
          label="Bắt điểm trên hình"
          checked={d.grid.snapShapes !== false}
          onChange={(snapShapes) => onGrid({ snapShapes })}
        />
        <Toggle
          label="Bám theo lưới"
          checked={d.grid.snap}
          onChange={(snap) => onGrid({ snap })}
        />
        <Toggle
          label="Liên kết hình dựng"
          checked={d.grid.linkedConstructions !== false}
          onChange={(linkedConstructions) => onGrid({ linkedConstructions })}
        />
        <Toggle label="Đường căn giữa" checked={guides} onChange={onGuides} />
      </section>
    </>
  );
}
