"use client";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertTriangle, LoaderCircle, X } from "lucide-react";
import {
  CurrentToolPalette,
  QuickTools,
  ShapeGallery,
} from "./CurrentToolPalette";
import { CurrentCanvas } from "./CurrentCanvas";
import { INK_KEY, loadInk, type InkOptions } from "./inkStroke";
import { EditorToolbar, InkProperties } from "./EditorToolbar";
import { WorkspaceHeader, WorkspaceFooter } from "./WorkspaceBars";
import type { TikzWorkspace } from "./TikzImportDialog";
import { PageProperties } from "./PageProperties";
import { LayersPanel, type LayerChange } from "./LayersPanel";
import {
  HelpDialog,
  LibraryDialog,
  RestoreLibraryDialog,
  TemplatesDialog,
  TikzDialog,
  VersionsDialog,
} from "./WorkspaceDialogs";
import { PlotDialog } from "./PlotDialog";
import { ExportDialog } from "./ExportDialog";
import { useCurrentHistory } from "./currentHistory";
import { blankDocument, makeElement } from "./currentDocument";
import { createId } from "./defaultDocument";
import { removeElementsFromDocument, visibleElements } from "./documentGraph";
import {
  createTikz,
  download,
  downloadJson,
  fileStem,
  latexDocument,
} from "./currentExporters";
import { loadDocument, MAX_JSON_BYTES, validDocument } from "./documentIO";
import { getVersion, type Draft } from "./drawingStore";
import {
  backupLibrary,
  LIBRARY_FORMAT,
  parseBackup,
  restoreBackup,
  type LibraryBackup,
} from "./libraryBackup";
import { useLibrary } from "./useLibrary";
import { TEMPLATES } from "./templates";
import { placedImage } from "./placedImage";
import {
  supportsExtendedLineIntersection,
  toggleExtendedLineIntersectionPair,
} from "./intersectionPairs";
import { DEFAULT_PLOT } from "./plotting";
import { selectedStraightLineTargetIds } from "./constructionTargets";
import { TEXT_TYPES, resolveElement, acceptsLabel } from "./sceneGeometry";
import {
  alignSelection,
  copyElements,
  patchSelection,
  reorder,
  translate,
  type Alignment,
  type Command,
} from "./editorCommands";
import { useEditorShortcuts } from "./useEditorShortcuts";
import { useViewport } from "./useViewport";
import type {
  DiagramDocument,
  DiagramElement,
  DiagramTool,
  ElementStyle,
  PlotSettings,
} from "./types";

const TikzImportDialog = lazy(() => import("./TikzImportDialog"));
type DialogName =
  | "shapes"
  | "image"
  | "print"
  | "tikz"
  | "import-tikz"
  | "help"
  | "templates"
  | "library"
  | "versions";
type Panel = "tools" | "inspector";
const LIMIT = "Bản vẽ vượt giới hạn. Hãy tách thành các trang nhỏ hơn.";

export function CurrentDiagramEditor() {
  const [tool, setTool] = useState<DiagramTool>("select");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [angleBisectorTargetIds, setAngleBisectorTargetIds] = useState<
    string[]
  >([]);
  const [ink, setInk] = useState(loadInk);
  const changeInk = (values: Partial<InkOptions>) => {
    const next = { ...ink, ...values };
    setInk(next);
    try {
      localStorage.setItem(INK_KEY, JSON.stringify(next));
    } catch {
      /* preferences are optional */
    }
  };
  const [guides, setGuides] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [layersExpanded, setLayersExpanded] = useState(false);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [tikz, setTikz] = useState("");
  const [tikzWorkspace, setTikzWorkspace] = useState<TikzWorkspace>();
  const [plot, setPlot] = useState<{
    id?: string;
    settings: PlotSettings;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [restore, setRestore] = useState<LibraryBackup | null>(null);
  const [restoreError, setRestoreError] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null),
    imageInput = useRef<HTMLInputElement>(null);
  const clipboard = useRef<DiagramElement[]>([]);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toolbarGesture = useRef(false);
  const report = useCallback((text: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setMessage(text);
    noticeTimer.current = setTimeout(() => setMessage(""), 4400);
  }, []);
  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );
  const history = useCurrentHistory(
      useMemo(() => blankDocument(), []),
      report,
    ),
    d = history.document;
  const library = useLibrary(
    history.committed,
    history.load,
    report,
    history.inGesture,
  );
  const { status, ready, switching } = library;
  const view = useViewport(
    history.committed.width,
    history.committed.height,
    ready,
    status.info?.id,
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selected = useMemo(
    () =>
      d.elements
        .filter((e) => !e.hidden && selectedSet.has(e.id))
        .map((e) => resolveElement(e, d)),
    [d, selectedSet],
  );

  const reset = () => {
    setTool("select");
    setEditId(null);
    setSelectedIds([]);
    setAngleBisectorTargetIds([]);
    setPanel(null);
    setLayersExpanded(false);
    setDialog(null);
    setPlot(null);
  };
  const latest = editId ? d : history.committed;
  const open = (source: Draft | string) =>
    void library.open(source, reset, latest);
  const closeDialog = () => setDialog(null);
  const closeEdit = () => {
    if (!editId) return;
    history.endGesture();
    setEditId(null);
  };
  const chooseTool = (next: DiagramTool) => {
    closeEdit();
    setPanel(null);
    setAngleBisectorTargetIds(
      next === "angle-bisector"
        ? selectedStraightLineTargetIds(d.elements, selectedIds)
        : [],
    );
    setTool(next);
    setSelectedIds([]);
    view.svgRef.current?.focus({ preventScroll: true });
  };
  const update = (change: (doc: DiagramDocument) => DiagramDocument) =>
    toolbarGesture.current ? history.replace(change) : history.commit(change);
  const patch = (
    values: Partial<DiagramElement>,
    style?: Partial<ElementStyle>,
  ) => update((doc) => patchSelection(doc, selectedSet, values, style));
  const changeLayer = (id: string, change: LayerChange) => {
    closeEdit();
    if (change.hidden) setSelectedIds((ids) => ids.filter((key) => key !== id));
    history.commit((doc) => ({
      ...doc,
      elements: doc.elements.map((e) =>
        e.id === id ? { ...e, ...change } : e,
      ),
    }));
  };
  const selectLayer = (e: DiagramElement, extend: boolean) => {
    closeEdit();
    setTool("select");
    const ids = e.groupId
      ? d.elements
          .filter((o) => o.groupId === e.groupId && !o.hidden)
          .map((o) => o.id)
      : [e.id];
    setSelectedIds(
      extend
        ? selectedSet.has(e.id)
          ? selectedIds.filter((id) => !ids.includes(id))
          : Array.from(new Set([...selectedIds, ...ids]))
        : ids,
    );
    if (panel === "inspector") setLayersExpanded(false);
  };
  const insert = (elements: DiagramElement[]) => {
    const next = { ...d, elements: [...d.elements, ...elements] };
    if (!validDocument(next)) {
      report(LIMIT);
      return;
    }
    // Build on the reducer's latest scene. Two paste events may arrive
    // before React has painted the first one.
    history.commit((current) => {
      if (current === d) return next;
      const appended = {
        ...current,
        elements: [...current.elements, ...elements],
      };
      return validDocument(appended) ? appended : current;
    });
    setSelectedIds(elements.map((e) => e.id));
    setTool("select");
    setPanel(null);
  };
  const paste = (source: DiagramElement[]) => {
    if (!source.length) {
      report("Hãy sao chép một đối tượng trước.");
      return;
    }
    const copies = copyElements(source, 15);
    insert(copies);
    clipboard.current = copies;
  };
  const remove = () => {
    const keys = selected.filter((e) => !e.locked).map((e) => e.id);
    if (!keys.length) {
      if (selected.length) report("Mở khóa trước khi xóa.");
      return;
    }
    history.commit((doc) => removeElementsFromDocument(doc, keys));
    toolbarGesture.current = false;
    setEditId(null);
    setSelectedIds([]);
    setTool("select");
  };

  const insertImage = async (file: File) => {
    setBusy(true);
    try {
      insert([await placedImage(file, d)]);
    } catch (error) {
      report(error instanceof Error ? error.message : "Không chèn được ảnh.");
    } finally {
      setBusy(false);
    }
  };
  const importFile = async (file: File) => {
    setBusy(true);
    try {
      if (file.size > MAX_JSON_BYTES)
        throw new Error("Chọn tệp JSON không quá 96 MB.");
      const raw = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
      if (raw?.format === LIBRARY_FORMAT) {
        setRestoreError("");
        setRestore(parseBackup(raw));
        return;
      }
      const document = await loadDocument(raw);
      if (!document)
        throw new Error("Tệp không phải bản vẽ Diagram Draw hợp lệ.");
      await library.open(
        { document, title: file.name.replace(/\.json$/i, "") },
        reset,
      );
    } catch (error) {
      report(
        error instanceof SyntaxError
          ? "Tệp JSON bị lỗi cú pháp."
          : error instanceof Error
            ? error.message
            : "Không thể mở tệp.",
      );
    } finally {
      setBusy(false);
    }
  };
  const exportLibrary = async (
    selection?: ReadonlySet<string>,
    includeHistory = false,
  ) => {
    setBusy(true);
    try {
      const ids = selection ? new Set(selection) : undefined;
      if (!ids || (status.info && ids.has(status.info.id))) {
        const saved = await library.flush(latest);
        // A stale tab can be forked while flushing. Back up the copy in view.
        if (ids && saved && status.info && saved.id !== status.info.id) {
          ids.delete(status.info.id);
          ids.add(saved.id);
        }
      }
      const file = await backupLibrary(ids, includeHistory);
      const now = new Date();
      const stamp = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 19)
        .replace("T", " ")
        .replaceAll(":", "-");
      download(
        file,
        `Diagram Draw - ${ids ? `${ids.size} bản - ` : ""}${includeHistory ? "kèm lịch sử - " : ""}${stamp}.json`,
      );
      report(
        includeHistory
          ? "Đã tải bản sao lưu kèm ảnh và lịch sử phiên bản."
          : ids
            ? `Đã tải ${ids.size} bản vẽ đã chọn cùng ảnh đính kèm.`
            : "Đã tải thư viện gồm bản mới nhất và toàn bộ ảnh.",
      );
    } finally {
      setBusy(false);
    }
  };
  const importLibrary = async () => {
    if (!restore || busy) return;
    setBusy(true);
    try {
      const copies = await restoreBackup(restore);
      setRestore(null);
      setDialog("library");
      report(`Đã thêm ${copies.length} bản vẽ vào thư viện.`);
    } catch {
      setRestoreError(
        "Không thể khôi phục. Kiểm tra dung lượng trống rồi thử lại. Các bản hiện có vẫn được giữ nguyên.",
      );
    } finally {
      setBusy(false);
    }
  };
  const newPlot = (kind: PlotSettings["kind"]) => {
    closeEdit();
    setPanel(null);
    setPlot({
      settings: {
        ...structuredClone(DEFAULT_PLOT),
        kind,
        ...(kind === "surface"
          ? { expressions: ["sin(x)*cos(y)"] }
          : kind === "parametric"
            ? { expressions: ["3*cos(t)", "3*sin(t)"] }
            : kind === "function"
              ? {}
              : { xMin: 0, xMax: 5, yMin: 0, yMax: 8 }),
      },
    });
  };

  const run = (command: Command) => {
    if (busy || switching) return;
    closeEdit();
    if (command.startsWith("align-")) {
      history.commit((doc) =>
        alignSelection(doc, selectedSet, command.slice(6) as Alignment),
      );
      return;
    }
    switch (command) {
      case "undo":
      case "redo":
        setTool("select");
        history[command]();
        break;
      case "delete":
        remove();
        break;
      case "copy":
      case "cut":
        if (selected.length) {
          clipboard.current = selected;
          if (command === "cut") remove();
          else report(`Đã sao chép ${selected.length} đối tượng`);
        }
        break;
      case "paste":
        paste(clipboard.current);
        break;
      case "duplicate":
        if (selected.length) paste(selected);
        break;
      case "extended-line-intersection":
        if (
          selected.length === 2 &&
          selected.every(supportsExtendedLineIntersection)
        )
          history.commit((doc) => ({
            ...doc,
            elements: toggleExtendedLineIntersectionPair(
              doc.elements,
              selectedIds,
            ),
          }));
        break;
      case "group":
        if (selected.length > 1) patch({ groupId: createId("group") });
        break;
      case "ungroup":
        patch({ groupId: undefined });
        break;
      case "lock":
      case "unlock":
        patch({ locked: command === "lock" });
        break;
      case "front":
      case "back":
      case "forward":
      case "backward":
        history.commit((doc) => reorder(doc, selectedSet, command));
        break;
      case "select-all":
        setSelectedIds(visibleElements(d).map((e) => e.id));
        setTool("select");
        break;
      case "fit":
        view.fit();
        break;
      case "actual":
        view.change(1);
        break;
      case "new":
        open(TEMPLATES[0].build());
        break;
      case "copy-drawing":
        open({ document: d, title: status.title.slice(0, 84) + " (bản sao)" });
        break;
      case "versions":
      case "templates":
      case "library":
      case "help":
      case "import-tikz":
        setPanel(null);
        if (command === "versions" && !status.info)
          report(status.error ?? "Chưa mở được thư viện.");
        else setDialog(command);
        break;
      case "save":
        void library.checkpoint(latest);
        break;
      case "backup":
        closeDialog();
        void exportLibrary().catch((err) =>
          report(
            err instanceof Error ? err.message : "Không thể sao lưu thư viện.",
          ),
        );
        break;
      case "import":
        closeDialog();
        fileInput.current?.click();
        break;
      case "json":
        void downloadJson(d, status.title)
          .then(() => report("Đã tải bản sao JSON có thể chỉnh sửa."))
          .catch((err) => report(err.message));
        break;
      case "image-export":
        setDialog("image");
        break;
      case "print":
        setDialog("print");
        break;
      case "tikz":
      case "export-tex":
        try {
          if (!view.svgRef.current) break;
          const code = createTikz(view.svgRef.current, d);
          if (command === "tikz") {
            setTikz(code);
            setDialog("tikz");
          } else {
            download(
              new Blob([latexDocument(code)], { type: "text/x-tex" }),
              fileStem(status.title) + ".tex",
            );
            if (visibleElements(d).some((e) => e.type === "image"))
              report(
                "Tệp TeX không nhúng ảnh. Dùng SVG hoặc In / Lưu PDF để giữ cả ảnh.",
              );
          }
        } catch (err) {
          report(err instanceof Error ? err.message : "Không xuất được TikZ.");
        }
        break;
      case "label-math":
        if (
          selected.length === 1 &&
          acceptsLabel(selected[0]) &&
          !selected[0].locked
        ) {
          history.beginGesture();
          history.replace((doc) =>
            patchSelection(doc, selectedSet, { textMode: "math", text: "x" }),
          );
          setPanel(null);
          setEditId(selected[0].id);
        }
        break;
      case "edit-text":
        if (
          selected[0] &&
          !selected[0].locked &&
          (TEXT_TYPES.has(selected[0].type) || acceptsLabel(selected[0]))
        ) {
          setPanel(null);
          setEditId(selected[0].id);
        }
        break;
      case "edit-plot":
        if (selected[0]) {
          setPanel(null);
          setPlot({
            id: selected[0].id,
            settings: selected[0].plot ?? DEFAULT_PLOT,
          });
        }
        break;
    }
  };
  useEditorShortcuts({
    disabled:
      !ready ||
      !!dialog ||
      !!plot ||
      !!restore ||
      !!editId ||
      busy ||
      switching,
    selected,
    tool,
    run,
    chooseTool,
    insertImage,
    paste,
    move: (delta) =>
      history.commit((doc) =>
        translate(doc, new Map(selected.map((e) => [e.id, delta]))),
      ),
    toSelect: () => {
      history.cancelGesture();
      chooseTool("select");
    },
  });

  if (!ready)
    return (
      <main className="loading" role="status">
        <LoaderCircle className="spinning" />
        Đang mở bản vẽ…
      </main>
    );
  const endToolbar = () => {
    if (toolbarGesture.current) {
      toolbarGesture.current = false;
      history.endGesture();
    }
  };

  return (
    <main className="drawing-app" data-inspector={inspectorOpen}>
      <WorkspaceHeader
        status={status}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onCommand={run}
        onRename={library.rename}
        onPanel={(next) => setPanel(panel === next ? null : next)}
        panel={panel}
        inspectorOpen={inspectorOpen}
        onInspector={() => setInspectorOpen((open) => !open)}
      />
      {status.error && (
        <div className="storage-error" role="alert">
          <AlertTriangle size={16} />
          <span>{status.error}</span>
          {library.recovery !== null && (
            <button
              onClick={() =>
                download(
                  new Blob([library.recovery!], { type: "application/json" }),
                  "Diagram Draw - bản lưu cũ.json",
                )
              }
            >
              Tải bản lưu cũ
            </button>
          )}
          <button onClick={() => run("json")}>Tải JSON hiện tại</button>
          <button onClick={() => (status.info ? run("save") : run("library"))}>
            {status.info ? "Thử lại" : "Thư viện"}
          </button>
        </div>
      )}
      <section className="drawing-workarea" data-panel={panel}>
        {panel && (
          <button
            className="drawer-shade"
            aria-label="Đóng bảng"
            onClick={() => setPanel(null)}
          />
        )}
        <CurrentToolPalette
          activeTool={tool}
          onSelect={chooseTool}
          onImage={() => {
            closeEdit();
            setPanel(null);
            imageInput.current?.click();
          }}
          onPlot={newPlot}
          onGallery={() => {
            closeEdit();
            setPanel(null);
            setDialog("shapes");
          }}
          onHelp={() => run("help")}
          onClose={() => setPanel(null)}
        />
        <div className="drawing-main">
          <CurrentCanvas
            key={status.info?.id ?? "local"}
            document={d}
            ink={ink}
            tool={tool}
            selectedIds={selectedIds}
            angleBisectorTargetIds={angleBisectorTargetIds}
            onSelect={setSelectedIds}
            onTool={(next) => {
              if (tool !== "freehand" && tool !== "point") setTool(next);
            }}
            onReplace={history.replace}
            onBegin={history.beginGesture}
            onEnd={history.endGesture}
            onCancel={history.cancelGesture}
            svgRef={view.svgRef}
            zoom={view.zoom}
            onZoom={view.change}
            guides={guides}
            editId={editId}
            onEdit={setEditId}
            onPlot={(id) =>
              setPlot({
                id,
                settings:
                  d.elements.find((e) => e.id === id)?.plot ?? DEFAULT_PLOT,
              })
            }
            onCommand={run}
          />
          <QuickTools
            activeTool={tool}
            onSelect={chooseTool}
            selected={selected.length > 0}
            onDuplicate={() => run("duplicate")}
            onDelete={() => run("delete")}
          />
          <WorkspaceFooter
            tool={tool}
            selected={selected.length}
            zoom={view.zoom}
            autoFit={view.autoFit}
            onZoom={view.change}
            onFit={view.fit}
            onHelp={() => run("help")}
          />
        </div>
        <aside
          className="inspector"
          id="inspector"
          aria-label="Thuộc tính và lớp"
          data-expanded={layersExpanded}
          onPointerDownCapture={(e) => {
            if (
              tool !== "freehand" &&
              (e.target as Element).closest(
                'input[type="range"],[data-color-plane],.number-drag',
              )
            ) {
              toolbarGesture.current = true;
              history.beginGesture();
            }
          }}
          onPointerUpCapture={endToolbar}
          onPointerCancelCapture={endToolbar}
          onLostPointerCapture={endToolbar}
        >
          <div className="panel-mobile-heading">
            Thuộc tính
            <button
              className="icon-button"
              aria-label="Đóng thuộc tính"
              onClick={() => setPanel(null)}
            >
              <X />
            </button>
          </div>
          {!layersExpanded && (
            <div
              className="inspector-scroll"
              key={
                selected.length === 1
                  ? selected[0].id
                  : selected.length
                    ? "multi"
                    : "page"
              }
            >
              {tool === "freehand" ? (
                <InkProperties ink={ink} onChange={changeInk} />
              ) : selected.length ? (
                <EditorToolbar
                  selected={selected}
                  onStyle={(style) => patch({}, style)}
                  onPatch={patch}
                  onCommand={run}
                />
              ) : (
                <PageProperties
                  document={d}
                  guides={guides}
                  onGuides={setGuides}
                  onGrid={(grid) =>
                    update((doc) => ({
                      ...doc,
                      grid: { ...doc.grid, ...grid },
                    }))
                  }
                  onSize={(width, height) =>
                    update((doc) => ({
                      ...doc,
                      width: Math.round(width),
                      height: Math.round(height),
                    }))
                  }
                />
              )}
            </div>
          )}
          <LayersPanel
            elements={d.elements}
            selected={selectedSet}
            expanded={layersExpanded}
            onExpand={() => setLayersExpanded(!layersExpanded)}
            onSelect={selectLayer}
            onChange={changeLayer}
            onArrange={(id, action) =>
              history.commit((doc) => reorder(doc, new Set([id]), action))
            }
          />
        </aside>
      </section>
      {message && (
        <div className="editor-notice" role="status">
          {message}
          <button
            className="icon-button"
            aria-label="Ẩn thông báo"
            onClick={() => setMessage("")}
          >
            <X />
          </button>
        </div>
      )}
      {(switching || busy) && (
        <div className="busy-shade" role="status">
          <LoaderCircle className="spinning" />
          Đang xử lý…
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        hidden
        accept="application/json,.json"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void importFile(file);
        }}
      />
      <input
        ref={imageInput}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void insertImage(file);
        }}
      />
      {dialog === "shapes" && (
        <ShapeGallery onSelect={chooseTool} onClose={closeDialog} />
      )}
      {dialog === "templates" && (
        <TemplatesDialog onClose={closeDialog} onCreate={open} />
      )}
      {restore && (
        <RestoreLibraryDialog
          backup={restore}
          error={restoreError}
          busy={busy}
          onClose={() => setRestore(null)}
          onRestore={() => void importLibrary()}
        />
      )}
      {dialog === "library" && (
        <LibraryDialog
          busy={busy}
          onBackup={exportLibrary}
          onClose={closeDialog}
          info={status.info}
          onOpen={open}
          onNew={() => run("templates")}
          onImport={() => run("import")}
        />
      )}
      {dialog === "versions" && status.info && (
        <VersionsDialog
          onClose={closeDialog}
          info={status.info}
          onSave={() => {
            closeDialog();
            run("save");
          }}
          onRestore={(revision) => {
            closeDialog();
            void getVersion(status.info!.id, revision)
              .then((document) =>
                open({
                  title: status.title.slice(0, 78) + " (khôi phục)",
                  document,
                }),
              )
              .catch((err) => report(err.message));
          }}
        />
      )}
      {(dialog === "image" || dialog === "print") && (
        <ExportDialog
          printing={dialog === "print"}
          drawing={d}
          svgRef={view.svgRef}
          selected={selected.filter((e) => !e.unresolved)}
          title={status.title}
          onSuccess={report}
          onClose={closeDialog}
        />
      )}
      {dialog === "help" && <HelpDialog onClose={closeDialog} />}
      {dialog === "tikz" && (
        <TikzDialog code={tikz} title={status.title} onClose={closeDialog} />
      )}
      {dialog === "import-tikz" && (
        <Suspense
          fallback={
            <div className="editor-notice" role="status">
              Đang mở TikZ…
            </div>
          }
        >
          <TikzImportDialog
            drawing={d}
            initial={tikzWorkspace}
            onRemember={setTikzWorkspace}
            onClose={closeDialog}
            onInsert={(next, ids) => {
              if (!validDocument(next)) throw new Error(LIMIT);
              history.commit(next);
              reset();
              setSelectedIds(ids);
              report(`Đã thêm ${ids.length} đối tượng từ TikZ.`);
              requestAnimationFrame(() =>
                view.svgRef.current?.focus({ preventScroll: true }),
              );
            }}
          />
        </Suspense>
      )}
      {plot && (
        <PlotDialog
          initial={plot.settings}
          onClose={() => setPlot(null)}
          onApply={(settings) => {
            if (plot.id)
              history.commit((doc) => ({
                ...doc,
                elements: doc.elements.map((e) =>
                  e.id === plot.id ? { ...e, plot: settings } : e,
                ),
              }));
            else {
              const e = makeElement("plot", 0, 0);
              const scale = Math.min(
                1,
                (d.width * 0.9) / e.width,
                (d.height * 0.9) / e.height,
              );
              e.width *= scale;
              e.height *= scale;
              e.x = (d.width - e.width) / 2;
              e.y = (d.height - e.height) / 2;
              e.plot = settings;
              insert([e]);
            }
            setTool("select");
          }}
        />
      )}
    </main>
  );
}
