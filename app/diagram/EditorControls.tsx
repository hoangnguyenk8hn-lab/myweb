"use client";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { ArrowHead } from "./types";

/** Float outside scrolling rails. Measure the actual content on every size
 * change (switching color tabs, opening advanced controls, mobile rotation). */
export function Dropdown({
  label,
  title,
  children,
  className = "",
  side = "bottom",
}: {
  label: ReactNode;
  title: string;
  children: ReactNode;
  className?: string;
  side?: "bottom" | "right" | "left" | "top";
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const id = useId();
  const keyboard = useRef(false);

  useLayoutEffect(() => {
    if (!open || !trigger.current || !popover.current) return;
    const button = trigger.current,
      menu = popover.current;
    const fit = () => {
      const r = button.getBoundingClientRect();
      const w = menu.offsetWidth,
        h = menu.offsetHeight;
      const maxX = window.innerWidth - w - 8,
        maxY = window.innerHeight - h - 8;
      const left =
        side === "right"
          ? r.right + 6
          : side === "left"
            ? r.left - w - 6
            : r.left;
      const above =
        side === "top" ||
        (side === "bottom" && r.bottom + 6 > maxY && r.top > h + 6);
      const top = above
        ? r.top - h - 6
        : side === "bottom"
          ? r.bottom + 6
          : r.top;
      menu.style.left = Math.max(8, Math.min(left, maxX)) + "px";
      menu.style.top = Math.max(8, Math.min(top, maxY)) + "px";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(menu);
    if (keyboard.current)
      menu
        .querySelector<HTMLElement>("button:not(:disabled),input,select")
        ?.focus();
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit, true);
    };
  }, [open, side]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (
        !trigger.current?.contains(target) &&
        !popover.current?.contains(target)
      )
        setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("focusin", dismiss);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("focusin", dismiss);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);

  return (
    <div className={`control-dropdown ${className}`}>
      <button
        type="button"
        ref={trigger}
        title={title}
        aria-label={title}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(event) => {
          keyboard.current = event.detail === 0;
          setOpen(!open);
        }}
      >
        {label}
      </button>
      {open &&
        createPortal(
          <div
            id={id}
            ref={popover}
            className={`control-popover ${className}`}
            onKeyDown={(event) => {
              if (
                !(event.target instanceof HTMLButtonElement) ||
                !["ArrowDown", "ArrowUp"].includes(event.key)
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              const buttons = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  "button:not(:disabled)",
                ),
              ];
              buttons[
                (buttons.indexOf(event.target) +
                  (event.key === "ArrowDown" ? 1 : -1) +
                  buttons.length) %
                  buttons.length
              ]?.focus();
            }}
            onClick={(event) => {
              if ((event.target as Element).closest("[data-close-menu]"))
                setOpen(false);
            }}
          >
            {children}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function NumberControl({
  label,
  value,
  onChange,
  min = -9999,
  max = 9999,
  step = 1,
  icon,
  unit,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  icon?: ReactNode;
  unit?: string;
}) {
  const drag = useRef<{ x: number; value: number } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const bound = (n: number) => Math.max(min, Math.min(max, n));
  return (
    <label className="number-control" title={label}>
      {icon && (
        <span
          className="number-drag"
          onPointerDown={(e) => {
            e.preventDefault();
            drag.current = { x: e.clientX, value };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current)
              onChange(
                bound(
                  Math.round(
                    (drag.current.value + (e.clientX - drag.current.x) * step) /
                      step,
                  ) * step,
                ),
              );
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        >
          {icon}
        </span>
      )}
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? String(+value.toFixed(2))}
        onFocus={(event) => {
          cancelled.current = false;
          setDraft(null);
          event.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const n = Number(draft?.replace(",", "."));
          if (
            !cancelled.current &&
            draft?.trim() &&
            Number.isFinite(n) &&
            bound(n) !== value
          )
            onChange(bound(n));
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            cancelled.current = true;
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
      />
      {unit && <span>{unit}</span>}
    </label>
  );
}

const MARKERS: { type: ArrowHead; symbol: string; name: string }[] = [
  { type: "none", symbol: "∅", name: "Không" },
  { type: "arrow", symbol: "▶", name: "Mũi tên" },
  { type: "open", symbol: "❯", name: "Mũi tên rỗng" },
  { type: "arc", symbol: ")", name: "Cung" },
  { type: "bar", symbol: "|", name: "Vạch" },
  { type: "double-bar", symbol: "‖", name: "Vạch đôi" },
  { type: "double-open", symbol: "»", name: "Mũi tên đôi" },
  { type: "bar-open", symbol: "↦", name: "Vạch và mũi tên" },
  { type: "cross", symbol: "×", name: "Dấu nhân" },
  { type: "plus", symbol: "+", name: "Dấu cộng" },
  { type: "dot", symbol: "●", name: "Chấm" },
  { type: "circle", symbol: "○", name: "Vòng tròn" },
  {
    type: "right-angle-inside-left",
    symbol: "⌜",
    name: "Góc vuông trên trái",
  },
  {
    type: "right-angle-inside-right",
    symbol: "⌞",
    name: "Góc vuông dưới trái",
  },
  {
    type: "right-angle-outside-left",
    symbol: "⌝",
    name: "Góc vuông trên phải",
  },
  {
    type: "right-angle-outside-right",
    symbol: "⌟",
    name: "Góc vuông dưới phải",
  },
];
export function MarkerPicker({
  label,
  value,
  size,
  onChange,
  onSizeChange,
}: {
  label: string;
  value: ArrowHead;
  size: number;
  onChange: (type: ArrowHead) => void;
  onSizeChange: (size: number) => void;
}) {
  const current = MARKERS.find((m) => m.type === value) ?? MARKERS[0];
  return (
    <Dropdown
      title={label}
      className="marker-picker"
      label={
        <span className="marker-button-label">
          <small>{label}</small>
          <span className="marker-preview" aria-hidden="true">
            {current.symbol}
          </span>
          <span className="small-triangle" />
        </span>
      }
    >
      <div className="marker-grid" aria-label={`Ký hiệu ${label}`}>
        {MARKERS.map((m) => (
          <button
            key={m.type}
            aria-label={`${label} ${m.name}`}
            title={m.name}
            aria-pressed={value === m.type}
            className={value === m.type ? "selected" : ""}
            onClick={() => onChange(m.type)}
          >
            {m.symbol}
          </button>
        ))}
      </div>
      <SizeSlider
        label={`Kích thước ${label}`}
        value={size}
        onChange={onSizeChange}
      />
    </Dropdown>
  );
}
export function SizeSlider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (size: number) => void;
}) {
  return (
    <label className="size-slider">
      Cỡ{" "}
      <input
        type="range"
        aria-label={label}
        min="0.1"
        max="2"
        step="0.1"
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
      <output>{value.toFixed(1)} px</output>
    </label>
  );
}
