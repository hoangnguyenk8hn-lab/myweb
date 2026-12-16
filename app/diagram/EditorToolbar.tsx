"use client";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Copy,
  Group,
  Italic,
  LockKeyhole,
  LockKeyholeOpen,
  RotateCw,
  Trash2,
  Ungroup,
} from "lucide-react";
import { DEFAULT_INK, type InkOptions } from "./inkStroke";
import { ColorControl } from "./ColorPicker";
import { MarkerPicker, NumberControl, SizeSlider } from "./EditorControls";
import { Toggle } from "./PageProperties";
import { TOOL_INFO, elementLabel } from "./catalog";
import type { Command } from "./editorCommands";
import { DEFAULT_INTERSECTION_MARKER_SIZE } from "./intersections";
import {
  isExtendedLineIntersectionPair,
  supportsExtendedLineIntersection,
} from "./intersectionPairs";
import { isRightAngleMarker } from "./lineMarkers";
import {
  acceptsLabel,
  geometryFields,
  changeGeometryField,
  DEFAULT_POINT_SIZE,
  elementShapeId,
  isCurve,
  isPointElement,
  LINE_TYPES,
  TEXT_TYPES,
} from "./sceneGeometry";
import { isEllipseArc } from "./shapes";
import type { DiagramElement, ElementStyle } from "./types";

type Patch = (update: Partial<DiagramElement>) => void;
type Props = {
  selected: DiagramElement[];
  onStyle: (patch: Partial<ElementStyle>) => void;
  onPatch: Patch;
  onCommand: (command: Command) => void;
};

const alignment = [
  ["left", "Căn trái", AlignStartVertical],
  ["center", "Căn giữa theo chiều ngang", AlignCenterVertical],
  ["right", "Căn phải", AlignEndVertical],
  ["top", "Căn trên", AlignStartHorizontal],
  ["middle", "Căn giữa theo chiều dọc", AlignCenterHorizontal],
  ["bottom", "Căn dưới", AlignEndHorizontal],
  ["horizontal", "Phân bố ngang", AlignHorizontalDistributeCenter],
  ["vertical", "Phân bố dọc", AlignVerticalDistributeCenter],
] as const;

function Position({ e, patch }: { e: DiagramElement; patch: Patch }) {
  const fields = geometryFields(e);
  const line = LINE_TYPES.has(e.type);
  const point = isPointElement(e);
  const id = elementShapeId(e);
  const arc = isEllipseArc(id, e.parameters);
  const sides: Record<string, number> = {
    "regular-polygon": 5,
    star: 5,
    hexagon: 6,
    octagon: 8,
    decagon: 10,
    pentagon: 5,
  };
  return (
    <section className="inspector-section">
      <h3>{point ? "Tọa độ" : "Vị trí và kích thước"}</h3>
      <div className="field-grid">
        <NumberControl
          label="Vị trí X"
          value={fields.x}
          onChange={(value) => patch(changeGeometryField(e, "x", value))}
          icon="X"
        />
        <NumberControl
          label="Vị trí Y"
          value={fields.y}
          onChange={(value) => patch(changeGeometryField(e, "y", value))}
          icon="Y"
        />
        {!point && (
          <>
            <NumberControl
              label="Chiều rộng"
              value={fields.width}
              min={line ? -10000 : 1}
              max={10000}
              onChange={(value) =>
                patch(changeGeometryField(e, "width", value))
              }
              icon="W"
            />
            <NumberControl
              label="Chiều cao"
              value={fields.height}
              min={line ? -10000 : 1}
              max={10000}
              onChange={(value) =>
                patch(changeGeometryField(e, "height", value))
              }
              icon="H"
            />
            {(!line || e.boxed) && (
              <>
                <NumberControl
                  label="Góc xoay"
                  value={e.rotation}
                  onChange={(rotation) => patch({ rotation })}
                  min={-360}
                  max={360}
                  icon={<RotateCw size={14} />}
                  unit="°"
                />
                <NumberControl
                  label="Độ nghiêng"
                  value={e.skewX ?? 0}
                  onChange={(skewX) => patch({ skewX })}
                  min={-80}
                  max={80}
                  icon="Nghiêng"
                  unit="°"
                />
              </>
            )}
          </>
        )}
      </div>
      {Object.hasOwn(sides, id) && (
        <div className="setting-row">
          Số cạnh
          <NumberControl
            label="Số cạnh"
            value={e.parameters?.sides ?? sides[id]}
            min={3}
            max={100}
            onChange={(sides) =>
              patch({
                parameters: { ...e.parameters, sides: Math.round(sides) },
              })
            }
          />
        </div>
      )}
      {["circle", "ellipse"].includes(id) && (
        <>
          <Toggle
            label="Chuyển thành cung"
            checked={arc}
            onChange={(active) =>
              patch({
                parameters: {
                  arcStart: 30,
                  arcEnd: 330,
                  ...e.parameters,
                  arc: active ? 1 : 0,
                },
              })
            }
          />
          {arc && (
            <div className="field-grid">
              <NumberControl
                label="Góc bắt đầu"
                icon="Đầu"
                unit="°"
                value={e.parameters?.arcStart ?? 30}
                min={0}
                max={359}
                onChange={(arcStart) =>
                  patch({ parameters: { ...e.parameters, arcStart } })
                }
              />
              <NumberControl
                label="Góc kết thúc"
                icon="Cuối"
                unit="°"
                value={e.parameters?.arcEnd ?? 330}
                min={0}
                max={359}
                onChange={(arcEnd) =>
                  patch({ parameters: { ...e.parameters, arcEnd } })
                }
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}

function LineProperties({ e, patch }: { e: DiagramElement; patch: Patch }) {
  const arrow = e.type === "arrow" || e.type === "curved-arrow";
  const size = (e.markerSize ?? 9) / 10;
  return (
    <section className="inspector-section">
      <h3>Đường và ký hiệu</h3>
      <div className="segmented">
        <button
          aria-pressed={!isCurve(e)}
          onClick={() => patch({ type: arrow ? "arrow" : "line" })}
        >
          Thẳng
        </button>
        <button
          aria-pressed={isCurve(e)}
          onClick={() => patch({ type: arrow ? "curved-arrow" : "curve" })}
        >
          Cong
        </button>
      </div>
      <div className="marker-row">
        <MarkerPicker
          label="Đầu"
          value={e.startHead ?? "none"}
          size={e.startMarkerSize ?? size}
          onChange={(startHead) => patch({ startHead })}
          onSizeChange={(startMarkerSize) => patch({ startMarkerSize })}
        />
        <MarkerPicker
          label="Giữa"
          value={e.midHead ?? "none"}
          size={e.midMarkerSize ?? size}
          onChange={(midHead) => patch({ midHead })}
          onSizeChange={(midMarkerSize) => patch({ midMarkerSize })}
        />
        <MarkerPicker
          label="Cuối"
          value={e.rightAngle?.marker ?? e.endHead ?? "none"}
          size={e.endMarkerSize ?? size}
          onChange={(endHead) =>
            e.rightAngle && isRightAngleMarker(endHead)
              ? patch({
                  endHead: "none",
                  rightAngle: { ...e.rightAngle, marker: endHead },
                })
              : patch({ endHead, rightAngle: undefined })
          }
          onSizeChange={(endMarkerSize) => patch({ endMarkerSize })}
        />
      </div>
      <Toggle
        label="Khung xoay và co giãn"
        checked={!!e.boxed}
        onChange={(boxed) => patch({ boxed })}
      />
      <Toggle
        label="Ngắt đường"
        checked={!!e.breakSize}
        onChange={(on) => patch({ breakSize: on ? 18 : 0 })}
      />
      {!!e.breakSize && (
        <div className="field-grid">
          <NumberControl
            label="Khoảng ngắt"
            value={e.breakSize}
            min={0}
            max={100}
            icon="Rộng"
            unit="px"
            onChange={(breakSize) => patch({ breakSize })}
          />
          <NumberControl
            label="Vị trí ngắt"
            value={e.breakPosition ?? 50}
            min={5}
            max={95}
            icon="Vị trí"
            unit="%"
            onChange={(breakPosition) => patch({ breakPosition })}
          />
        </div>
      )}
    </section>
  );
}

function IntersectionProperties({
  selected,
  onPatch: patch,
  onCommand,
}: Omit<Props, "onStyle">) {
  const e = selected[0];
  const extended =
    selected.length === 2 && selected.every(supportsExtendedLineIntersection);
  const active =
    extended && isExtendedLineIntersectionPair(selected[0], selected[1]);
  return (
    <section className="inspector-section">
      <h3>Giao điểm</h3>
      {extended && (
        <button
          className="secondary wide"
          onClick={() => onCommand("extended-line-intersection")}
        >
          {active ? "Bỏ giao điểm kéo dài" : "Giao hai đường kéo dài"}
        </button>
      )}
      <Toggle
        label="Đánh dấu giao điểm"
        checked={selected.every(
          (item) =>
            !!item.intersection &&
            item.intersectionWith === undefined &&
            !item.blockIntersection,
        )}
        onChange={(intersection) =>
          patch({
            intersection,
            intersectionWith: undefined,
            blockIntersection: false,
          })
        }
      />
      {e.intersection && !e.blockIntersection && (
        <>
          <div className="segmented intersection-symbols">
            {(["circle", "dot", "cross"] as const).map((kind) => (
              <button
                key={kind}
                aria-label={
                  { circle: "Vòng tròn", dot: "Chấm tròn", cross: "Dấu chéo" }[
                    kind
                  ]
                }
                aria-pressed={
                  !e.intersectionHidden &&
                  (e.intersectionKind ?? "circle") === kind
                }
                onClick={() =>
                  patch({ intersectionKind: kind, intersectionHidden: false })
                }
              >
                {{ circle: "○", dot: "●", cross: "×" }[kind]}
              </button>
            ))}
            <button
              title="Chỉ bắt điểm"
              aria-pressed={!!e.intersectionHidden}
              onClick={() => patch({ intersectionHidden: true })}
            >
              ∅
            </button>
          </div>
          {!e.intersectionHidden && (
            <SizeSlider
              label="Cỡ giao điểm"
              value={Math.max(
                0.1,
                Math.min(
                  2,
                  e.intersectionMarkerSize ??
                    (e.intersectionSize === undefined
                      ? DEFAULT_INTERSECTION_MARKER_SIZE
                      : e.intersectionSize / 4),
                ),
              )}
              onChange={(intersectionMarkerSize) =>
                patch({ intersectionMarkerSize })
              }
            />
          )}
        </>
      )}
      <Toggle
        label="Chặn giao điểm"
        checked={!!e.blockIntersection}
        onChange={(blockIntersection) =>
          patch({ blockIntersection, intersection: false })
        }
      />
    </section>
  );
}

function Typography({
  e,
  patch,
  onEdit,
}: {
  e: DiagramElement;
  patch: Patch;
  onEdit: () => void;
}) {
  const attached = acceptsLabel(e);
  const math = (e.textMode ?? (e.type === "text" ? "math" : "text")) === "math";
  return (
    <section className="inspector-section">
      <div className="panel-heading">
        <h3>{attached ? "Nhãn" : math ? "Công thức" : "Văn bản"}</h3>
        <button className="link" onClick={onEdit}>
          {attached ? "Sửa nhãn" : "Chỉnh sửa"}
        </button>
      </div>
      <div className="setting-row">
        <span>Màu chữ</span>
        <ColorControl
          label="Màu chữ"
          kind="text"
          value={e.textColor ?? "#000000"}
          onChange={(textColor) => patch({ textColor })}
        />
      </div>
      <div className="setting-row">
        {math ? (
          <span>Cỡ chữ</span>
        ) : (
          <div className="inline-actions">
            <button
              className="icon-button"
              title="In đậm"
              aria-pressed={!!e.bold}
              onClick={() => patch({ bold: !e.bold })}
            >
              <Bold />
            </button>
            <button
              className="icon-button"
              title="In nghiêng"
              aria-pressed={!!e.italic}
              onClick={() => patch({ italic: !e.italic })}
            >
              <Italic />
            </button>
          </div>
        )}
        <NumberControl
          label="Cỡ chữ"
          value={e.fontSize ?? 17}
          min={6}
          max={180}
          unit="px"
          onChange={(fontSize) => patch({ fontSize })}
        />
      </div>
      {attached ? (
        <button
          className="link"
          onClick={() => patch({ text: undefined, textMode: undefined })}
        >
          Xóa nhãn
        </button>
      ) : (
        <label className="setting-row">
          Khung chữ
          <select
            value={
              e.textBorder ?? (e.type === "boxed-text" ? "rectangle" : "none")
            }
            onChange={(ev) =>
              patch({
                textBorder: ev.target.value as DiagramElement["textBorder"],
              })
            }
          >
            <option value="none">Không</option>
            <option value="rectangle">Chữ nhật</option>
            <option value="ellipse">Elip</option>
            <option value="circle">Tròn</option>
          </select>
        </label>
      )}
    </section>
  );
}

export function EditorToolbar({
  selected,
  onStyle: style,
  onPatch: patch,
  onCommand: run,
}: Props) {
  const e = selected[0];
  const single = selected.length === 1;
  const locked = selected.some((e) => e.locked);
  const line = LINE_TYPES.has(e.type),
    point = isPointElement(e);
  const grouped =
    e.groupId && selected.every((item) => item.groupId === e.groupId);
  return (
    <>
      <section className="inspector-section selection-top">
        <div className="panel-heading">
          <h2 title={elementLabel(e)}>
            {single ? elementLabel(e) : `${selected.length} đối tượng`}
          </h2>
          <button
            className="icon-button"
            title={locked ? "Mở khóa" : "Khóa"}
            onClick={() => run(locked ? "unlock" : "lock")}
          >
            {locked ? <LockKeyhole /> : <LockKeyholeOpen />}
          </button>
        </div>
        <div className="action-strip">
          <button title="Nhân đôi" onClick={() => run("duplicate")}>
            <Copy />
          </button>
          <button
            title="Đưa lên trên cùng"
            disabled={locked}
            onClick={() => run("front")}
          >
            <ArrowUpToLine />
          </button>
          <button
            title="Đưa xuống dưới cùng"
            disabled={locked}
            onClick={() => run("back")}
          >
            <ArrowDownToLine />
          </button>
          {(!single || grouped) && (
            <button
              disabled={locked}
              title={grouped ? "Rã nhóm" : "Nhóm"}
              onClick={() => run(grouped ? "ungroup" : "group")}
            >
              {grouped ? <Ungroup /> : <Group />}
            </button>
          )}
          <button
            className="danger"
            title="Xóa đối tượng"
            disabled={locked}
            onClick={() => run("delete")}
          >
            <Trash2 />
          </button>
        </div>
      </section>
      {locked ? (
        <section className="inspector-section">
          <p className="muted">Mở khóa để sửa đối tượng đã chọn.</p>
        </section>
      ) : (
        <>
          {single && e.link && (
            <section className="inspector-section">
              <div className="panel-heading">
                <h3>{TOOL_INFO[e.link.kind]?.name}</h3>
                <button
                  className="link"
                  onClick={() =>
                    patch({ link: undefined, unresolved: undefined })
                  }
                >
                  Tách liên kết
                </button>
              </div>
              {e.unresolved ? (
                <p className="error-message">
                  Chưa có nghiệm. Hãy di chuyển hình gốc hoặc tách liên kết để
                  giữ vị trí hợp lệ gần nhất.
                </p>
              ) : (
                <p className="muted">
                  Tự cập nhật theo hình gốc. Chỉnh trực tiếp vị trí hoặc kích
                  thước sẽ tách liên kết.
                </p>
              )}
            </section>
          )}
          {!single && (
            <section className="inspector-section">
              <h3>Căn chỉnh</h3>
              <div className="align-grid">
                {alignment.map(([key, label, Icon]) => (
                  <button
                    key={key}
                    aria-label={label}
                    title={label}
                    disabled={
                      selected.length < 3 &&
                      (key === "horizontal" || key === "vertical")
                    }
                    onClick={() => run(`align-${key}`)}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
            </section>
          )}
          {single && acceptsLabel(e) && !e.text && (
            <section className="inspector-section">
              <div className="panel-heading">
                <h3>Nhãn</h3>
                <div className="inline-actions">
                  <button className="link" onClick={() => run("edit-text")}>
                    Thêm nhãn
                  </button>
                  <button
                    className="icon-button"
                    title="Thêm công thức vào hình"
                    aria-label="Thêm công thức vào hình"
                    onClick={() => run("label-math")}
                  >
                    ƒx
                  </button>
                </div>
              </div>
            </section>
          )}
          {single &&
            (TEXT_TYPES.has(e.type) || (acceptsLabel(e) && !!e.text)) && (
              <Typography e={e} patch={patch} onEdit={() => run("edit-text")} />
            )}
          {single && e.type === "plot" && (
            <section className="inspector-section">
              <button
                className="secondary wide"
                onClick={() => run("edit-plot")}
              >
                Chỉnh sửa đồ thị
              </button>
            </section>
          )}
          <section className="inspector-section">
            <h3>Kiểu dáng</h3>
            {(!single || !["image", "plot"].includes(e.type)) && (
              <>
                <div className="setting-row">
                  <span>{point ? "Màu điểm" : "Màu nét"}</span>
                  <ColorControl
                    label="Màu nét"
                    value={e.style.stroke}
                    onChange={(stroke) => style({ stroke })}
                  />
                </div>
                {point && single ? (
                  <SizeSlider
                    label="Cỡ điểm"
                    value={e.pointSize ?? DEFAULT_POINT_SIZE}
                    onChange={(pointSize) => patch({ pointSize })}
                  />
                ) : (
                  <>
                    {(!single || (!line && e.type !== "freehand")) && (
                      <div className="setting-row">
                        <span>Màu tô</span>
                        <ColorControl
                          label="Màu tô"
                          kind="fill"
                          value={e.style.fill}
                          paint={e.style.fillPaint}
                          onPaintChange={(fillPaint) => style({ fillPaint })}
                          onChange={(fill) =>
                            style({ fill, fillPaint: undefined })
                          }
                        />
                      </div>
                    )}
                    <div className="setting-row">
                      Độ dày
                      <NumberControl
                        label="Độ dày nét"
                        value={e.style.strokeWidth}
                        min={0}
                        max={100}
                        unit="px"
                        step={0.1}
                        onChange={(strokeWidth) => style({ strokeWidth })}
                      />
                    </div>
                    <div className="segmented dash-choice">
                      {(["solid", "dashed", "dotted"] as const).map((dash) => (
                        <button
                          key={dash}
                          title={
                            {
                              solid: "Nét liền",
                              dashed: "Nét đứt",
                              dotted: "Nét chấm",
                            }[dash]
                          }
                          aria-pressed={e.style.dash === dash}
                          onClick={() => style({ dash })}
                        >
                          <svg width="36" height="12">
                            <path
                              d="M1 6H35"
                              stroke="currentColor"
                              strokeWidth={1.8}
                              strokeLinecap="round"
                              strokeDasharray={
                                {
                                  solid: undefined,
                                  dashed: "5 4",
                                  dotted: "1 5",
                                }[dash]
                              }
                            />
                          </svg>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
            <label className="size-slider">
              Độ đục
              <input
                type="range"
                aria-label="Độ đục"
                min={0}
                max={100}
                value={Math.round(e.style.opacity * 100)}
                onChange={(ev) =>
                  style({ opacity: Number(ev.target.value) / 100 })
                }
              />
              <output>{Math.round(e.style.opacity * 100)}%</output>
            </label>
          </section>
          {single && line && <LineProperties e={e} patch={patch} />}
          {single && <Position e={e} patch={patch} />}
          <IntersectionProperties
            selected={selected}
            onPatch={patch}
            onCommand={run}
          />
        </>
      )}
    </>
  );
}

export function InkProperties({
  ink,
  onChange,
}: {
  ink: InkOptions;
  onChange: (patch: Partial<InkOptions>) => void;
}) {
  return (
    <section className="inspector-section ink-options">
      <div className="panel-heading">
        <h2>Bút vẽ</h2>
        <button className="link" onClick={() => onChange(DEFAULT_INK)}>
          Đặt lại
        </button>
      </div>
      <svg
        viewBox="0 0 200 66"
        className="ink-preview"
        aria-label="Nét bút mẫu"
      >
        <path
          d="M18 40C40 10 65 13 47 36S48 54 67 33Q89 9 78 35T101 34C130 4 101 58 132 41Q156 30 181 34"
          fill="none"
          stroke={ink.stroke}
          opacity={ink.opacity}
          strokeWidth={Math.min(ink.strokeWidth, 22)}
          strokeLinecap="round"
        />
      </svg>
      <div className="setting-row">
        <span>Màu bút</span>
        <ColorControl
          label="Màu bút"
          value={ink.stroke}
          onChange={(stroke) => onChange({ stroke })}
        />
      </div>
      <div className="setting-row">
        Độ dày
        <NumberControl
          label="Độ dày bút"
          value={ink.strokeWidth}
          min={0.25}
          max={48}
          unit="px"
          step={0.25}
          onChange={(strokeWidth) => onChange({ strokeWidth })}
        />
      </div>
      <div className="segmented ink-width">
        {[1, 2.5, 4, 7, 12].map((strokeWidth) => (
          <button
            key={strokeWidth}
            aria-pressed={ink.strokeWidth === strokeWidth}
            title={strokeWidth + " px"}
            onClick={() => onChange({ strokeWidth })}
          >
            <span
              style={{
                background: ink.stroke,
                width: strokeWidth + 2,
                height: strokeWidth + 2,
              }}
            />
          </button>
        ))}
      </div>
      <label className="size-slider">
        Độ đục
        <input
          type="range"
          aria-label="Độ đục của bút"
          min={5}
          max={100}
          value={Math.round(ink.opacity * 100)}
          onChange={(e) => onChange({ opacity: Number(e.target.value) / 100 })}
        />
        <output>{Math.round(ink.opacity * 100)}%</output>
      </label>
      <Toggle
        label="Làm mượt nét vẽ"
        checked={ink.smooth}
        onChange={(smooth) => onChange({ smooth })}
      />
      <p className="muted">
        Thiết lập áp dụng cho nét tiếp theo. Chuyển sang Chọn để sửa nét đã vẽ.
      </p>
    </section>
  );
}
