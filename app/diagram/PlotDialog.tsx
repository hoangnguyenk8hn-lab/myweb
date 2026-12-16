"use client";
import { useDeferredValue, useMemo, useState } from "react";
import { Maximize2 } from "lucide-react";
import { PLOTS } from "./catalog";
import { Dialog } from "./Dialog";
import { Toggle } from "./PageProperties";
import { DEFAULT_PLOT, checkPlot, parsePlotData } from "./plotting";
import { PlotGraphic } from "./PlotGraphic";
import type { PlotSettings } from "./types";

const defaults = {
  function: "x^2",
  parametric: "3*cos(t)\n3*sin(t)",
  surface: "sin(x)*cos(y)",
};
type Kind = PlotSettings["kind"];
type Numeric = "xMin" | "xMax" | "yMin" | "yMax" | "tMin" | "tMax";

export function PlotDialog({
  initial = DEFAULT_PLOT,
  onApply,
  onClose,
}: {
  initial?: PlotSettings;
  onApply: (settings: PlotSettings) => void;
  onClose: () => void;
}) {
  const [s, set] = useState(initial);
  const [formulas, setFormulas] = useState<Record<string, string>>({
    ...defaults,
    [initial.kind]: initial.expressions.join("\n"),
  });
  const [data, setData] = useState(
    initial.data.map((p) => p.x + ", " + p.y).join("\n"),
  );
  const [axis, setAxis] = useState<Record<Numeric, string>>({
    xMin: String(initial.xMin),
    xMax: String(initial.xMax),
    yMin: String(initial.yMin),
    yMax: String(initial.yMax),
    tMin: String(initial.tMin ?? 0),
    tMax: String(initial.tMax ?? 2 * Math.PI),
  });
  const formula = Object.hasOwn(defaults, s.kind);
  const result = useMemo(() => {
    try {
      const values = { ...s };
      if (s.kind !== "pie") {
        for (const key of Object.keys(axis) as Numeric[]) {
          if (key.startsWith("t") && s.kind !== "parametric") continue;
          if (!axis[key].trim())
            throw new Error("Hãy nhập đủ giới hạn của các trục.");
          values[key] = Number(axis[key].replace(",", "."));
        }
      }
      if (formula)
        values.expressions = formulas[s.kind]
          .split("\n")
          .map((expr) => expr.trim())
          .filter(Boolean);
      else values.data = parsePlotData(data);
      checkPlot(values);
      return { settings: values };
    } catch (err) {
      return {
        error:
          err instanceof Error ? err.message : "Kiểm tra lại dữ liệu đồ thị.",
      };
    }
  }, [s, axis, formulas, data, formula]);
  const preview = useDeferredValue(result.settings);
  const setRange = (key: Numeric, label: string) => (
    <label key={key}>
      {label}
      <input
        inputMode="decimal"
        aria-label={label}
        value={axis[key]}
        onChange={(e) => setAxis({ ...axis, [key]: e.target.value })}
      />
    </label>
  );
  function fitData() {
    if (!result.settings) return;
    const x = result.settings.data.map((p) => p.x),
      y = result.settings.data.map((p) => p.y);
    if (s.kind === "area" || s.kind === "bar") y.push(0);
    const xMin = Math.min(...x),
      xMax = Math.max(...x),
      yMin = Math.min(...y),
      yMax = Math.max(...y);
    const dx = (xMax - xMin) * 0.1 || 1,
      dy = (yMax - yMin) * 0.1 || 1;
    const fmt = (v: number) => String(+v.toPrecision(9));
    setAxis({
      ...axis,
      xMin: fmt(xMin - dx),
      xMax: fmt(xMax + dx),
      yMin: fmt(yMin - dy),
      yMax: fmt(yMax + dy),
    });
  }

  return (
    <Dialog title="Thiết lập đồ thị" onClose={onClose} className="plot-dialog">
      <div className="plot-dialog-body">
        <div className="plot-config">
          <label>
            Loại đồ thị
            <select
              value={s.kind}
              onChange={(e) => set({ ...s, kind: e.target.value as Kind })}
            >
              {Object.entries(PLOTS).map(([id, { name }]) => (
                <option value={id} key={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {formula ? (
            <>
              <label>
                Biểu thức
                <textarea
                  spellCheck={false}
                  aria-label="Biểu thức"
                  value={formulas[s.kind]}
                  onChange={(e) =>
                    setFormulas({ ...formulas, [s.kind]: e.target.value })
                  }
                />
              </label>
              <p className="muted">
                {s.kind === "parametric"
                  ? "Nhập x(t) và y(t) trên hai dòng. Góc được tính bằng radian."
                  : s.kind === "surface"
                    ? "Nhập một biểu thức z theo x và y, ví dụ sin(x) * cos(y)."
                    : "Mỗi dòng một hàm theo x. Có thể dùng x², 2x, sin(x), sqrt(x), ln(x), π."}
              </p>
            </>
          ) : (
            <>
              <label>
                Các điểm (x, y)
                <textarea
                  spellCheck={false}
                  aria-label="Dữ liệu"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                />
              </label>
              <p className="muted">
                Mỗi dòng hai số, cách nhau bằng dấu phẩy hoặc tab. Dùng dấu chấm
                thập phân.
              </p>
            </>
          )}
          {s.kind !== "pie" && (
            <>
              <div className="panel-heading">
                <h3>Giới hạn</h3>
                {!formula && (
                  <button
                    className="link"
                    disabled={!result.settings}
                    onClick={fitData}
                  >
                    <Maximize2 size={13} /> Khớp dữ liệu
                  </button>
                )}
              </div>
              <div className="field-grid">
                {setRange("xMin", "X nhỏ nhất")}
                {setRange("xMax", "X lớn nhất")}
                {setRange("yMin", "Y nhỏ nhất")}
                {setRange("yMax", "Y lớn nhất")}
                {s.kind === "parametric" && (
                  <>
                    {setRange("tMin", "t bắt đầu")}
                    {setRange("tMax", "t kết thúc")}
                  </>
                )}
              </div>
              {s.kind === "surface" ? (
                <>
                  <label>
                    Góc xoay · {s.azimuth ?? 45}°
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={s.azimuth ?? 45}
                      onChange={(e) => set({ ...s, azimuth: +e.target.value })}
                    />
                  </label>
                  <label>
                    Góc nâng · {s.elevation ?? 28}°
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      value={s.elevation ?? 28}
                      onChange={(e) =>
                        set({ ...s, elevation: +e.target.value })
                      }
                    />
                  </label>
                </>
              ) : (
                <div className="plot-toggles">
                  <Toggle
                    label="Trục"
                    checked={s.axes}
                    onChange={(axes) => set({ ...s, axes })}
                  />
                  <Toggle
                    label="Lưới"
                    checked={s.grid}
                    onChange={(grid) => set({ ...s, grid })}
                  />
                  <Toggle
                    label="Số"
                    checked={s.numbers}
                    onChange={(numbers) => set({ ...s, numbers })}
                  />
                </div>
              )}
            </>
          )}
        </div>
        <div className="plot-preview">
          {preview ? (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-label="Xem trước đồ thị"
              role="img"
            >
              <PlotGraphic
                settings={preview}
                id="dialog-preview"
                aspect={320 / 230}
              />
            </svg>
          ) : (
            <span>Chỉnh dữ liệu để xem đồ thị.</span>
          )}
        </div>
      </div>
      {result.error && (
        <p role="alert" className="error-message">
          {result.error}
        </p>
      )}
      <footer className="dialog-actions">
        <button className="secondary" onClick={onClose}>
          Hủy
        </button>
        <button
          className="primary"
          disabled={!result.settings}
          onClick={() => {
            if (!result.settings) return;
            onApply(result.settings);
            onClose();
          }}
        >
          Áp dụng
        </button>
      </footer>
    </Dialog>
  );
}
