import { CURRENT_STORAGE_KEY } from "./currentDocument";
import { loadDocument, validDocument, MAX_JSON_BYTES } from "./documentIO";
import type { DiagramDocument } from "./types";

const DATABASE = "diagram-draw-library";
const STORES = ["catalog", "drawings", "versions", "preferences"] as const;
const LAST_OPENED = "last-opened";
export const MAX_VERSIONS = 12;
const CHECKPOINT_INTERVAL = 5 * 60_000;
export const LEGACY_KEYS = [
  CURRENT_STORAGE_KEY,
  "diagram-draw-current-v2",
  "diagram-draw-rebuilt-document-v1",
];

export type Version = { revision: number; savedAt: number; count: number };
export type DrawingInfo = {
  id: string;
  title: string;
  revision: number;
  updatedAt: number;
  width: number;
  height: number;
  count: number;
  archived: boolean;
  versions: Version[];
};
export type Drawing = { info: DrawingInfo; document: DiagramDocument };
export type Draft = { title: string; document: DiagramDocument };

export function cleanTitle(title: string) {
  return title.normalize("NFC").trim().slice(0, 100) || "Bản vẽ chưa đặt tên";
}

function uid() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      for (const name of STORES) request.result.createObjectStore(name);
    };
    request.onblocked = () =>
      reject(new Error("Hãy đóng các tab Diagram Draw cũ rồi thử lại."));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

const read = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

type Stores = { [K in (typeof STORES)[number]]: IDBObjectStore };

/** Only await IDB requests inside this function's action. Errors abort the
 * entire update. Success means that the transaction actually committed. */
async function transaction<T>(
  mode: IDBTransactionMode,
  action: (stores: Stores) => Promise<T>,
): Promise<T> {
  const db = await database();
  try {
    const tx = db.transaction([...STORES], mode);
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Không thể lưu bản vẽ."));
    });
    const stores = Object.fromEntries(
      STORES.map((key) => [key, tx.objectStore(key)]),
    ) as Stores;
    const result = action(stores).catch((error: unknown) => {
      try {
        tx.abort();
      } catch {
        /* already aborted */
      }
      throw error;
    });
    const [value] = await Promise.all([result, committed]);
    return value;
  } finally {
    db.close();
  }
}

export function listDrawings(): Promise<DrawingInfo[]> {
  return transaction("readonly", async ({ catalog }) => {
    const info: DrawingInfo[] = await read(catalog.getAll());
    return info.sort((a, b) => b.updatedAt - a.updatedAt);
  });
}

async function getDrawing(stores: Stores, id: string): Promise<Drawing> {
  const [info, document] = await Promise.all([
    read(stores.catalog.get(id)),
    read(stores.drawings.get(id)),
  ]);
  if (!info || !validDocument(document))
    throw new Error("Không thể đọc bản vẽ. Dữ liệu gốc vẫn được giữ lại.");
  return { info, document };
}

export function openDrawing(id: string) {
  return transaction("readwrite", async (stores) => {
    const drawing = await getDrawing(stores, id);
    if (drawing.info.archived)
      throw new Error("Hãy khôi phục bản vẽ trong kho lưu trữ.");
    stores.preferences.put(id, LAST_OPENED);
    return drawing;
  });
}

async function readVersion(
  store: IDBObjectStore,
  id: string,
  revision: number,
) {
  const document = await read(store.get([id, revision]));
  if (!validDocument(document)) throw new Error("Không thể mở phiên bản này.");
  return document;
}

export function getVersion(id: string, revision: number) {
  return transaction("readonly", ({ versions }) =>
    readVersion(versions, id, revision),
  );
}

export function archiveDrawing(info: DrawingInfo, archived: boolean) {
  return transaction("readwrite", async ({ catalog, preferences }) => {
    const latest: DrawingInfo | undefined = await read(catalog.get(info.id));
    if (!latest || latest.revision !== info.revision)
      throw new Error("Bản vẽ đã thay đổi ở tab khác. Hãy mở lại thư viện.");
    catalog.put(
      { ...latest, archived, revision: latest.revision + 1 },
      info.id,
    );
    if (archived && (await read(preferences.get(LAST_OPENED))) === info.id)
      preferences.delete(LAST_OPENED);
  });
}

type LibraryHistory = {
  revision: number;
  versions: (Omit<Version, "count"> & { document: DiagramDocument })[];
};

export type LibraryEntry = Draft & {
  archived: boolean;
  history?: LibraryHistory;
};

// A manual checkpoint can be at the current revision. All older checkpoints
// must descend strictly so the next save cannot overwrite an imported key.
export function validLibraryHistory(history: LibraryHistory) {
  if (
    !history ||
    !Number.isSafeInteger(history.revision) ||
    history.revision < 1 ||
    history.revision > Number.MAX_SAFE_INTEGER / 2 ||
    !Array.isArray(history.versions) ||
    history.versions.length > MAX_VERSIONS
  )
    return false;
  let upper = history.revision + 1;
  for (const version of history.versions) {
    if (
      !version ||
      !Number.isSafeInteger(version.revision) ||
      version.revision < 1 ||
      version.revision >= upper ||
      !Number.isSafeInteger(version.savedAt) ||
      version.savedAt < 0 ||
      !Number.isFinite(new Date(version.savedAt).getTime()) ||
      !validDocument(version.document)
    )
      return false;
    upper = version.revision;
  }
  return true;
}

function addDrawing(
  stores: Stores,
  draft: Draft,
  now: number,
  options: {
    archived?: boolean;
    activate?: boolean;
    history?: LibraryHistory;
  } = {},
): Drawing {
  const { document } = draft;
  const info: DrawingInfo = {
    id: uid(),
    title: cleanTitle(draft.title),
    revision: options.history?.revision ?? 1,
    updatedAt: now,
    count: document.elements.length,
    width: document.width,
    height: document.height,
    archived: options.archived ?? false,
    versions:
      options.history?.versions.map(({ revision, savedAt, document }) => ({
        revision,
        savedAt,
        count: document.elements.length,
      })) ?? [],
  };
  stores.catalog.add(info, info.id);
  stores.drawings.add(document, info.id);
  for (const v of options.history?.versions ?? [])
    stores.versions.add(v.document, [info.id, v.revision]);
  if (options.activate !== false) stores.preferences.put(info.id, LAST_OPENED);
  return { info, document };
}

export const BACKUP_SIZE_MESSAGE =
  "Sao lưu vượt 96 MB. Trong Bản vẽ của tôi, hãy bỏ chọn lịch sử, chọn ít bản hơn hoặc chia nhỏ bản vẽ có nhiều ảnh.";

/** Read a consistent library revision. Assets are immutable and resolved
 * after this transaction so no external work keeps the database locked.
 * A partial backup must never read excluded drawings or silently omit one. */
export async function readLibraryEntries(
  selection?: ReadonlySet<string>,
  includeHistory = false,
): Promise<LibraryEntry[]> {
  const requested = selection ? [...selection] : undefined;
  if (requested?.length === 0) throw new Error("Hãy chọn bản vẽ để sao lưu.");
  return transaction("readonly", async (stores) => {
    const ids = requested ?? (await read(stores.catalog.getAllKeys()));
    const result: LibraryEntry[] = [];
    let size = 0;
    function account(document: DiagramDocument) {
      size += JSON.stringify(document).length;
      if (size > MAX_JSON_BYTES) throw new Error(BACKUP_SIZE_MESSAGE);
    }
    for (const id of ids) {
      if (typeof id !== "string") throw new Error("Mã bản vẽ không hợp lệ.");
      const { document, info } = await getDrawing(stores, id);
      account(document);
      const entry: LibraryEntry = {
        title: info.title,
        archived: info.archived,
        document,
      };
      if (includeHistory) {
        const versions: LibraryHistory["versions"] = [];
        for (const { revision, savedAt } of info.versions) {
          const snapshot = await readVersion(stores.versions, id, revision);
          account(snapshot);
          versions.push({ revision, savedAt, document: snapshot });
        }
        entry.history = { revision: info.revision, versions };
      }
      result.push(entry);
    }
    return result;
  });
}

/** Imports add independent copies without replacing existing work,
 * modifying its history or hijacking the currently open drawing. */
export async function appendLibraryEntries(entries: LibraryEntry[]) {
  for (const entry of entries) {
    ensureValid(entry.document);
    if (entry.history !== undefined && !validLibraryHistory(entry.history))
      throw new Error("Lịch sử phiên bản không hợp lệ.");
  }
  return transaction("readwrite", async (stores) => {
    const current: DrawingInfo[] = await read(stores.catalog.getAll());
    const titles = new Set(current.map((d) => d.title));
    const counts = new Map<string, number>();
    return entries.map((entry) => {
      const stem = cleanTitle(entry.title);
      let title = stem,
        n = counts.get(stem) ?? 1;
      while (titles.has(title)) {
        const suffix = ` (${++n})`;
        title = stem.slice(0, 100 - suffix.length) + suffix;
      }
      counts.set(stem, n);
      titles.add(title);
      const result = addDrawing(
        stores,
        { title, document: entry.document },
        Date.now(),
        {
          archived: entry.archived,
          history: entry.history,
          activate: false,
        },
      );
      return result.info;
    });
  });
}

function ensureValid(document: DiagramDocument) {
  if (!validDocument(document))
    throw new Error(
      "Bản vẽ vượt giới hạn. Vui lòng hoàn tác thay đổi gần nhất.",
    );
}

export function createDrawing(draft: Draft) {
  ensureValid(draft.document);
  return transaction("readwrite", async (stores) =>
    addDrawing(stores, draft, Date.now()),
  );
}

/** Compare-and-swap in the same transaction as the write. Two open tabs
 * cannot silently replace each other's work. A stale tab gets its own copy. */
export function saveDrawing(
  base: DrawingInfo,
  draft: Draft,
  checkpoint: boolean | "current" = false,
  now = Date.now(),
): Promise<{ info: DrawingInfo; forked: boolean }> {
  ensureValid(draft.document);
  return transaction("readwrite", async (stores) => {
    const { catalog, drawings, versions } = stores;
    const current: DrawingInfo | undefined = await read(catalog.get(base.id));
    if (!current || current.revision !== base.revision || current.archived) {
      const copy = addDrawing(
        stores,
        {
          ...draft,
          title: `${cleanTitle(draft.title).slice(0, 78)} (bản sao từ tab)`,
        },
        now,
      );
      if (checkpoint === "current") {
        copy.info.versions.push({
          revision: 1,
          savedAt: now,
          count: copy.info.count,
        });
        versions.put(draft.document, [copy.info.id, 1]);
        catalog.put(copy.info, copy.info.id);
      }
      return { info: copy.info, forked: true };
    }
    const previous = current.versions;
    const takeSnapshot =
      checkpoint ||
      !previous.length ||
      now - previous[0].savedAt >= CHECKPOINT_INTERVAL;
    const history = [...previous];
    if (takeSnapshot) {
      // Automatic history retains the last committed drawing. A manual
      // checkpoint must contain the drawing the person sees when they click,
      // even if a coalesced autosave has not finished yet.
      const manual = checkpoint === "current";
      const snapshot = manual
        ? draft.document
        : await read(drawings.get(current.id));
      ensureValid(snapshot);
      const revision = current.revision + Number(manual);
      if (history[0]?.revision !== revision) {
        history.unshift({
          revision,
          savedAt: manual ? now : current.updatedAt,
          count: snapshot.elements.length,
        });
        versions.put(snapshot, [current.id, revision]);
      }
      for (const expired of history.splice(MAX_VERSIONS))
        versions.delete([current.id, expired.revision]);
    }
    const { document } = draft;
    const info = {
      ...current,
      title: cleanTitle(draft.title),
      updatedAt: now,
      count: document.elements.length,
      width: document.width,
      height: document.height,
      revision: current.revision + 1,
      versions: history,
    };
    catalog.put(info, info.id);
    drawings.put(document, info.id);
    return { info, forked: false };
  });
}

async function lastDrawing(stores: Stores) {
  const id: string | undefined = await read(
    stores.preferences.get(LAST_OPENED),
  );
  if (id) return getDrawing(stores, id);
  const available: DrawingInfo[] = await read(stores.catalog.getAll());
  const recent = available
    .filter((d) => !d.archived)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return recent ? getDrawing(stores, recent.id) : null;
}

/** Leave all legacy keys untouched. A valid empty drawing is also real work.
 * A second tab can finish the first launch while we migrate images. */
export async function startLibrary(
  example: () => Draft,
  legacy: () => string | null,
) {
  const last = await transaction("readonly", lastDrawing);
  if (last) return last;
  const raw = legacy();
  let first: Draft;
  if (raw !== null) {
    let document;
    try {
      document = await loadDocument(JSON.parse(raw));
    } catch {
      /* handle below */
    }
    if (!document)
      throw new Error(
        "Không đọc được bản lưu cũ. Ứng dụng đã giữ nguyên dữ liệu cũ.",
      );
    first = { title: "Bản vẽ đã lưu", document };
  } else first = example();
  ensureValid(first.document);
  return transaction(
    "readwrite",
    async (stores) =>
      (await lastDrawing(stores)) ?? addDrawing(stores, first, Date.now()),
  );
}

export function legacyDrawing() {
  for (const key of LEGACY_KEYS) {
    const raw = localStorage.getItem(key);
    if (raw !== null) return raw;
  }
  return null;
}
