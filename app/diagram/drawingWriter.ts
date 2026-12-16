import {
  cleanTitle,
  saveDrawing,
  type Draft,
  type Drawing,
  type DrawingInfo,
} from "./drawingStore";

type Snapshot = {
  info: DrawingInfo | null;
  title: string;
  status: "loading" | "saved" | "saving" | "error";
  error?: string;
  forked?: boolean;
};

const empty: Snapshot = {
  info: null,
  title: "Bản vẽ chưa đặt tên",
  status: "loading",
};

export const storageError = (err: unknown) =>
  err instanceof Error && err.name === "Error"
    ? err.message
    : "Không thể lưu trong trình duyệt. Hãy tải tệp JSON để giữ bản sao.";

/** Each editor has its own single writer. Never launch an asynchronous save
 * using an outdated revision, or persist intermediate pointer positions.
 * Rapid commits replace the pending draft without cancelling the active write. */
export class DrawingWriter {
  private current: Snapshot = empty;
  private saved: Draft | null = null;
  private pending: Draft | null = null;
  private running: Promise<boolean> | null = null;
  private checkpoint = false;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.current;

  private publish(next: Snapshot) {
    this.current = next;
    this.listeners.forEach((listener) => listener());
  }

  load({ info, document }: Drawing) {
    this.pending = null;
    this.saved = { document, title: info.title };
    this.checkpoint = false;
    this.publish({ info, title: info.title, status: "saved" });
  }

  unavailable(error: unknown, title = empty.title) {
    this.publish({
      ...empty,
      title: cleanTitle(title),
      status: "error",
      error: storageError(error),
    });
  }

  submit(
    document: Draft["document"],
    title = this.current.title,
    checkpoint = false,
  ) {
    title = cleanTitle(title);
    if (!this.current.info) {
      // Even without a local database the filename of a recovery download
      // should follow the title shown in the editor.
      if (this.current.status === "error" && title !== this.current.title)
        this.publish({ ...this.current, title });
      return;
    }
    const last = this.pending ?? this.saved;
    if (!checkpoint && last?.document === document && last.title === title)
      return;
    this.pending = { document, title };
    this.checkpoint ||= checkpoint;
    this.publish({
      ...this.current,
      title,
      status: "saving",
      error: undefined,
    });
    void this.flush();
  }

  flush(): Promise<boolean> {
    if (this.running) return this.running;
    if (!this.pending) return Promise.resolve(this.current.status === "saved");
    this.running = Promise.resolve().then(() => this.drain());
    return this.running;
  }

  private async drain() {
    try {
      while (this.pending && this.current.info) {
        const draft = this.pending;
        const checkpoint = this.checkpoint;
        this.checkpoint = false;
        const { info, forked } = await saveDrawing(
          this.current.info,
          draft,
          checkpoint ? "current" : false,
        );
        this.saved = { document: draft.document, title: info.title };
        if (this.pending === draft) this.pending = null;
        else if (forked && this.pending.title === draft.title) {
          this.pending = { ...this.pending, title: info.title };
        }
        this.publish({
          info,
          title: this.pending?.title ?? info.title,
          status: this.pending ? "saving" : "saved",
          forked: forked || this.current.forked,
        });
      }
      return true;
    } catch (error) {
      this.publish({
        ...this.current,
        status: "error",
        error: storageError(error),
      });
      return false;
    } finally {
      this.running = null;
    }
  }
}
