import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const home = process.env.DIAGRAM_TEST_URL || "/";
const canvas = (page) => page.getByRole("application", { name: "Vùng vẽ" });
const objects = (page) => canvas(page).locator("[data-element-id]");
const button = (page, name) => page.getByRole("button", { name, exact: true });
const tool = (page, id) => page.locator(`#drawing-tools [data-tool="${id}"]`);
const title = (page) => page.locator(".document-title");
const saved = (page) =>
  expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "saved",
  );
async function start(page) {
  await page.goto(home);
  await expect(canvas(page)).toBeVisible();
  await saved(page);
}
async function blank(page) {
  await button(page, "Tệp").click();
  await button(page, "Bản vẽ mới").click();
  await expect(objects(page)).toHaveCount(0);
  await expect(title(page)).toHaveText("Bản vẽ chưa đặt tên");
}
async function coordinate(page, x, y) {
  return canvas(page).evaluate(
    (svg, p) => {
      const q = new DOMPoint(...p).matrixTransform(svg.getScreenCTM());
      return [q.x, q.y];
    },
    [x, y],
  );
}
async function drag(page, from, to) {
  await page.mouse.move(...(await coordinate(page, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await coordinate(page, ...to)), { steps: 8 });
  await page.mouse.up();
}
async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent("download"), action()]);
  const bytes = await readFile(await file.path());
  // WebKit may return decomposed Vietnamese characters on macOS.
  return { name: file.suggestedFilename().normalize("NFC"), bytes };
}
async function json(page) {
  await button(page, "Xuất tệp").click();
  const file = await download(page, () =>
    button(page, "JSON có thể chỉnh sửa").click(),
  );
  return { ...file, document: JSON.parse(file.bytes.toString()) };
}

const errors = new WeakMap();
test.beforeEach(async ({ page, context, browserName }) => {
  errors.set(page, []);
  if (home.startsWith("file:")) {
    // WebKit blocks file: navigation itself in offline mode. Trap and
    // reject all network requests in every engine, including pop-ups.
    await context.route(/^https?:/i, (route) => {
      errors
        .get(page)
        .push(
          `Unexpected network request: ${route.request().url().slice(0, 120)}`,
        );
      return route.abort("internetdisconnected");
    });
    if (browserName !== "webkit") await context.setOffline(true);
  }
  context.on("weberror", (event) =>
    errors.get(page).push(event.error().message.slice(0, 250)),
  );
  context.on("console", (msg) => {
    if (msg.type() === "error") errors.get(page).push(msg.text().slice(0, 250));
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

test("create, rename, draw, edit, undo, redo and reopen in the same browser", async ({
  page,
}) => {
  await start(page);
  await expect(objects(page)).toHaveCount(19);
  await blank(page);
  await title(page).click();
  const name = page.getByRole("textbox", { name: "Tên bản vẽ" });
  await name.fill("Hình học 01");
  await name.press("Enter");
  await tool(page, "shape:rectangle").click();
  await drag(page, [130, 130], [370, 300]);
  await expect(objects(page)).toHaveCount(1);
  await expect(page.getByLabel("Màu nét", { exact: true })).toBeVisible();
  const thickness = page.getByLabel("Độ dày nét", { exact: true });
  await thickness.fill("4");
  await thickness.press("Enter");
  await expect(thickness).toHaveValue("4");
  await button(page, "Hoàn tác").click();
  await expect(thickness).toHaveValue("1");
  await button(page, "Làm lại").click();
  await expect(thickness).toHaveValue("4");
  await saved(page);
  await page.reload();
  await expect(title(page)).toHaveText("Hình học 01");
  await expect(objects(page)).toHaveCount(1);
  const file = await json(page);
  expect(file.name).toBe("Hình học 01.json");
  expect(file.document.elements[0].style.strokeWidth).toBe(4);
  await blank(page);
  await page.locator('input[accept*=".json"]').setInputFiles({
    name: file.name,
    mimeType: "application/json",
    buffer: file.bytes,
  });
  await expect(title(page)).toHaveText("Hình học 01");
  expect((await json(page)).document).toEqual(file.document);
});

test("closing the last tab and reopening keeps ink and formulas editable", async ({
  page,
  context,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "freehand").click();
  await drag(page, [60, 70], [240, 120]);
  await tool(page, "text").click();
  await clickAt(page, 90, 260);
  const field = page.locator("math-field");
  await expect(field).toBeVisible({ timeout: 20000 });
  await field.evaluate((element) => {
    element.value = "\\sqrt{2}";
    element.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await page.locator('.inline-editor-actions button[title="Xác nhận"]').click();
  await expect(objects(page)).toHaveCount(2);
  await saved(page);
  const before = (await json(page)).document;
  await page.close();
  const reopened = await context.newPage();
  await start(reopened);
  await expect(objects(reopened)).toHaveCount(2);
  await expect(canvas(reopened).locator('[data-mml-node="math"]')).toHaveCount(
    1,
  );
  expect((await json(reopened)).document).toEqual(before);
  await tool(reopened, "freehand").click();
  await drag(reopened, [290, 150], [490, 300]);
  await expect(objects(reopened)).toHaveCount(3);
  await saved(reopened);
});

test("selection, group duplication and hiding a layer preserve editable JSON", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "shape:circle").click();
  await drag(page, [70, 60], [240, 230]);
  await tool(page, "line").click();
  await drag(page, [340, 300], [540, 400]);
  await page.keyboard.press("Control+a");
  await button(page, "Nhóm").click();
  await button(page, "Nhân đôi").click();
  await expect(objects(page)).toHaveCount(4);
  const data = (await json(page)).document;
  expect(data.elements[0].groupId).toBeTruthy();
  expect(data.elements[2].groupId).toBe(data.elements[3].groupId);
  expect(data.elements[2].groupId).not.toBe(data.elements[0].groupId);
  await button(page, "Ẩn Đoạn thẳng").first().click();
  await expect(objects(page)).toHaveCount(3);
  await saved(page);
  await page.reload();
  await expect(objects(page)).toHaveCount(3);
  expect(
    (await json(page)).document.elements.filter((e) => e.hidden),
  ).toHaveLength(1);
  await button(page, "Hiện Đoạn thẳng").click();
  await expect(objects(page)).toHaveCount(4);
});

test("export real SVG, PNG, JPEG, and TeX without editor handles", async ({
  page,
}) => {
  await start(page);
  await expect(
    canvas(page).locator('[data-mml-node="math"]').first(),
  ).toBeVisible();
  await button(page, "Tắt").click();
  await page.keyboard.press("Control+a");
  for (const format of ["SVG", "PNG", "JPEG"]) {
    await button(page, "Xuất tệp").click();
    await button(page, "Ảnh PNG, JPEG, SVG").click();
    await button(page, format).click();
    if (format === "SVG") {
      await page.getByRole("switch", { name: "Kèm lưới" }).check();
      await page.getByRole("switch", { name: "Nền trong suốt" }).check();
    }
    const { bytes, name } = await download(page, () =>
      button(page, "Tải ảnh").click(),
    );
    expect(name).toMatch(/^Định lý Pythagore\./);
    if (format === "SVG") {
      const svg = bytes.toString();
      expect(svg).not.toMatch(
        /data-ui|data-hit-area|data-canvas-background|selection-layer/,
      );
      expect(svg).toMatch(/data-grid/);
      expect(svg).toMatch(/data-mml-node/);
      expect(
        await page.evaluate(
          (source) =>
            new DOMParser()
              .parseFromString(source, "image/svg+xml")
              .querySelector("parsererror")?.textContent ?? "",
          svg,
        ),
      ).toBe("");
    } else if (format === "PNG") {
      expect(bytes.readUInt32BE(16)).toBe(1600);
      expect(bytes.readUInt32BE(20)).toBe(1200);
    } else expect(bytes.readUInt16BE(0)).toBe(0xffd8);
  }
  await button(page, "Xuất tệp").click();
  const tex = await download(page, () =>
    button(page, "Tài liệu LaTeX (.tex)").click(),
  );
  expect(tex.bytes.toString()).toContain("\\begin{tikzpicture}");
  expect(tex.bytes.toString()).toContain("a^2 + b^2 = c^2");
  expect(tex.bytes.length).toBeLessThan(6000);
});

test("multi-tab writes fork the stale drawing instead of losing either edit", async ({
  page,
  context,
}) => {
  await start(page);
  await blank(page);
  const other = await context.newPage();
  await start(other);
  await tool(page, "shape:rectangle").click();
  await drag(page, [210, 160], [400, 310]);
  await saved(page);
  await tool(other, "line").click();
  await drag(other, [50, 40], [410, 40]);
  await expect(title(other)).toContainText("bản sao từ tab");
  await saved(other);
  await button(other, "Tệp").click();
  await button(other, "Bản vẽ của tôi").click();
  await expect(other.locator(".document-row")).toHaveCount(3);
  expect((await json(page)).document.elements[0].shape).toBe("rectangle");
  await other.close();
});
async function fileAction(page, name) {
  await button(page, "Tệp").click();
  await button(page, name).click();
}
async function clickAt(page, x, y) {
  await page.mouse.click(...(await coordinate(page, x, y)));
}

test("plain text and math each make a single undo step and Escape rolls back edits", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "plain-text").click();
  await clickAt(page, 115, 90);
  const text = page.getByLabel("Nội dung văn bản");
  await text.fill("Tam giác vuông\nĐỉnh thứ nhất");
  await text.press("Control+Enter");
  await expect(text).toHaveCount(0);
  await expect(objects(page)).toHaveCount(1);
  await button(page, "Chỉnh sửa").click();
  await text.fill("Không giữ nội dung này");
  await text.press("Escape");
  await expect(objects(page).first()).toContainText("Đỉnh thứ nhất");
  await button(page, "Hoàn tác").click();
  await expect(objects(page)).toHaveCount(0);
  await button(page, "Làm lại").click();
  await tool(page, "text").click();
  await clickAt(page, 250, 360);
  const math = page.locator("math-field");
  await expect(math).toBeVisible({ timeout: 20000 });
  await math.evaluate((field) => {
    field.value = "a^2+b^2=c^2";
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await expect(canvas(page).locator('[data-mml-node="math"]')).toHaveCount(1);
  await page.locator('.inline-editor-actions button[title="Xác nhận"]').click();
  await saved(page);
  const data = (await json(page)).document;
  expect(data.elements.map((e) => e.text)).toEqual([
    "Tam giác vuông\nĐỉnh thứ nhất",
    "a^2+b^2=c^2",
  ]);
  await button(page, "Hoàn tác").click();
  await expect(objects(page)).toHaveCount(1);
  await button(page, "Làm lại").click();
  await expect(objects(page)).toHaveCount(2);
});

test("TikZ diagnostics, editable insertion and undo preserve the original sheet", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await button(page, "Nhập TikZ").click();
  const input = page.getByLabel("Mã TikZ", { exact: true });
  const insert = button(page, "Thêm vào trang");
  await input.fill(String.raw`\begin{tikzpicture}
\draw (A) -- (3,3);
\end{tikzpicture}`);
  await expect(insert).toBeDisabled();
  await expect(page.getByText(/Dòng 2/)).toBeVisible();
  await button(page, "Dùng ví dụ").click();
  await expect(page.getByLabel("Xem trước TikZ")).toBeVisible();
  await expect(insert).toBeEnabled();
  await insert.click();
  await expect(objects(page)).toHaveCount(4);
  const data = (await json(page)).document;
  expect(data.elements[0].type).toBe("polyline");
  expect(data.elements[0].points).toHaveLength(3);
  await button(page, "Hoàn tác").click();
  await expect(objects(page)).toHaveCount(0);
  await button(page, "Làm lại").click();
  await expect(objects(page)).toHaveCount(4);
});

test("TikZ and STY files load together or separately, update the preview, and survive editing", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await button(page, "Nhập TikZ").click();
  const files = page.locator(".tikz-import input[type=file]");
  const file = (name, source) => ({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
  const drawing = file(
    "figure.tikz",
    String.raw`\begin{tikzpicture}
\draw[outline] (0,0)--(3,1);
\end{tikzpicture}
\begin{tikzpicture}
\draw[outline] (1,1) circle (1);
\tagAt{1,1}
\end{tikzpicture}`,
  );
  const library = file(
    "ink.sty",
    String.raw`\definecolor{Indigo}{HTML}{2455AB}
\tikzset{outline/.style={draw=Indigo,very thick}}
\newcommand{\tagAt}[1]{\node at (#1) {$P$};}`,
  );
  await files.setInputFiles([drawing, library]);
  const preview = page.getByLabel("Xem trước TikZ");
  const insert = button(page, "Thêm vào trang");
  await expect(preview).toBeVisible();
  await page.getByLabel("Chọn hình TikZ").selectOption("1");
  await expect(preview.locator("[data-element-id]")).toHaveCount(2);
  await button(page, "ink.sty").click();
  await expect(page.getByLabel("Mã kiểu", { exact: true })).toHaveAttribute(
    "readonly",
    "",
  );
  await button(page, "Gỡ ink.sty").click();
  await expect(preview).toHaveCount(0);
  await expect(insert).toBeDisabled();
  await files.setInputFiles(library);
  await expect(insert).toBeEnabled();
  await insert.click();
  await expect(objects(page)).toHaveCount(2);
  const { document } = await json(page);
  expect(document.elements[0].style.stroke).toBe("#2455ab");
  expect(document.elements[1].text).toBe("P");
  await button(page, "Hoàn tác").click();
  await expect(objects(page)).toHaveCount(0);
  await button(page, "Nhập TikZ").click();
  await expect(button(page, "ink.sty")).toBeVisible();
  await files.setInputFiles([drawing, file("other.tex", "")]);
  await expect(insert).toBeDisabled();
  await expect(page.getByText(/Mỗi lần chọn/)).toBeVisible();
  await files.setInputFiles(file("next.tex", "\\draw[outline] (1,0)--(2,0);"));
  await insert.click();
  await expect(objects(page)).toHaveCount(1);
  await saved(page);
  await page.reload();
  await expect(objects(page)).toHaveCount(1);
  await button(page, "Nhập TikZ").click();
  await expect(button(page, "ink.sty")).toHaveCount(0);
});

test("the inspector can be tucked away and restored without changing the drawing", async ({
  page,
}) => {
  await start(page);
  const width = (await canvas(page).boundingBox()).width;
  await button(page, "Ẩn bảng thuộc tính").click();
  await expect(page.locator("#inspector")).toBeHidden();
  await expect
    .poll(async () => (await canvas(page).boundingBox()).width)
    .toBeGreaterThanOrEqual(width);
  await button(page, "Hiện bảng thuộc tính").click();
  await expect(page.locator("#inspector")).toBeVisible();
  await expect(objects(page)).toHaveCount(19);
});

test("plot preview validates formulas, fits tabular data and keeps the 3D view after reload", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await button(page, "Đồ thị").click();
  await button(page, "Hàm số").click();
  const expr = page.getByLabel("Biểu thức", { exact: true });
  const apply = button(page, "Áp dụng");
  await expr.fill("cos(");
  await expect(apply).toBeDisabled();
  await expr.fill("1/(x-0.37)\n2x²");
  await expect(page.getByLabel("Xem trước đồ thị")).toBeVisible();
  await apply.click();
  await expect(objects(page)).toHaveCount(1);
  await button(page, "Chỉnh sửa đồ thị").click();
  await page.locator(".plot-dialog select").selectOption("bar");
  await page.getByLabel("Dữ liệu", { exact: true }).fill("1,4\n2,x\n3,6");
  await expect(page.locator(".plot-dialog").getByRole("alert")).toContainText(
    "Dòng 2",
  );
  await expect(apply).toBeDisabled();
  await page
    .getByLabel("Dữ liệu", { exact: true })
    .fill("100,40\n200,55\n300,65");
  await button(page, "Khớp dữ liệu").click();
  await apply.click();
  const bars = (await json(page)).document.elements[0].plot;
  expect(bars.kind).toBe("bar");
  expect(bars.xMax).toBeGreaterThan(300);
  expect(bars.yMax).toBeGreaterThan(65);
  await button(page, "Chỉnh sửa đồ thị").click();
  await page.locator(".plot-dialog select").selectOption("surface");
  await expr.fill("cos(x)*sin(y)");
  await page.getByRole("slider", { name: /Góc xoay/ }).fill("78");
  await apply.click();
  await saved(page);
  await page.reload();
  await saved(page);
  const surface = (await json(page)).document.elements[0].plot;
  expect(surface.kind).toBe("surface");
  expect(surface.azimuth).toBe(78);
  expect(surface.expressions[0]).toBe("cos(x)*sin(y)");
});

test("checkpoints restore into independent copies and archive is reversible", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "line").click();
  await drag(page, [80, 70], [300, 115]);
  await saved(page);
  await fileAction(page, "Lưu mốc phiên bản");
  await saved(page);
  await tool(page, "shape:rectangle").click();
  await drag(page, [315, 200], [610, 310]);
  await saved(page);
  await button(page, "Lịch sử phiên bản").click();
  await page.getByText("Mở bản sao", { exact: true }).first().click();
  await expect(title(page)).toContainText("khôi phục");
  await expect(objects(page)).toHaveCount(1);
  await fileAction(page, "Bản vẽ của tôi");
  await button(page, "Lưu trữ Bản vẽ chưa đặt tên").click();
  await expect(page.locator(".document-row")).toHaveCount(2);
  await button(page, "Kho lưu trữ").click();
  await button(page, "Khôi phục Bản vẽ chưa đặt tên").click();
  await expect(page.locator(".document-row")).toHaveCount(0);
  await button(page, "Về thư viện").click();
  await page
    .locator(".document-row")
    .filter({ hasText: "2 đối tượng" })
    .locator("button")
    .first()
    .click();
  await expect(objects(page)).toHaveCount(2);
  await expect(title(page)).toHaveText("Bản vẽ chưa đặt tên");
});

test("image assets survive reload, portable JSON and embedded SVG", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  const png = await canvas(page).screenshot();
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: "Minh họa.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(objects(page)).toHaveCount(1);
  await saved(page);
  await page.reload();
  await expect(canvas(page).locator("image")).toHaveAttribute(
    "href",
    /^data:image\/png;base64,/,
  );
  const file = await json(page);
  expect(file.document.elements[0].imageHref).toBe(
    "data:image/png;base64," + png.toString("base64"),
  );
  await blank(page);
  await page.locator('input[accept*=".json"]').setInputFiles({
    name: file.name,
    mimeType: "application/json",
    buffer: file.bytes,
  });
  await expect(canvas(page).locator("image")).toHaveAttribute(
    "href",
    /^data:image\/png;base64,/,
  );
  await button(page, "Xuất tệp").click();
  await button(page, "Ảnh PNG, JPEG, SVG").click();
  await button(page, "SVG").click();
  const svg = await download(page, () => button(page, "Tải ảnh").click());
  expect(svg.bytes.toString()).toContain(
    "data:image/png;base64," + png.toString("base64"),
  );
  expect(svg.bytes.toString()).not.toMatch(/data-image-asset|asset:\/\//);
});

test("zoom stays anchored after switching sheets and polygon vertices can be corrected", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  const before = await coordinate(page, 270, 210);
  const oldWidth = (await canvas(page).boundingBox()).width;
  await page.mouse.move(...before);
  await canvas(page).dispatchEvent("wheel", {
    clientX: before[0],
    clientY: before[1],
    deltaY: -65,
    ctrlKey: true,
  });
  await expect
    .poll(async () => (await canvas(page).boundingBox()).width)
    .toBeGreaterThan(oldWidth);
  const after = await coordinate(page, 270, 210);
  expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(
    2,
  );
  await button(page, "Vừa trang").click();
  await tool(page, "polyline").click();
  await clickAt(page, 120, 130);
  await clickAt(page, 260, 260);
  await clickAt(page, 210, 310);
  await button(page, "Bỏ đỉnh cuối").click();
  await expect(button(page, "Hoàn tất")).toBeDisabled();
  await clickAt(page, 420, 80);
  await button(page, "Hoàn tất").click();
  const data = (await json(page)).document;
  expect(data.elements[0].points).toHaveLength(3);
  await button(page, "Hoàn tác").click();
  await expect(objects(page)).toHaveCount(0);
});

test.describe("compact workspace", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    deviceScaleFactor: 2,
    // Firefox supports touch contacts but has no mobile layout emulation.
    isMobile: async ({ browserName }, provide) =>
      provide(browserName === "firefox" ? undefined : true),
  });
  test("touch tools fit a phone screen and a two-finger gesture leaves no pen stroke", async ({
    page,
    browserName,
  }) => {
    await start(page);
    await button(page, "Tệp").tap();
    await button(page, "Bản vẽ mới").tap();
    await expect(objects(page)).toHaveCount(0);
    await saved(page);
    const quick = page.locator(".quick-tools");
    await quick.locator('[data-tool="shape:circle"]').tap();
    await page.touchscreen.tap(...(await coordinate(page, 200, 160)));
    await expect(objects(page)).toHaveCount(1);
    await quick.getByRole("button", { name: "Xóa" }).tap();
    await expect(objects(page)).toHaveCount(0);
    await quick.locator('[data-tool="freehand"]').tap();
    await expect(canvas(page)).toHaveCSS("cursor", /url\(.+svg/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    // The native multi-contact injection API is Chromium-specific.
    if (browserName === "chromium") {
      const session = await page.context().newCDPSession(page);
      const send = (type, points) =>
        session.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1 })),
        });
      const a = await coordinate(page, 290, 300),
        b = await coordinate(page, 510, 300);
      const width = (await canvas(page).boundingBox()).width;
      await send("touchStart", [a]);
      await send("touchStart", [a, b]);
      await send("touchMove", [
        [a[0] - 24, a[1] + 12],
        [b[0] + 24, b[1] + 12],
      ]);
      await send("touchEnd", []);
      await expect
        .poll(async () => (await canvas(page).boundingBox()).width)
        .toBeGreaterThan(width * 1.4);
      await expect(objects(page)).toHaveCount(0);
      // Keep this a fast swipe. A native fling can swallow the first tap
      // after pen-up even when the drawing itself was committed correctly.
      await send("touchStart", [a]);
      await send("touchMove", [b]);
      await send("touchEnd", []);
      await session.detach();
      await expect(objects(page)).toHaveCount(1);
      await saved(page);
      await button(page, "Xuất tệp").tap();
      await expect(button(page, "Xuất tệp")).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      const file = await download(page, () =>
        button(page, "JSON có thể chỉnh sửa").tap(),
      );
      expect(JSON.parse(file.bytes.toString()).elements[0].type).toBe(
        "freehand",
      );
      await expect(button(page, "Xuất tệp")).toHaveAttribute(
        "aria-expanded",
        "false",
      );
    }
    const tools = button(page, "Công cụ");
    await tools.tap();
    await expect(tools).toHaveAttribute("aria-expanded", "true");
    await expect(tool(page, "polyline")).toBeVisible();
    await tool(page, "polyline").tap();
    await expect(tools).toHaveAttribute("aria-expanded", "false");
    for (const pt of [
      [220, 180],
      [350, 300],
      [570, 220],
    ])
      await page.touchscreen.tap(...(await coordinate(page, ...pt)));
    await button(page, "Hoàn tất").tap();
    await expect(objects(page)).toHaveCount(browserName === "chromium" ? 2 : 1);
  });
});
test("a full library backup deduplicates images and restores as independent copies", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  const png = await canvas(page).screenshot();
  await page
    .locator('input[accept^="image/png"]')
    .setInputFiles({ name: "Bản gốc.png", mimeType: "image/png", buffer: png });
  await expect(objects(page)).toHaveCount(1);
  await button(page, "Nhân đôi").click();
  await saved(page);
  await fileAction(page, "Tạo bản sao");
  await expect(title(page)).toContainText("bản sao");
  await saved(page);
  await button(page, "Tệp").click();
  const backup = await download(page, () =>
    button(page, "Sao lưu thư viện").click(),
  );
  const archive = JSON.parse(backup.bytes.toString());
  expect(archive.format).toBe("diagram-draw-library");
  expect(archive.drawings).toHaveLength(3);
  expect(Object.keys(archive.assets)).toHaveLength(1);
  const input = page.locator('input[accept*=".json"]');
  const source = {
    name: backup.name,
    mimeType: "application/json",
    buffer: backup.bytes,
  };
  await input.setInputFiles(source);
  await expect(page.getByText("3 bản vẽ · 1 ảnh")).toBeVisible();
  await button(page, "Hủy").click();
  await expect(objects(page)).toHaveCount(2);
  await input.setInputFiles(source);
  await button(page, "Thêm bản sao").click();
  await expect(page.locator(".document-row")).toHaveCount(6);
  await page
    .locator(".document-row")
    .filter({ hasText: "Bản vẽ chưa đặt tên (2)" })
    .locator("button")
    .first()
    .click();
  await expect(title(page)).toHaveText("Bản vẽ chưa đặt tên (2)");
  await expect(canvas(page).locator("image")).toHaveCount(2);
  await expect(canvas(page).locator("image").first()).toHaveAttribute(
    "href",
    /^data:image\/png;base64,/,
  );
  expect((await json(page)).document.elements[1].imageHref).toBe(
    "data:image/png;base64," + png.toString("base64"),
  );
  // Restoring assigns fresh browser IDs. A later backup must still write
  // identical image bytes only once across old and imported drawings.
  const again = await download(page, () =>
    fileAction(page, "Sao lưu thư viện"),
  );
  const restored = JSON.parse(again.bytes.toString());
  expect(restored.drawings).toHaveLength(6);
  expect(restored.assets).toEqual(archive.assets);
  const references = restored.drawings.flatMap(({ document }) =>
    document.elements.filter((e) => e.type === "image").map((e) => e.imageHref),
  );
  expect(references).toHaveLength(8);
  expect(new Set(references)).toEqual(new Set(Object.keys(archive.assets)));

  // The filename alone must never cause two different images to merge.
  const different = await button(page, "Tệp").screenshot();
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: "Bản gốc.png",
    mimeType: "image/png",
    buffer: different,
  });
  await expect(objects(page)).toHaveCount(3);
  await saved(page);
  const mixed = await download(page, () =>
    fileAction(page, "Sao lưu thư viện"),
  );
  expect(
    Object.values(JSON.parse(mixed.bytes.toString()).assets).sort(),
  ).toEqual(
    [png, different]
      .map((b) => "data:image/png;base64," + b.toString("base64"))
      .sort(),
  );
});

test("history is opt-in and recovers an image found only in an old checkpoint", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  const png = await canvas(page).screenshot();
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: "Ảnh cũ.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(objects(page)).toHaveCount(1);
  await saved(page);
  await fileAction(page, "Lưu mốc phiên bản");
  await saved(page);
  await canvas(page).focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await expect(objects(page)).toHaveCount(0);
  await saved(page);
  const simple = await download(page, () =>
    fileAction(page, "Sao lưu thư viện"),
  );
  const compact = JSON.parse(simple.bytes.toString());
  expect(compact.version).toBe(1);
  expect(compact.assets).toEqual({});
  expect(compact.drawings.every((d) => !d.history)).toBe(true);
  await fileAction(page, "Bản vẽ của tôi");
  await page.getByLabel("Sao lưu Bản vẽ chưa đặt tên", { exact: true }).check();
  const include = page.getByLabel("Kèm lịch sử phiên bản");
  await expect(include).not.toBeChecked();
  await include.check();
  await expect(page.getByText(/chữ và ảnh bạn đã xóa/)).toBeVisible();
  const file = await download(page, () =>
    button(page, "Sao lưu 1 bản").click(),
  );
  expect(file.name).toContain("kèm lịch sử");
  const portable = JSON.parse(file.bytes.toString());
  expect(portable.version).toBe(2);
  expect(portable.drawings).toHaveLength(1);
  expect(portable.drawings[0].document.elements).toEqual([]);
  const versions = portable.drawings[0].history.versions;
  const key = versions[0].document.elements[0].imageHref;
  expect(portable.assets).toEqual({
    [key]: "data:image/png;base64," + png.toString("base64"),
  });
  await page.locator('input[accept*=".json"]').setInputFiles({
    name: file.name,
    mimeType: "application/json",
    buffer: file.bytes,
  });
  await expect(
    page.getByText(`${versions.length} mốc phiên bản sẽ được khôi phục`, {
      exact: false,
    }),
  ).toBeVisible();
  await button(page, "Thêm bản sao").click();
  await expect(page.getByLabel("Kèm lịch sử phiên bản")).not.toBeChecked();
  await page
    .locator(".document-row")
    .filter({ hasText: "Bản vẽ chưa đặt tên (2)" })
    .locator("button")
    .first()
    .click();
  await expect(title(page)).toHaveText("Bản vẽ chưa đặt tên (2)");
  await expect(objects(page)).toHaveCount(0);
  await page.reload();
  await saved(page);
  await button(page, "Lịch sử phiên bản").click();
  await expect(page.getByText("Mở bản sao", { exact: true })).toHaveCount(
    versions.length,
  );
  await page.getByText("Mở bản sao", { exact: true }).first().click();
  await expect(title(page)).toContainText("khôi phục");
  await expect(objects(page)).toHaveCount(1);
  expect((await json(page)).document.elements[0].imageHref).toBe(
    portable.assets[key],
  );
});

test("a corrupt import and a legacy empty drawing keep the original local storage intact", async ({
  page,
}) => {
  const old = JSON.stringify({
    version: 1,
    width: 831,
    height: 430,
    grid: {
      visible: true,
      editOnly: false,
      snap: false,
      snapShapes: true,
      size: 15,
    },
    elements: [],
  });
  await page.addInitScript(
    (raw) => localStorage.setItem("diagram-draw-current-v3", raw),
    old,
  );
  await start(page);
  await expect(title(page)).toHaveText("Bản vẽ đã lưu");
  await expect(objects(page)).toHaveCount(0);
  await expect(canvas(page)).toHaveAttribute("viewBox", "0 0 831 430");
  await page.locator('input[accept*=".json"]').setInputFiles({
    name: "lỗi.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":500}'),
  });
  await expect(page.getByRole("status")).toContainText("không phải bản vẽ");
  await expect(title(page)).toHaveText("Bản vẽ đã lưu");
  await expect(objects(page)).toHaveCount(0);
  await tool(page, "shape:rectangle").click();
  await drag(page, [50, 80], [145, 230]);
  await saved(page);
  expect(
    await page.evaluate(() => localStorage.getItem("diagram-draw-current-v3")),
  ).toBe(old);
  await page.reload();
  await saved(page);
  await expect(objects(page)).toHaveCount(1);
});
test("selection export crops both SVG and PNG to the drawing, with the same preview bounds", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "line").click();
  await drag(page, [530, 420], [700, 510]);
  await tool(page, "shape:rectangle").click();
  await drag(page, [100, 90], [310, 260]);
  const id = await objects(page).last().getAttribute("data-element-id");
  let expected;
  for (const format of ["SVG", "PNG"]) {
    await button(page, "Xuất tệp").click();
    await button(page, "Ảnh PNG, JPEG, SVG").click();
    await button(page, format).click();
    await page.getByRole("switch", { name: "Chỉ xuất vùng chọn" }).check();
    await page.getByRole("switch", { name: "Nền trong suốt" }).check();
    const preview = page.getByAltText("Xem trước ảnh xuất");
    await expect
      .poll(async () => preview.evaluate((img) => img.naturalWidth))
      .toBeGreaterThan(100);
    const size = await preview.evaluate((img) => [
      img.naturalWidth,
      img.naturalHeight,
    ]);
    expect(size[0]).toBeLessThan(300);
    expect(size[1]).toBeLessThan(240);
    const file = await download(page, () => button(page, "Tải ảnh").click());
    expect(file.name).toContain("vùng chọn");
    if (format === "SVG") {
      const svg = file.bytes.toString();
      expect(svg).not.toContain("data-canvas-background");
      expect(svg).toContain('data-element-id="' + id + '"');
      expect(svg.match(/data-element-id=/g)).toHaveLength(1);
      const box = svg
        .match(/viewBox="([^"]+)"/)[1]
        .split(" ")
        .map(Number);
      expect(box[0]).toBeGreaterThan(10);
      expect(box[1]).toBeGreaterThan(10);
      expect(box.slice(2)).toEqual(size);
      expected = size;
    } else {
      expect(file.bytes.readUInt32BE(16)).toBe(expected[0] * 2);
      expect(file.bytes.readUInt32BE(20)).toBe(expected[1] * 2);
    }
  }
});

test("locked layers survive edit shortcuts and clipboard duplicates advance independently", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "line").click();
  await drag(page, [100, 120], [245, 345]);
  await button(page, "Khóa Đoạn thẳng").click();
  await page.keyboard.press("Delete");
  await page.keyboard.press("ArrowRight");
  await expect(objects(page)).toHaveCount(1);
  await button(page, "Mở khóa Đoạn thẳng").click();
  await canvas(page).focus();
  // Exercise the editor's native handlers without reading the user's clipboard.
  await page.evaluate(() => {
    const data = new DataTransfer();
    const dispatch = (type) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, "clipboardData", { value: data });
      document.activeElement.dispatchEvent(e);
    };
    dispatch("copy");
    dispatch("paste");
    dispatch("paste");
  });
  await expect(objects(page)).toHaveCount(3);
  const els = (await json(page)).document.elements;
  expect(els[1].x - els[0].x).toBeCloseTo(15);
  expect(els[2].x - els[0].x).toBeCloseTo(30);
  expect(new Set(els.map((e) => e.id)).size).toBe(3);
});
test("pen settings persist, a tap makes a dot and separate strokes have independent undo", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "freehand").click();
  const width = page.getByLabel("Độ dày bút", { exact: true });
  await width.fill("4");
  await width.press("Enter");
  await page.getByRole("switch", { name: "Làm mượt nét vẽ" }).uncheck();
  await clickAt(page, 110, 110);
  await drag(page, [135, 135], [350, 230]);
  await expect(objects(page)).toHaveCount(2);
  const data = (await json(page)).document;
  expect(data.elements.map((e) => e.style.strokeWidth)).toEqual([4, 4]);
  expect(data.elements[0].points).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
  expect(data.elements[1].points.length).toBeGreaterThan(2);
  await button(page, "Hoàn tác").click();
  await expect(objects(page)).toHaveCount(1);
  await saved(page);
  await page.reload();
  await saved(page);
  await tool(page, "freehand").click();
  await expect(width).toHaveValue("4");
  await expect(
    page.getByRole("switch", { name: "Làm mượt nét vẽ" }),
  ).not.toBeChecked();
});
test("linked perpendicular follows its base, persists on reload and can be detached", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await expect(
    page.getByRole("switch", { name: "Liên kết hình dựng" }),
  ).toBeChecked();
  await tool(page, "point").click();
  await clickAt(page, 210, 132);
  await tool(page, "line").click();
  await drag(page, [100, 320], [650, 320]);
  await tool(page, "perpendicular").click();
  await drag(page, [210, 132], [210, 320]);
  await expect(objects(page)).toHaveCount(3);
  await expect(button(page, "Tách liên kết")).toBeVisible();
  await drag(page, [497, 320], [497, 430]);
  await saved(page);
  await page.reload();
  await saved(page);
  const [point, base, line] = (await json(page)).document.elements;
  expect(line.link.origin.id).toBe(point.id);
  expect(line.link.targetId).toBe(base.id);
  expect(base.y).toBeGreaterThan(400);
  expect(Math.abs(line.y + line.height - base.y)).toBeLessThan(1);
  await page
    .locator(".layer-name")
    .filter({ hasText: "Đường vuông góc" })
    .click();
  await button(page, "Tách liên kết").click();
  await expect(button(page, "Tách liên kết")).toHaveCount(0);
  await drag(page, [497, base.y], [497, 310]);
  const detached = (await json(page)).document.elements;
  expect(detached[1].y).toBeLessThan(340);
  expect(detached[2].link).toBeUndefined();
  expect(detached[2].height).toBeCloseTo(line.height);
});
test("inline text stays in view at the right edge and can be confirmed on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await blank(page);
  await page.locator('.quick-tools [data-tool="plain-text"]').click();
  await clickAt(page, 710, 560);
  const box = page.locator(".inline-text-editor");
  await expect(box).toBeVisible();
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 440 },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(async () =>
        box.evaluate((el) => {
          const r = el.getBoundingClientRect(),
            v = document
              .querySelector(".canvas-viewport")
              .getBoundingClientRect();
          return (
            r.left >= v.left &&
            r.right <= v.right &&
            r.top >= v.top &&
            r.bottom <= v.bottom
          );
        }),
      )
      .toBe(true);
  }
  await page.getByLabel("Nội dung văn bản").fill("Góc phải");
  await button(page, "Xác nhận").click();
  await expect(box).toHaveCount(0);
  await saved(page);
  await page.reload();
  await saved(page);
  await expect(objects(page).first()).toContainText("Góc phải");
});

test("gradient, opacity drag and undo keep the same editable style and SVG paint", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "shape:rectangle").click();
  await drag(page, [120, 110], [440, 320]);
  await button(page, "Màu tô").click();
  await page.getByRole("tab", { name: "Chuyển sắc" }).click();
  await page.getByLabel("Góc chuyển sắc").fill("72");
  await button(page, "Đóng bảng màu").click();
  const opacity = page.getByRole("slider", { name: "Độ đục", exact: true });
  await opacity.scrollIntoViewIfNeeded();
  const r = await opacity.boundingBox();
  await page.mouse.move(r.x + r.width - 7, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.4, r.y + r.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(() => opacity.evaluate((e) => Number(e.value)))
    .toBeLessThan(50);
  await button(page, "Hoàn tác").click();
  await expect(opacity).toHaveValue("100");
  const { document } = await json(page);
  expect(document.elements[0].style.fillPaint).toMatchObject({
    kind: "gradient",
    angle: 72,
  });
  await page.reload();
  await saved(page);
  await button(page, "Xuất tệp").click();
  await button(page, "Ảnh PNG, JPEG, SVG").click();
  await button(page, "SVG").click();
  const svg = (
    await download(page, () => button(page, "Tải ảnh").click())
  ).bytes.toString();
  expect(svg).toContain("<linearGradient");
  expect(svg).toMatch(/fill="url\(#.+?\)"/);
});
test("print layout isolates a single vector sheet, including math and selection crops", async ({
  page,
  browserName,
}) => {
  await start(page);
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printRequested = "yes";
    };
  });
  await page.keyboard.press("Control+p");
  const print = button(page, "Mở hộp thoại in");
  const sheet = page.locator(".print-sheet img");
  await expect(print).toBeEnabled();
  await expect(sheet).toBeHidden();
  await print.click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-print-requested",
    "yes",
  );
  await page.emulateMedia({ media: "print" });
  await expect(sheet).toBeVisible();
  await expect(canvas(page)).toBeHidden();
  await expect(print).toBeHidden();
  const xml = await sheet.evaluate(async (img) =>
    (await fetch(img.src)).text(),
  );
  expect(xml).toContain("data-mml-node");
  expect(xml).not.toContain("data-grid");
  expect(xml).not.toContain("data-ui");
  if (browserName === "chromium") {
    const pdf = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
    });
    const contents = pdf.toString("latin1");
    expect(contents.slice(0, 4)).toBe("%PDF");
    expect(contents.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    expect(pdf.byteLength).toBeGreaterThan(3000);
  }
  await page.emulateMedia({ media: null });
  await button(page, "Hủy").click();
  await expect(sheet).toHaveCount(0);
  await blank(page);
  await tool(page, "shape:circle").click();
  await drag(page, [100, 120], [240, 260]);
  await button(page, "Xuất tệp").click();
  await button(page, "In / Lưu PDF").click();
  await button(page, "Theo bản vẽ").click();
  await page.getByRole("switch", { name: "Chỉ xuất vùng chọn" }).check();
  await expect(print).toBeEnabled();
  expect(await sheet.evaluate((img) => img.naturalWidth)).toBeLessThan(200);
  expect(await page.locator(".print-sheet style").textContent()).toMatch(
    /size: [\d.]+px [\d.]+px/,
  );
  if (browserName === "chromium") {
    const pdf = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
    });
    const box = pdf
      .toString("latin1")
      .match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/);
    expect(Number(box?.[1])).toBeGreaterThan(50);
    expect(Number(box[1])).toBeLessThan(151);
    expect(Number(box[2])).toBeLessThan(151);
  }
});
test("unreadable legacy data can be downloaded verbatim while the working sheet stays separate", async ({
  page,
}) => {
  const raw = '{"hình cũ":"Cần khôi phục","elements":[';
  await page.addInitScript(
    (value) => localStorage.setItem("diagram-draw-current-v3", value),
    raw,
  );
  await page.goto(home);
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "error",
  );
  await expect(objects(page)).toHaveCount(0);
  const recovery = await download(page, () =>
    button(page, "Tải bản lưu cũ").click(),
  );
  expect(recovery.bytes.toString()).toBe(raw);
  await tool(page, "shape:rectangle").click();
  await drag(page, [70, 100], [330, 280]);
  await title(page).click();
  const input = page.getByLabel("Tên bản vẽ", { exact: true });
  await input.fill("Tệp tạm");
  await input.press("Enter");
  const temp = await download(page, () =>
    button(page, "Tải JSON hiện tại").click(),
  );
  expect(temp.name).toBe("Tệp tạm.json");
  expect(JSON.parse(temp.bytes.toString()).elements).toHaveLength(1);
  expect(
    await page.evaluate(() => localStorage.getItem("diagram-draw-current-v3")),
  ).toBe(raw);
});

test("denying browser storage never reports a successful save and keeps JSON export available", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", {
      configurable: true,
      get() {
        throw new DOMException("Unavailable", "SecurityError");
      },
    });
  });
  await page.goto(home);
  const indicator = page.locator(".save-indicator");
  await expect(indicator).toHaveAttribute("data-state", "error");
  await expect(page.locator(".storage-error")).toContainText("trình duyệt");
  await expect(button(page, "Tải bản lưu cũ")).toHaveCount(0);
  await tool(page, "point").click();
  await clickAt(page, 230, 160);
  await expect(objects(page)).toHaveCount(1);
  await page.keyboard.press("Control+Shift+s");
  await expect(indicator).toHaveAttribute("data-state", "error");
  const file = await json(page);
  expect(file.document.elements[0].type).toBe("point");
});
test("a temporary storage failure preserves the requested checkpoint and the next edit", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "line").click();
  await drag(page, [80, 70], [300, 115]);
  await saved(page);
  const original = (await json(page)).document;
  // Block the next database open only in this isolated test page.
  await page.evaluate(() => {
    Object.defineProperty(indexedDB, "open", {
      configurable: true,
      value() {
        delete indexedDB.open;
        throw new DOMException(
          "Temporary storage failure",
          "QuotaExceededError",
        );
      },
    });
  });
  await fileAction(page, "Lưu mốc phiên bản");
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "error",
  );
  await expect(button(page, "Tải JSON hiện tại")).toBeVisible();
  await tool(page, "shape:rectangle").click();
  await drag(page, [315, 200], [610, 310]);
  await expect(objects(page)).toHaveCount(2);
  await saved(page);
  await page.reload();
  await saved(page);
  await expect(objects(page)).toHaveCount(2);
  await button(page, "Lịch sử phiên bản").click();
  await page.getByText("Mở bản sao", { exact: true }).first().click();
  await expect(title(page)).toContainText("khôi phục");
  expect((await json(page)).document).toEqual(original);
});

test("shape search accepts Vietnamese without accents and creates editable flow and circuit symbols", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  const gallery = button(page, "Thư viện hình");
  await gallery.click();
  const shapes = page.locator(".shape-browser button[data-tool]");
  expect(await shapes.count()).toBeGreaterThan(130);
  expect(
    await shapes.evaluateAll((nodes) =>
      nodes.every((el) => el.querySelector("path").getTotalLength() > 0),
    ),
  ).toBe(true);
  const search = page.getByLabel("Tìm hình", { exact: true });
  await button(page, "Lưu đồ").click();
  await search.fill("dieu kien");
  await expect(shapes).toHaveCount(1);
  await search.press("Enter");
  await drag(page, [50, 60], [220, 185]);
  await expect(page.locator(".layer-name").first()).toHaveText("Điều kiện");
  await gallery.click();
  await search.fill("dien tro");
  await page
    .locator(".shape-browser")
    .getByRole("button", { name: "Điện trở", exact: true })
    .click();
  await drag(page, [290, 60], [420, 180]);
  await saved(page);
  const data = (await json(page)).document;
  expect(data.elements.map((e) => e.shape)).toEqual(["decision", "resistor"]);
  await page.reload();
  await saved(page);
  await expect(objects(page)).toHaveCount(2);
});
test("a broken embedded picture never replaces the open document or enters the library", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "shape:rectangle").click();
  await drag(page, [90, 90], [210, 190]);
  const original = (await json(page)).document;
  const item = original.elements[0];
  const broken = {
    ...original,
    elements: [
      {
        ...item,
        type: "image",
        shape: undefined,
        imageHref: "data:image/png;base64,AAAA",
      },
    ],
  };
  await page.locator('input[accept*=".json"]').setInputFiles({
    name: "ảnh hỏng.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(broken)),
  });
  await expect(page.locator(".editor-notice")).toContainText(
    "ảnh không đọc được",
  );
  await expect(objects(page)).toHaveCount(1);
  expect((await json(page)).document).toEqual(original);
  await fileAction(page, "Bản vẽ của tôi");
  await expect(page.locator(".document-row")).toHaveCount(2);
});

test("storage persistence is requested only on a click and a declined request keeps backups available", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.persistRequests = 0;
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: async () => ({
          usage: 2 * 1024 * 1024,
          quota: 256 * 1024 * 1024,
        }),
        persisted: async () => false,
        persist: async () => {
          window.persistRequests++;
          return false;
        },
      },
    });
  });
  await start(page);
  await fileAction(page, "Bản vẽ của tôi");
  const notice = page.locator(".storage-notice");
  await expect(notice).toContainText("2 MB / 256 MB");
  expect(await page.evaluate(() => window.persistRequests)).toBe(0);
  await button(page, "Yêu cầu lưu trữ lâu dài").click();
  await expect(notice).toContainText("chưa cấp quyền");
  expect(await page.evaluate(() => window.persistRequests)).toBe(1);
  await expect(button(page, "Sao lưu thư viện")).toBeEnabled();
});
test("shape labels keep their geometry and a center-dropped connector stays attached when a node moves", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "shape:rectangle").click();
  await drag(page, [90, 180], [250, 280]);
  const rectangle = objects(page).first(),
    rectId = await rectangle.getAttribute("data-element-id");
  const outline = rectangle.locator("path").first();
  const size = await outline.boundingBox();
  await button(page, "Thêm nhãn").click();
  const input = page.getByLabel("Nội dung văn bản");
  await input.fill("Bắt đầu\nBước kiểm tra đầu tiên");
  await input.press("Control+Enter");
  await expect(rectangle).toContainText("Bước kiểm tra");
  expect(await outline.boundingBox()).toEqual(size);
  const label = await rectangle.locator("text").boundingBox();
  expect(label.width).toBeLessThan(size.width);
  await tool(page, "shape:diamond").click();
  await drag(page, [460, 140], [670, 320]);
  const diamond = objects(page).last();
  const diamondId = await diamond.getAttribute("data-element-id");
  await button(page, "Thêm công thức vào hình").click();
  const math = page.locator("math-field");
  await expect(math).toBeVisible({ timeout: 20000 });
  await math.evaluate((field) => {
    field.value = "x>0";
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await expect(diamond.locator('[data-mml-node="math"]')).toHaveCount(1);
  await button(page, "Xác nhận").click();
  const left = canvas(page).locator(".connection-handle").nth(1);
  const handle = await left.boundingBox();
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(...(await coordinate(page, 170, 230)), { steps: 9 });
  await page.mouse.up();
  await expect(objects(page)).toHaveCount(3);
  const arrow = canvas(page).locator('[data-type="arrow"]');
  const before = await arrow
    .locator("path:not([data-hit-area])")
    .last()
    .boundingBox();
  await clickAt(page, 90, 226);
  await expect(button(page, "Sửa nhãn")).toBeVisible();
  await page.keyboard.press("Shift+ArrowRight");
  const after = await arrow
    .locator("path:not([data-hit-area])")
    .last()
    .boundingBox();
  expect(after.x).toBeGreaterThan(before.x + 3);
  expect(after.width).toBeLessThan(before.width - 3);
  await saved(page);
  await page.reload();
  await saved(page);
  const { document } = await json(page);
  expect(document.elements[0]).toMatchObject({
    type: "arrow",
    fromId: diamondId,
    toId: rectId,
  });
  expect(document.elements[1].text).toContain("Bắt đầu");
  expect(document.elements[2]).toMatchObject({ text: "x>0", textMode: "math" });
  await button(page, "Xuất tệp").click();
  const tex = await download(page, () =>
    button(page, "Tài liệu LaTeX (.tex)").click(),
  );
  expect(tex.bytes.toString()).toContain("Bắt đầu");
  expect(tex.bytes.toString()).toContain("$x>0$");
  expect(tex.bytes.toString().match(/\\node\[/g)).toHaveLength(2);
});
test("native double-click edits a label, standalone text and a plot after pointer capture", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  const dbl = async (x, y) =>
    page.mouse.dblclick(...(await coordinate(page, x, y)));
  await tool(page, "shape:rectangle").click();
  await drag(page, [100, 100], [280, 230]);
  await clickAt(page, 40, 40);
  await dbl(100, 140);
  const input = page.getByLabel("Nội dung văn bản");
  await expect(input).toBeVisible();
  await input.fill("Nhãn chỉnh sửa");
  await input.press("Control+Enter");
  await expect(objects(page).first()).toContainText("Nhãn chỉnh sửa");
  await tool(page, "plain-text").click();
  await clickAt(page, 310, 120);
  await input.fill("Lần thứ nhất");
  await input.press("Control+Enter");
  await clickAt(page, 40, 40);
  await dbl(338, 131);
  await expect(input).toHaveValue("Lần thứ nhất");
  await input.fill("Bỏ thay đổi");
  await input.press("Escape");
  await expect(objects(page).last()).toContainText("Lần thứ nhất");
  await button(page, "Đồ thị").click();
  await button(page, "Hàm số").click();
  await button(page, "Áp dụng").click();
  await clickAt(page, 40, 40);
  await dbl(400, 303);
  await expect(
    page.getByRole("dialog", { name: "Thiết lập đồ thị" }),
  ).toBeVisible();
  await button(page, "Hủy").click();
});
test("inspector measures the visible rectangle and keeps its corner fixed on resize", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  await tool(page, "shape:rectangle").click();
  await drag(page, [120, 160], [300, 250]);
  const field = (name) => page.getByLabel(name, { exact: true });
  const width = field("Chiều rộng");
  const height = field("Chiều cao");
  const left = field("Vị trí X");
  const top = field("Vị trí Y");
  const initial = await Promise.all(
    [width, height, left, top].map((f) => f.inputValue()),
  );
  [180, 90, 120, 160].forEach((value, i) =>
    expect(Math.abs(Number(initial[i]) - value)).toBeLessThan(2),
  );
  await width.fill("225");
  await width.press("Enter");
  await expect(width).toHaveValue("225");
  await expect(height).toHaveValue(initial[1]);
  await expect(left).toHaveValue(initial[2]);
  await expect(top).toHaveValue(initial[3]);
  const visibleWidth = await objects(page)
    .first()
    .locator("path")
    .first()
    .evaluate((path) => {
      const toSheet = path.ownerSVGElement
        .getScreenCTM()
        .inverse()
        .multiply(path.getScreenCTM());
      return path.getBBox().width * toSheet.a;
    });
  expect(visibleWidth).toBeCloseTo(225, 2);
  await button(page, "Hoàn tác").click();
  await expect(width).toHaveValue(initial[0]);
  await button(page, "Làm lại").click();
  await expect(width).toHaveValue("225");
});
test("selected backups follow search and archive filters and exclude other drawings and images", async ({
  page,
}) => {
  await start(page);
  await blank(page);
  const rename = async (name) => {
    await title(page).click();
    const field = page.getByRole("textbox", { name: "Tên bản vẽ" });
    await field.fill(name);
    await field.press("Enter");
    await saved(page);
  };
  await rename("Bài tập 1");
  await blank(page);
  await rename("Không xuất");
  const png = await canvas(page).screenshot();
  await page
    .locator('input[accept^="image/png"]')
    .setInputFiles({ name: "Riêng.png", mimeType: "image/png", buffer: png });
  await expect(objects(page)).toHaveCount(1);
  await saved(page);
  await blank(page);
  await rename("Bài tập 2");
  await fileAction(page, "Bản vẽ của tôi");
  await button(page, "Lưu trữ Bài tập 1").click();
  await expect(page.locator(".document-row")).toHaveCount(3);
  const search = page.getByLabel("Tìm bản vẽ", { exact: true });
  await search.fill("bai tap");
  const all = page.getByLabel("Chọn tất cả bản đang hiển thị");
  await all.check();
  await expect(button(page, "Sao lưu 1 bản")).toBeEnabled();
  await search.clear();
  await expect(all).not.toBeChecked();
  await expect(all).toHaveJSProperty("indeterminate", true);
  await expect(
    page.getByLabel("Sao lưu Không xuất", { exact: true }),
  ).not.toBeChecked();
  await button(page, "Bỏ chọn tất cả").click();
  await expect(button(page, "Sao lưu thư viện")).toBeEnabled();
  const one = page.getByLabel("Sao lưu Bài tập 2", { exact: true });
  await one.check();
  await button(page, "Kho lưu trữ").click();
  await page.getByLabel("Sao lưu Bài tập 1", { exact: true }).check();
  await expect(
    page.getByText(/Đã chọn 2 bản vẽ, gồm 1 bản trong kho/),
  ).toBeVisible();
  await button(page, "Về thư viện").click();
  await expect(one).toBeChecked();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(page.locator(".document-list")).toBeVisible();
  const listBox = await page.locator(".document-list").boundingBox();
  expect(listBox.height).toBeGreaterThan(100);
  const file = await download(page, () =>
    button(page, "Sao lưu 2 bản").click(),
  );
  const archive = JSON.parse(file.bytes.toString());
  expect(archive.drawings.map((d) => [d.title, d.archived])).toEqual([
    ["Bài tập 2", false],
    ["Bài tập 1", true],
  ]);
  expect(archive.assets).toEqual({});
  expect(file.bytes.toString()).not.toContain("Không xuất");
  await expect(title(page)).toHaveText("Bài tập 2");
  await page.locator('input[accept*=".json"]').setInputFiles({
    name: file.name,
    mimeType: "application/json",
    buffer: file.bytes,
  });
  await expect(page.getByText("2 bản vẽ · 0 ảnh")).toBeVisible();
  await button(page, "Thêm bản sao").click();
  await expect(page.locator(".document-row")).toHaveCount(4);
  await button(page, "Kho lưu trữ").click();
  await expect(button(page, "Khôi phục Bài tập 1 (2)")).toBeVisible();
});
