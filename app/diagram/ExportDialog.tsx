"use client";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Download, LoaderCircle, Printer } from "lucide-react";
import {
  allowedImageSize,
  DEFAULT_IMAGE_OPTIONS,
  exportImage,
  exportRegion,
  svgString,
  type ImageOptions,
} from "./currentExporters";
import { Dialog } from "./Dialog";
import { Toggle } from "./PageProperties";
import type { DiagramDocument, DiagramElement } from "./types";

type Preview = {
  options: ImageOptions;
  svg: string;
  url: string;
  error?: string;
};

export function ExportDialog({
  onClose,
  drawing,
  selected,
  svgRef,
  title,
  onSuccess,
  printing = false,
}: {
  printing?: boolean;
  onClose: () => void;
  drawing: DiagramDocument;
  selected: DiagramElement[];
  svgRef: RefObject<SVGSVGElement | null>;
  title: string;
  onSuccess: (message: string) => void;
}) {
  const [options, setOptions] = useState<ImageOptions>(() =>
    printing
      ? { ...DEFAULT_IMAGE_OPTIONS, format: "svg" }
      : DEFAULT_IMAGE_OPTIONS,
  );
  const [paper, setPaper] = useState("a4");
  const [printReady, setPrintReady] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bounds = useMemo(() => {
    try {
      return { region: exportRegion(drawing, options.selection) };
    } catch {
      return {
        region: exportRegion(drawing),
        error: "Không tìm thấy đối tượng để xuất.",
      };
    }
  }, [drawing, options.selection]);
  const { region } = bounds;
  const { width, height } = region;
  const vector = options.format === "svg";
  const originalSize = paper === "original";
  const pageSize = originalSize
    ? `${width}px ${height}px`
    : `${paper} ${width > height ? "landscape" : "portrait"}`;
  const allowed = (n: number) => allowedImageSize(width, height, n);
  const change = (update: Partial<ImageOptions>) => {
    setOptions({ ...options, ...update });
    setError("");
  };
  const invalid = !vector && !allowed(options.scale);

  // Download exactly the SVG shown here. An older asynchronous image lookup
  // cannot replace the preview of a later selection or transparency change.
  useEffect(() => {
    let obsolete = false,
      url = "";
    const source = svgRef.current;
    if (!source) return;
    void svgString(source, drawing, options)
      .then((svg) => {
        if (obsolete) return;
        url = URL.createObjectURL(
          new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
        );
        setPreview({ options, svg, url });
      })
      .catch((err) => {
        if (!obsolete)
          setPreview({
            options,
            svg: "",
            url: "",
            error:
              err instanceof Error ? err.message : "Không thể xem trước ảnh.",
          });
      });
    return () => {
      obsolete = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [svgRef, drawing, options]);
  const current = preview?.options === options ? preview : null;
  const message =
    error ||
    bounds.error ||
    current?.error ||
    (invalid ? "Hãy giảm độ phân giải hoặc chọn SVG cho trang lớn." : "");

  async function save() {
    if (!current?.svg || busy) return;
    setBusy(true);
    try {
      await exportImage(current.svg, region, options, title);
      onSuccess(`Đã xuất ${options.format.toUpperCase()}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Xuất ảnh thất bại.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={printing ? "In / Lưu PDF" : "Xuất ảnh"}
      onClose={onClose}
      busy={busy}
      className="export-dialog"
    >
      <div className="dialog-content">
        <div className="output-preview" data-alpha={options.transparent}>
          {current?.url ? (
            // The preview is an in-memory SVG blob, unavailable to the server image optimizer.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={current.url} alt="Xem trước ảnh xuất" />
          ) : current?.error ? (
            <span>Không có ảnh xem trước</span>
          ) : (
            <LoaderCircle className="spinning" />
          )}
        </div>
        <div className="panel-heading">
          <h3>{printing ? "Khổ giấy" : "Định dạng"}</h3>
          <span className="muted">
            {Math.round(width * (vector ? 1 : options.scale))} ×{" "}
            {Math.round(height * (vector ? 1 : options.scale))} px
          </span>
        </div>
        {printing ? (
          <>
            <div className="segmented">
              {Object.entries({
                a4: "A4",
                a3: "A3",
                original: "Theo bản vẽ",
              }).map(([value, label]) => (
                <button
                  key={value}
                  aria-pressed={value === paper}
                  onClick={() => setPaper(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="muted">
              Chọn máy in hoặc “Lưu dưới dạng PDF” trong hộp thoại in của thiết
              bị.
              {!originalSize &&
                ` Trang ${width > height ? "ngang" : "dọc"}, lề 10 mm.`}
            </p>
            {current?.url &&
              createPortal(
                <div
                  className="print-sheet"
                  data-original={originalSize}
                  aria-hidden="true"
                >
                  <style media="print">{`@page { size: ${pageSize}; margin: 0; }`}</style>
                  {/* Same self-contained vector image as the preview. Don't insert
                markup from the drawing into the page or open a popup. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={current.url}
                    alt=""
                    onLoad={() => setPrintReady(current.url)}
                    onError={() =>
                      setError(
                        "Không tạo được trang in. Vui lòng thử xuất SVG.",
                      )
                    }
                  />
                </div>,
                document.body,
              )}
          </>
        ) : (
          <>
            <div className="segmented">
              {(["png", "jpeg", "svg"] as const).map((format) => (
                <button
                  key={format}
                  aria-pressed={format === options.format}
                  onClick={() =>
                    change({
                      format,
                      ...(format === "jpeg" ? { transparent: false } : {}),
                    })
                  }
                >
                  {format.toUpperCase()}
                </button>
              ))}
            </div>
            {vector ? (
              <p className="muted">
                Ảnh vector giữ nét và công thức rõ ràng khi phóng lớn.
              </p>
            ) : (
              <label className="setting-row">
                Độ phân giải
                <select
                  aria-label="Độ phân giải"
                  value={options.scale}
                  onChange={(e) => change({ scale: Number(e.target.value) })}
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n} disabled={!allowed(n)}>
                      {n}× · {Math.round(width * n)} × {Math.round(height * n)}{" "}
                      px
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {selected.length > 0 && (
          <Toggle
            label="Chỉ xuất vùng chọn"
            checked={!!options.selection}
            onChange={(on) =>
              change({ selection: on ? selected.map((e) => e.id) : undefined })
            }
          />
        )}
        {!printing && options.format !== "jpeg" && (
          <Toggle
            label="Nền trong suốt"
            checked={options.transparent}
            onChange={(transparent) => change({ transparent })}
          />
        )}
        <Toggle
          label="Kèm lưới"
          checked={options.grid}
          onChange={(grid) => change({ grid })}
        />
        {message && (
          <p role="alert" className="error-message">
            {message}
          </p>
        )}
      </div>
      <footer className="dialog-actions">
        <button className="secondary" disabled={busy} onClick={onClose}>
          Hủy
        </button>
        {printing ? (
          <button
            className="primary"
            disabled={!current?.url || printReady !== current.url || !!message}
            onClick={() => window.print()}
          >
            <Printer size={16} />
            Mở hộp thoại in
          </button>
        ) : (
          <button
            className="primary"
            disabled={busy || invalid || !current?.svg || !!bounds.error}
            onClick={() => void save()}
          >
            <Download size={16} />
            {busy ? "Đang xuất…" : "Tải ảnh"}
          </button>
        )}
      </footer>
    </Dialog>
  );
}
