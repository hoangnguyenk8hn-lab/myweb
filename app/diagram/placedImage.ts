import { storeImageAsset } from "./imageAssets";
import { makeElement } from "./currentDocument";
import type { DiagramDocument } from "./types";

export async function placedImage(file: File, page: DiagramDocument) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type))
    throw new Error("Chọn ảnh PNG, JPEG, WebP hoặc GIF.");
  if (file.size > 12 * 1024 * 1024)
    throw new Error("Chọn ảnh không quá 12 MB.");
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
  } catch {
    throw new Error("Không đọc được ảnh.");
  } finally {
    URL.revokeObjectURL(url);
  }
  const scale = Math.min(
    1,
    (page.width - 40) / image.naturalWidth,
    (page.height - 40) / image.naturalHeight,
  );
  const width = image.naturalWidth * scale,
    height = image.naturalHeight * scale;
  const e = makeElement(
    "image",
    (page.width - width) / 2,
    (page.height - height) / 2,
    width,
    height,
  );
  try {
    e.imageHref = await storeImageAsset(file);
  } catch {
    throw new Error(
      "Không lưu được ảnh. Hãy kiểm tra dung lượng và quyền lưu trữ của trình duyệt.",
    );
  }
  e.name = file.name.slice(0, 120);
  return e;
}
