"use client";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { Check, X } from "lucide-react";
import { MathInput } from "./MathInput";
import type { DiagramElement } from "./types";

type Props = {
  element: DiagramElement;
  zoom: number;
  canvas: RefObject<SVGSVGElement | null>;
  onChange: (text: string) => void;
  close: (cancel?: boolean) => void;
};

export function InlineTextEditor({
  element: e,
  zoom,
  canvas,
  onChange,
  close,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const math = (e.textMode ?? (e.type === "text" ? "math" : "text")) === "math";
  useLayoutEffect(() => {
    const input = textarea.current;
    if (input) {
      input.focus({ preventScroll: true });
      input.select();
    }
  }, []);
  useLayoutEffect(() => {
    const box = host.current,
      svg = canvas.current;
    const view = svg?.closest<HTMLElement>(".canvas-viewport");
    if (!box || !svg || !view) return;
    const visible = window.visualViewport;
    const layout = () => {
      const r = view.getBoundingClientRect();
      const sheet = svg.getBoundingClientRect();
      const left = Math.max(r.left, visible?.offsetLeft ?? 0) + 8;
      const top = Math.max(r.top, visible?.offsetTop ?? 0) + 8;
      const right =
        Math.min(
          r.right,
          visible ? visible.offsetLeft + visible.width : innerWidth,
        ) - 8;
      const bottom =
        Math.min(
          r.bottom,
          visible ? visible.offsetTop + visible.height : innerHeight,
        ) - 8;
      box.style.width =
        Math.max(
          120,
          Math.min(right - left, 520, Math.max(238, e.width * zoom + 28)),
        ) + "px";
      box.style.left =
        Math.max(
          left,
          Math.min(right - box.offsetWidth, sheet.left + e.x * zoom),
        ) + "px";
      box.style.top =
        Math.max(
          top,
          Math.min(bottom - box.offsetHeight, sheet.top + e.y * zoom),
        ) + "px";
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(box);
    observer.observe(view);
    view.addEventListener("scroll", layout);
    visible?.addEventListener("resize", layout);
    visible?.addEventListener("scroll", layout);
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", layout);
      visible?.removeEventListener("resize", layout);
      visible?.removeEventListener("scroll", layout);
    };
  }, [canvas, e.x, e.y, e.width, zoom]);
  return (
    <div
      className="inline-text-editor"
      ref={host}
      onPointerDown={(ev) => ev.stopPropagation()}
    >
      {math ? (
        <MathInput
          value={e.text ?? ""}
          onChange={onChange}
          onDone={() => close()}
          onCancel={() => close(true)}
        />
      ) : (
        <textarea
          ref={textarea}
          aria-label="Nội dung văn bản"
          maxLength={20000}
          value={e.text ?? ""}
          style={{
            fontSize: Math.max(16, Math.min(e.fontSize ?? 17, 34)),
            fontFamily: e.fontFamily ?? "Arial",
            fontWeight: e.bold ? 700 : 400,
            fontStyle: e.italic ? "italic" : "normal",
          }}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") close(true);
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              close();
            }
          }}
        />
      )}
      <div className="inline-editor-actions">
        <span>{math ? "Công thức" : "Văn bản"} · ⌘/Ctrl Enter</span>
        <button onClick={() => close(true)} title="Hủy" aria-label="Hủy">
          <X size={15} />
        </button>
        <button onClick={() => close()} title="Xác nhận" aria-label="Xác nhận">
          <Check size={16} />
        </button>
      </div>
    </div>
  );
}
