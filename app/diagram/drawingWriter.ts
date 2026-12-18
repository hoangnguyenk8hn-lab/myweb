import {
  MAX_VERSIONS,
  cleanTitle,
  saveDrawing,
  type Draft,
  type Drawing,
  type DrawingInfo,
} from "./drawingStore";
import { validDocument } from "./documentIO";

type PendingWrite = Draft & { checkpoint: boolean };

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
 * Coalesce only the trailing autosave. Each manual checkpoint keeps the
 * immutable document that was visible when the user requested it. */
export class DrawingWriter {
  private current: Snapshot = empty;
  private saved: Draft | null = null;
  private pending: PendingWrite[] = [];
  private running: Promise<boolean> | null = null;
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
    this.pending = [];
    this.saved = { document, title: info.title };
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
    const tail = this.pending.at(-1);
    const last = tail ?? this.saved;
    const unchanged = last?.document === document && last.title === title;
    const retrying = this.current.status === "error";
    if (unchanged && !checkpoint && !retrying) return;
    const retryCheckpoint = retrying && unchanged && tail?.checkpoint;
    if (!retryCheckpoint) {
      if (tail && !tail.checkpoint) this.pending.pop();
      this.pending.push({ document, title, checkpoint });
      // Even if storage is temporarily unavailable, retain no more manual
      // snapshots than the library can keep, plus the latest autosave.
      if (checkpoint && this.pending.length > MAX_VERSIONS)
        this.pending.shift();
    }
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
    if (!this.pending.length)
      return Promise.resolve(this.current.status === "saved");
    this.running = Promise.resolve().then(() => this.drain());
    return this.running;
  }

  private async drain() {
    try {
      while (this.pending.length && this.current.info) {
        const draft = this.pending[0];
        const { info, forked } = await saveDrawing(
          this.current.info,
          draft,
          draft.checkpoint ? "current" : false,
        );
        this.saved = { document: draft.document, title: info.title };
        // Newer edits can replace an in-flight autosave in the queue.
        if (this.pending[0] === draft) this.pending.shift();
        if (forked) {
          for (const next of this.pending) {
            if (next.title !== draft.title) break;
            next.title = info.title;
          }
        }
        this.publish({
          info,
          title: this.pending.at(-1)?.title ?? info.title,
          status: this.pending.length ? "saving" : "saved",
          forked: forked || this.current.forked,
        });
      }
      return true;
    } catch (error) {
      // Keep valid writes available for retry. A rejected malformed draft
      // must not permanently block a later corrected document.
      const first = this.pending[0];
      if (first && !validDocument(first.document)) this.pending.shift();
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
