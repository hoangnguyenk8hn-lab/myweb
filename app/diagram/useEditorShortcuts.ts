"use client";
import { useEffect, useRef } from "react";
import type { DiagramElement, DiagramTool, Point } from "./types";
import { keyboardCommands, type Command } from "./editorCommands";
import { toolShortcuts } from "./catalog";
import { blankDocument } from "./currentDocument";
import { normalizeDocumentReferences } from "./documentGraph";
import { validDocument } from "./documentIO";

const CLIPBOARD = "application/x-diagram-draw+json";

function isTyping(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest(
      "input,textarea,select,math-field,[contenteditable=true],dialog",
    )
  );
}

export function useEditorShortcuts({
  disabled,
  selected,
  tool,
  run,
  chooseTool,
  move,
  insertImage,
  paste,
  toSelect,
}: {
  disabled: boolean;
  selected: DiagramElement[];
  tool: DiagramTool;
  run: (name: Command) => void;
  chooseTool: (tool: DiagramTool) => void;
  move: (delta: Point) => void;
  insertImage: (file: File) => void;
  paste: (elements: DiagramElement[]) => void;
  toSelect: () => void;
}) {
  const lastPaste = useRef<string | null>(null);
  useEffect(() => {
    if (disabled) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || isTyping(event.target))
        return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        // Copy/cut/paste must reach the native clipboard event so pasting
        // a screenshot works even after an internal copy.
        const command =
          keyboardCommands[(event.shiftKey ? "shift-" : "") + key];
        if (command) {
          event.preventDefault();
          run(command);
        }
        return;
      }
      if (event.altKey) return;
      if (key === "escape") {
        event.preventDefault();
        toSelect();
      } else if (key === "delete" || key === "backspace") {
        event.preventDefault();
        run("delete");
      } else if (
        key === "enter" &&
        tool !== "select" &&
        !(event.target instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        chooseTool("select");
      } else if (key.startsWith("arrow") && selected.length) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        move({
          x: key === "arrowleft" ? -step : key === "arrowright" ? step : 0,
          y: key === "arrowup" ? -step : key === "arrowdown" ? step : 0,
        });
      } else if (key === "?") {
        event.preventDefault();
        run("help");
      } else {
        const next = toolShortcuts.get(key);
        if (next) {
          event.preventDefault();
          chooseTool(next);
        }
      }
    };
    const copy = (event: ClipboardEvent) => {
      if (isTyping(event.target) || !selected.length || !event.clipboardData)
        return;
      const doc = normalizeDocumentReferences({
        ...blankDocument(),
        elements: selected,
      });
      lastPaste.current = null;
      event.preventDefault();
      try {
        event.clipboardData.setData(CLIPBOARD, JSON.stringify(doc));
      } catch {
        /* Browsers may only accept text. Keep our in-memory copy too. */
      }
      event.clipboardData.setData(
        "text/plain",
        selected.map((e) => e.text || e.name || e.type).join("\n"),
      );
      run(event.type === "cut" ? "cut" : "copy");
    };
    const onPaste = (event: ClipboardEvent) => {
      if (isTyping(event.target) || !event.clipboardData) return;
      event.preventDefault();
      const image = Array.from(event.clipboardData.files).find((file) =>
        file.type.startsWith("image/"),
      );
      if (image) {
        insertImage(image);
        return;
      }
      const raw = event.clipboardData.getData(CLIPBOARD);
      if (raw) {
        try {
          if (raw === lastPaste.current) {
            run("paste");
            return;
          }
          const doc = JSON.parse(raw);
          if (validDocument(doc)) {
            lastPaste.current = raw;
            paste(doc.elements);
            return;
          }
        } catch {
          /* use the in-memory clipboard below */
        }
      }
      run("paste");
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("copy", copy);
    window.addEventListener("cut", copy);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("copy", copy);
      window.removeEventListener("cut", copy);
      window.removeEventListener("paste", onPaste);
    };
  }, [
    disabled,
    selected,
    tool,
    run,
    chooseTool,
    move,
    insertImage,
    paste,
    toSelect,
  ]);
}
