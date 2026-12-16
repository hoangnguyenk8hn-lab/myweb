import type { DiagramDocument } from "./types";

const DATABASE = "diagram-draw-assets";
const STORE = "images";
const PREFIX = "asset:";
const dataUrlCache = new Map<string, Promise<string | null>>();
const EMBEDDED_IMAGE =
  /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export const isEmbeddedImage = (value: string) =>
  value.length <= 17_000_000 && EMBEDDED_IMAGE.test(value);

export const isImageAssetReference = (value: string) =>
  /^asset:[a-zA-Z0-9_-]+$/.test(value);

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE))
        request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      // A successful request may still be rolled back (e.g. quota exceeded).
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error("Không thể lưu ảnh."));
    });
  } finally {
    database.close();
  }
}

function id() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

// WebKit can decode a picked File but reject the subsequent IndexedDB
// transaction for Blob objects (notably in ephemeral browser contexts).
// Structured binary bytes avoid browser-specific file handles. Keep reading
// the old Blob records so existing drawings need no write-time migration.
type StoredImage = { type: string; bytes: ArrayBuffer };
async function toRecord(blob: Blob): Promise<StoredImage> {
  if (
    !/^image\/(png|jpeg|webp|gif)$/.test(blob.type) ||
    !blob.size ||
    blob.size > 12 * 1024 * 1024
  )
    throw new Error("Ảnh phải là PNG, JPEG, WebP hoặc GIF và không quá 12 MB.");
  return { type: blob.type, bytes: await blob.arrayBuffer() };
}

export async function storeImageAsset(blob: Blob): Promise<string> {
  const reference = `${PREFIX}${id()}`;
  const record = await toRecord(blob);
  await withStore("readwrite", (store) => store.put(record, reference));
  return reference;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(value: string) {
  const response = await fetch(value);
  if (!response.ok) throw new Error("Dữ liệu ảnh không hợp lệ.");
  return response.blob();
}

export function resolveImageAsset(reference?: string): Promise<string | null> {
  if (!reference) return Promise.resolve(null);
  if (!isImageAssetReference(reference)) return Promise.resolve(reference);
  let cached = dataUrlCache.get(reference);
  if (!cached) {
    cached = withStore<Blob | StoredImage | undefined>("readonly", (store) =>
      store.get(reference),
    ).then((record) => {
      if (!record) return null;
      const blob =
        record instanceof Blob
          ? record
          : new Blob([record.bytes], { type: record.type });
      return blobToDataUrl(blob);
    });
    // Bound the retained base64 payload, and allow a missing asset to be
    // retried after re-import instead of caching a rejection indefinitely.
    if (dataUrlCache.size >= 12)
      dataUrlCache.delete(dataUrlCache.keys().next().value!);
    dataUrlCache.set(reference, cached);
    const forget = () => {
      if (dataUrlCache.get(reference) === cached)
        dataUrlCache.delete(reference);
    };
    void cached.then((value) => {
      if (!value) forget();
    }, forget);
  }
  return cached;
}

/** Decode each distinct embedded image once. A single transaction makes
 * an import atomic, including quota and storage failures. */
export async function externalizeDocumentImages(
  document: DiagramDocument,
): Promise<DiagramDocument> {
  const unique = await storeEmbeddedImages(
    document.elements.flatMap((e) =>
      e.type === "image" && e.imageHref && isEmbeddedImage(e.imageHref)
        ? [e.imageHref]
        : [],
    ),
  );
  if (!unique.size) return document;
  return {
    ...document,
    elements: document.elements.map((element) => {
      const reference = element.imageHref && unique.get(element.imageHref);
      return reference ? { ...element, imageHref: reference } : element;
    }),
  };
}

/** JSON exports stay portable even though autosave/history keep only asset ids. */
export async function portableDocument(
  document: DiagramDocument,
  limit = Infinity,
): Promise<DiagramDocument> {
  // Per-file cache avoids repeated IndexedDB reads when an image is copied
  // many times. Check the expanded data URLs before JSON.stringify allocates
  // a potentially much larger, repeated string.
  const images = new Map<string, string>();
  const elements = [];
  let bytes = 0;
  for (const e of document.elements) {
    if (e.type !== "image" || !e.imageHref) {
      elements.push(e);
      continue;
    }
    const href =
      images.get(e.imageHref) ?? (await resolveImageAsset(e.imageHref));
    if (!href)
      throw new Error(
        "Thiếu ảnh gốc trong trình duyệt. Hãy chèn lại ảnh trước khi xuất.",
      );
    images.set(e.imageHref, href);
    bytes += href.length;
    if (bytes > limit)
      throw new Error(
        "Ảnh nhúng vượt 96 MB. Dùng “Sao lưu thư viện” để chỉ lưu mỗi ảnh một lần hoặc chia nhỏ bản vẽ.",
      );
    elements.push({ ...e, imageHref: href });
  }
  return { ...document, elements };
}

export async function storeEmbeddedImages(values: Iterable<string>) {
  const unique = new Map<string, string>();
  for (const href of values) {
    if (!isEmbeddedImage(href)) throw new Error("Dữ liệu ảnh không hợp lệ.");
    if (!unique.has(href)) unique.set(href, `${PREFIX}${id()}`);
  }
  if (unique.size) {
    // Check each picture before writing any of this import. Decoding in
    // sequence also bounds peak memory on phones with large camera images.
    const images: { key: string; record: StoredImage }[] = [];
    for (const [href, key] of unique) {
      const image = new Image();
      image.src = href;
      try {
        await image.decode();
      } catch {
        throw new Error(
          "Tệp chứa ảnh không đọc được. Hãy kiểm tra lại bản gốc.",
        );
      }
      images.push({ key, record: await toRecord(await dataUrlToBlob(href)) });
    }
    await withStore("readwrite", (store) => {
      for (const { key, record } of images.slice(1)) store.add(record, key);
      return store.add(images[0].record, images[0].key);
    });
  }
  return unique;
}

/** Roll back assets created exclusively for an import whose documents
 * could not be committed. Never delete assets referenced by existing work. */
export async function discardImportedImages(keys: string[]) {
  if (!keys.length) return;
  await withStore("readwrite", (store) => {
    for (const key of keys.slice(1)) store.delete(key);
    return store.delete(keys[0]);
  });
}
