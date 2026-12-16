"use client";
import { useEffect, useRef, type PointerEvent, type RefObject } from "react";
import type { Point } from "./types";

type Event = PointerEvent<HTMLDivElement>;
type Contact = { start: Point; current: Point };
type Pinch = { distance: number; zoom: number; origin: Point };
type Options = {
  viewport: RefObject<HTMLDivElement | null>;
  zoom: number;
  position: (event: { clientX: number; clientY: number }) => Point;
  onZoom: (value: number, client: Point, origin: Point) => void;
  onTap?: (point: Point) => void;
  onCancel: () => void;
};

const client = (e: Event) => ({ x: e.clientX, y: e.clientY });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
const swallow = (e: Event) => {
  e.stopPropagation();
  e.preventDefault();
};

/** Reserve two fingers for navigation. A second touch rolls back a one-finger
 * drawing transaction. Suppress both releases so neither can create a shape.
 * Tap-only tools wait for release, as a pinch may start over a polygon vertex. */
export function useTouchNavigation({
  viewport,
  zoom,
  position,
  onZoom,
  onTap,
  onCancel,
}: Options) {
  const contacts = useRef(new Map<number, Contact>());
  const pinch = useRef<Pinch | null>(null);
  const tap = useRef<number | null>(null);
  const pen = useRef<number | null>(null);
  const palms = useRef(new Set<number>());
  const cancel = useRef<() => void>(() => {});
  const toSheet = (p: Point) => position({ clientX: p.x, clientY: p.y });

  useEffect(() => {
    const root = viewport.current;
    if (!root) return;
    // Chromium on Linux can treat a fast stroke as a fling even with
    // touch-action:none. It then consumes the next tap to stop scrolling.
    // Cancel only movement owned by this canvas. Leave taps, text editing
    // and scrollable panels to the browser. React's touch listeners are passive.
    const preventFling = (event: TouchEvent) => {
      if (event.cancelable && contacts.current.size) event.preventDefault();
    };
    root.addEventListener("touchmove", preventFling, { passive: false });
    return () => root.removeEventListener("touchmove", preventFling);
  }, [viewport]);

  const onPointerDownCapture = (e: Event) => {
    if (
      (e.target as Element).closest(
        ".inline-text-editor,.canvas-context-menu,.context-dismiss",
      )
    )
      return;
    if (e.pointerType === "pen") {
      if (contacts.current.size && !pinch.current) cancel.current();
      for (const id of contacts.current.keys()) palms.current.add(id);
      contacts.current.clear();
      pinch.current = null;
      tap.current = null;
      pen.current = e.pointerId;
      return;
    }
    if (e.pointerType !== "touch") return;
    if (pen.current !== null) {
      palms.current.add(e.pointerId);
      swallow(e);
      return;
    }
    const map = contacts.current;
    const p = client(e);
    map.set(e.pointerId, { start: p, current: p });
    if (map.size === 1 && !pinch.current) {
      cancel.current = onCancel;
      if (onTap && (e.target as Element).closest('[role="application"]')) {
        tap.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        swallow(e);
      }
      return;
    }
    swallow(e);
    if (!pinch.current) cancel.current();
    tap.current = null;
    if (map.size === 2) {
      const [a, b] = [...map.values()].map((c) => c.current);
      pinch.current = {
        distance: Math.max(1, distance(a, b)),
        zoom,
        origin: toSheet(midpoint(a, b)),
      };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMoveCapture = (e: Event) => {
    if (palms.current.has(e.pointerId)) {
      swallow(e);
      return;
    }
    const contact = contacts.current.get(e.pointerId);
    if (!contact) return;
    contact.current = client(e);
    const state = pinch.current;
    if (!state && tap.current !== e.pointerId) return;
    swallow(e);
    if (!state || contacts.current.size !== 2) return;
    const [a, b] = [...contacts.current.values()].map((c) => c.current);
    onZoom(
      (state.zoom * Math.max(1, distance(a, b))) / state.distance,
      midpoint(a, b),
      state.origin,
    );
  };

  const release = (e: Event) => {
    if (e.pointerId === pen.current) pen.current = null;
    if (palms.current.delete(e.pointerId)) {
      swallow(e);
      return;
    }
    const contact = contacts.current.get(e.pointerId);
    if (!contact) return;
    contacts.current.delete(e.pointerId);
    if (pinch.current) {
      swallow(e);
      if (contacts.current.size === 0) pinch.current = null;
      else if (contacts.current.size === 2) {
        const [a, b] = [...contacts.current.values()].map((c) => c.current);
        pinch.current = {
          zoom,
          origin: toSheet(midpoint(a, b)),
          distance: Math.max(1, distance(a, b)),
        };
      }
    } else if (tap.current === e.pointerId) {
      tap.current = null;
      swallow(e);
      if (e.type === "pointerup" && distance(contact.start, client(e)) < 12)
        onTap?.(toSheet(contact.start));
    }
  };
  return {
    onPointerDownCapture,
    onPointerMoveCapture,
    onPointerUpCapture: release,
    onPointerCancelCapture: release,
  };
}
