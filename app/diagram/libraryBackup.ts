import { MAX_JSON_BYTES, validDocument } from "./documentIO";
import {
  BACKUP_SIZE_MESSAGE,
  appendLibraryEntries,
  readLibraryEntries,
  validLibraryHistory,
  type LibraryEntry,
} from "./drawingStore";
import {
  discardImportedImages,
  isEmbeddedImage,
  resolveImageAsset,
  storeEmbeddedImages,
} from "./imageAssets";
import type { DiagramDocument } from "./types";

export const LIBRARY_FORMAT = "diagram-draw-library";
export type LibraryBackup = {
  format: typeof LIBRARY_FORMAT;
  version: 1 | 2;
  drawings: LibraryEntry[];
  assets: Record<string, string>;
};
const invalid = "Tệp sao lưu thư viện không hợp lệ hoặc thiếu dữ liệu ảnh.";

function remap(
  document: DiagramDocument,
  reference: (key: string) => string,
): DiagramDocument {
  return {
    ...document,
    elements: document.elements.map((e) =>
      e.type === "image" && e.imageHref
        ? { ...e, imageHref: reference(e.imageHref) }
        : e,
    ),
  };
}

// Reuse the same asset map for all snapshots. Do not include old images
// in the normal latest-only backup, even if they still exist in IndexedDB.
function remapEntry(
  entry: LibraryEntry,
  reference: (key: string) => string,
): LibraryEntry {
  const result: LibraryEntry = {
    title: entry.title,
    archived: entry.archived,
    document: remap(entry.document, reference),
  };
  if (entry.history) {
    result.history = {
      revision: entry.history.revision,
      versions: entry.history.versions.map(
        ({ revision, savedAt, document }) => ({
          revision,
          savedAt,
          document: remap(document, reference),
        }),
      ),
    };
  }
  return result;
}

function* imageReferences(entry: LibraryEntry) {
  function* collect(document: DiagramDocument) {
    for (const e of document.elements)
      if (e.type === "image" && e.imageHref) yield e.imageHref;
  }
  yield* collect(entry.document);
  for (const v of entry.history?.versions ?? []) yield* collect(v.document);
}

/** Different imports can give identical pictures distinct browser IDs. Map
 * the exact MIME type and bytes to one portable key, across every selected
 * drawing and checkpoint, without modifying any local asset or document. */
export async function backupLibrary(
  selection?: ReadonlySet<string>,
  includeHistory = false,
) {
  const entries = await readLibraryEntries(selection, includeHistory);
  if (!entries.length) throw new Error("Thư viện chưa có bản vẽ.");
  const keys = new Map<string, string>();
  const byContent = new Map<string, string>();
  const assets: Record<string, string> = {};
  let bytes = 0;
  for (const entry of entries) {
    for (const id of imageReferences(entry)) {
      if (keys.has(id)) continue;
      const data = await resolveImageAsset(id);
      if (!data || !isEmbeddedImage(data))
        throw new Error("Thiếu ảnh gốc. Hãy chèn lại ảnh trước khi sao lưu.");
      let key = byContent.get(data);
      if (!key) {
        bytes += data.length;
        if (bytes > MAX_JSON_BYTES) throw new Error(BACKUP_SIZE_MESSAGE);
        key = `asset:${byContent.size + 1}`;
        byContent.set(data, key);
        assets[key] = data;
      }
      keys.set(id, key);
    }
  }
  const drawings = entries.map((entry) =>
    remapEntry(entry, (id) => keys.get(id)!),
  );
  const contents: LibraryBackup = {
    format: LIBRARY_FORMAT,
    version: includeHistory ? 2 : 1,
    drawings,
    assets,
  };
  const file = new Blob([JSON.stringify(contents)], {
    type: "application/json",
  });
  if (file.size > MAX_JSON_BYTES) throw new Error(BACKUP_SIZE_MESSAGE);
  return file;
}

/** Validate the entire graph before decoding or writing even the first item. */
export function parseBackup(value: unknown): LibraryBackup {
  const data = value as LibraryBackup;
  if (
    !data ||
    data.format !== LIBRARY_FORMAT ||
    (data.version !== 1 && data.version !== 2) ||
    !Array.isArray(data.drawings) ||
    !data.drawings.length ||
    !data.assets ||
    typeof data.assets !== "object" ||
    Array.isArray(data.assets)
  )
    throw new Error(invalid);
  const images = new Set<string>();
  for (const item of data.drawings) {
    if (
      !item ||
      typeof item.title !== "string" ||
      item.title.length > 100 ||
      typeof item.archived !== "boolean" ||
      (data.version === 1
        ? item.history !== undefined
        : !item.history || !validLibraryHistory(item.history)) ||
      !validDocument(item.document)
    )
      throw new Error(invalid);
    for (const id of imageReferences(item)) images.add(id);
  }
  if (images.size !== Object.keys(data.assets).length) throw new Error(invalid);
  for (const key of images) {
    if (
      !Object.hasOwn(data.assets, key) ||
      typeof data.assets[key] !== "string" ||
      !isEmbeddedImage(data.assets[key])
    )
      throw new Error(invalid);
  }
  return data;
}

export async function restoreBackup(data: LibraryBackup) {
  const { drawings, assets } = parseBackup(data);
  const keys = await storeEmbeddedImages(Object.values(assets));
  try {
    const entries = drawings.map((entry) =>
      remapEntry(entry, (key) => keys.get(assets[key])!),
    );
    return await appendLibraryEntries(entries);
  } catch (error) {
    await discardImportedImages([...keys.values()]).catch(() => undefined);
    throw error;
  }
}
