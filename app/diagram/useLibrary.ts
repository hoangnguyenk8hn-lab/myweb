"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { DrawingWriter, storageError } from "./drawingWriter";
import {
  createDrawing,
  legacyDrawing,
  openDrawing,
  startLibrary,
  type Draft,
  type Drawing,
} from "./drawingStore";
import { loadDocument } from "./documentIO";
import { pythagoras } from "./templates";
import type { DiagramDocument } from "./types";

export function useLibrary(
  document: DiagramDocument,
  load: (drawing: DiagramDocument) => void,
  report: (message: string) => void,
  editing = false,
) {
  const [writer] = useState(() => new DrawingWriter());
  const status = useSyncExternalStore(
    writer.subscribe,
    writer.snapshot,
    writer.snapshot,
  );
  const [switching, setSwitching] = useState(false);
  const [recovery, setRecovery] = useState<string | null>(null);
  const ready = status.status !== "loading";
  useEffect(() => {
    let active = true;
    void startLibrary(pythagoras, legacyDrawing)
      .then((drawing) => {
        if (!active) return;
        writer.load(drawing);
        load(drawing.document);
      })
      .catch(async (err: unknown) => {
        if (!active) return;
        // The old key is never written again. If IndexedDB is unavailable,
        // still let the user recover a readable localStorage drawing as JSON.
        try {
          const legacy = legacyDrawing();
          setRecovery(legacy);
          const restored = legacy && (await loadDocument(JSON.parse(legacy)));
          if (restored && active) load(restored);
        } catch {
          /* leave unreadable records intact */
        }
        if (active) writer.unavailable(err);
      });
    return () => {
      active = false;
    };
  }, [load, writer]);
  useEffect(() => {
    writer.submit(document);
  }, [writer, document]);
  useEffect(() => {
    if (!ready) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!editing && writer.snapshot().status === "saved") return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [writer, ready, editing]);
  useEffect(() => {
    if (status.forked)
      report(
        "Tab khác vừa sửa bản gốc. Các thay đổi ở đây đã được lưu trong một bản sao mới.",
      );
  }, [report, status.forked]);

  async function flush(latest = document) {
    writer.submit(latest);
    if (await writer.flush()) return writer.snapshot().info;
    throw new Error(
      "Chưa lưu được thay đổi. Hãy tải JSON trước khi chuyển bản vẽ.",
    );
  }

  async function open(
    source: Draft | string,
    reset: () => void,
    latest = document,
  ) {
    if (switching) return;
    setSwitching(true);
    try {
      if (status.info) await flush(latest);
      if (
        !status.info &&
        latest.elements.length &&
        !window.confirm(
          "Bản hiện tại chưa được lưu. Vẫn chuyển sang bản vẽ khác và bỏ thay đổi?",
        )
      )
        return;
      let next: Drawing;
      try {
        next =
          typeof source === "string"
            ? await openDrawing(source)
            : await createDrawing(source);
      } catch (error) {
        if (!status.info && typeof source !== "string") {
          load(source.document);
          reset();
          writer.unavailable(error, source.title);
          return;
        }
        throw error;
      }
      setRecovery(null);
      writer.load(next);
      load(next.document);
      reset();
      report("Đã mở " + next.info.title);
    } catch (error) {
      report(storageError(error));
    } finally {
      setSwitching(false);
    }
  }

  async function checkpoint(doc: DiagramDocument) {
    writer.submit(doc, undefined, true);
    if (await writer.flush())
      report("Đã lưu mốc phiên bản trong trình duyệt này.");
    else
      report(
        writer.snapshot().error ??
          "Chưa lưu được. Hãy tải JSON để giữ bản sao.",
      );
  }

  return {
    ready,
    status,
    open,
    switching,
    checkpoint,
    flush,
    recovery,
    rename: (title: string) => writer.submit(document, title),
  };
}
