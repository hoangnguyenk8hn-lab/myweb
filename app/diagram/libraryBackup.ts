import { MAX_JSON_BYTES, validDocument } from "./documentIO";
import {
  BACKUP_SIZE_MESSAGE,
  appendLibraryEntries,
  readLibraryEntries,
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
  version: 1;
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

/** One versioned file, one copy per shared asset. Keep private browser ids
 * out of portable files and fail the export if an original is missing. */
export async function backupLibrary(selection?: ReadonlySet<string>) {
  const entries = await readLibraryEntries(selection);
  if (!entries.length) throw new Error("Thư viện chưa có bản vẽ.");
  const keys = new Map<string, string>();
  const drawings = entries.map((entry) => ({
    ...entry,
    document: remap(entry.document, (id) => {
      const previous = keys.get(id);
      if (previous) return previous;
      const next = `asset:${keys.size + 1}`;
      keys.set(id, next);
      return next;
    }),
  }));
  const assets: Record<string, string> = {};
  let bytes = 0;
  for (const [id, key] of keys) {
    const data = await resolveImageAsset(id);
    if (!data || !isEmbeddedImage(data))
      throw new Error("Thiếu ảnh gốc. Hãy chèn lại ảnh trước khi sao lưu.");
    bytes += data.length;
    if (bytes > MAX_JSON_BYTES) throw new Error(BACKUP_SIZE_MESSAGE);
    assets[key] = data;
  }
  const contents: LibraryBackup = {
    format: LIBRARY_FORMAT,
    version: 1,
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
    data.version !== 1 ||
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
      !validDocument(item.document)
    )
      throw new Error(invalid);
    for (const e of item.document.elements)
      if (e.type === "image" && e.imageHref) images.add(e.imageHref);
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
    const entries = drawings.map((entry) => ({
      ...entry,
      document: remap(entry.document, (key) => keys.get(assets[key])!),
    }));
    return await appendLibraryEntries(entries);
  } catch (error) {
    await discardImportedImages([...keys.values()]).catch(() => undefined);
    throw error;
  }
}
