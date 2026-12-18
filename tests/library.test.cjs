require("./register-ts.cjs");
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const { IDBFactory } = require("fake-indexeddb");
const {
  blankDocument,
  makeElement,
  isDrawableTool,
} = require("../app/diagram/currentDocument.ts");
const { validDocument, loadDocument } = require("../app/diagram/documentIO.ts");
const {
  startLibrary,
  listDrawings,
  createDrawing,
  saveDrawing,
  openDrawing,
  getVersion,
  archiveDrawing,
  MAX_VERSIONS,
} = require("../app/diagram/drawingStore.ts");
const { DrawingWriter } = require("../app/diagram/drawingWriter.ts");
const draft = (title = "A", width = 700) => ({
  title,
  document: {
    ...blankDocument(),
    width,
    elements: [makeElement("shape:circle", 10, 20)],
  },
});
const start = () => startLibrary(draft, () => null);

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

test("first launch is atomic even when two tabs load together", async () => {
  const [a, b] = await Promise.all([start(), start()]);
  assert.deepEqual(a, b);
  assert.equal((await listDrawings()).length, 1);
});

test("an old blank drawing is real work, migrated once and never replaced by the example", async () => {
  const old = { ...blankDocument(), version: 1, width: 1234 };
  const active = await startLibrary(draft, () => JSON.stringify(old));
  assert.equal(active.document.version, 2);
  assert.equal(active.info.count, 0);
  assert.equal(active.info.width, 1234);
  assert.deepEqual(
    await startLibrary(draft, () => {
      throw Error("read twice");
    }),
    active,
  );
});

test("unreadable legacy files cannot trigger an automatic blank write", async () => {
  for (const raw of [
    "{",
    "null",
    '{"version":99}',
    '{"version":2,"elements":[false]}',
  ]) {
    await assert.rejects(startLibrary(draft, () => raw));
    assert.deepEqual(await listDrawings(), []);
  }
});

test("stale writers fork atomically without overwriting a winning tab", async () => {
  const { info } = await start();
  const results = await Promise.all([
    saveDrawing(info, draft("1", 401)),
    saveDrawing(info, draft("2", 402)),
  ]);
  assert.equal(results.filter((r) => r.forked).length, 1);
  const list = await listDrawings();
  assert.deepEqual(list.map((m) => m.width).sort(), [401, 402]);
  for (const result of results) {
    const active = await openDrawing(result.info.id);
    assert.equal(active.document.width, result.info.width);
    assert.equal(result.forked, active.info.id !== info.id);
  }
});

test("manual snapshots retain the last 12 previous documents, isolated by id", async () => {
  let { info } = await start();
  const other = await createDrawing(draft("B", 320));
  for (let n = 0; n < MAX_VERSIONS + 4; n++) {
    info = (await saveDrawing(info, draft("A", 500 + n), true)).info;
  }
  assert.equal(info.versions.length, MAX_VERSIONS);
  assert.equal(
    (await getVersion(info.id, info.versions[0].revision)).width,
    514,
  );
  await assert.rejects(getVersion(info.id, 1));
  assert.equal((await start()).info.id, other.info.id);
  assert.equal((await openDrawing(other.info.id)).document.width, 320);
  await assert.rejects(getVersion(other.info.id, info.versions[0].revision));
});

test("automatic history is spaced, archive is reversible, old writers cannot unarchive", async () => {
  const initial = await start();
  const t = initial.info.updatedAt;
  const a = await saveDrawing(initial.info, draft("B", 522), false, t + 1000);
  const b = await saveDrawing(a.info, draft("C", 523), false, t + 2000);
  assert.equal(b.info.versions.length, 1);
  const c = await saveDrawing(b.info, draft("D", 524), false, t + 301000);
  assert.equal(c.info.versions.length, 2);
  await archiveDrawing(c.info, true);
  await assert.rejects(openDrawing(c.info.id));
  const copy = await saveDrawing(c.info, draft("other", 525));
  assert.ok(copy.forked);
  const archived = (await listDrawings()).find((d) => d.archived);
  await archiveDrawing(archived, false);
  assert.equal((await openDrawing(initial.info.id)).document.width, 524);
});

test("a writer coalesces rapid edits and recovers after an invalid save", async () => {
  const writer = new DrawingWriter();
  writer.load(await start());
  writer.submit(draft("x", 0).document);
  assert.equal(await writer.flush(), false);
  assert.equal(writer.snapshot().status, "error");
  for (let i = 0; i < 50; i++)
    writer.submit(draft("y", 800 + i).document, "edited");
  assert.equal(await writer.flush(), true);
  const saved = await start();
  assert.equal(saved.info.revision, 2);
  assert.equal(saved.info.title, "edited");
  assert.equal(saved.document.width, 849);
});

test("reject inherited shape names, malformed markers and non-finite plot data before storage", async () => {
  const shape = makeElement("shape:rectangle", 0, 0);
  assert.equal(isDrawableTool("shape:constructor"), false);
  for (const update of [
    { shape: "__proto__" },
    { endHead: 42 },
    { midHead: "right-angle-invalid" },
    { name: [] },
    { hidden: 1 },
    { points: null },
    { control1: null },
    { x: Infinity },
    { plot: { ...makeElement("plot", 0, 0).plot, axes: 3 } },
  ]) {
    const document = {
      ...blankDocument(),
      elements: [{ ...shape, ...update }],
    };
    assert.equal(validDocument(document), false);
    assert.equal(await loadDocument(document), null);
  }
});
const {
  parseBackup,
  restoreBackup,
  backupLibrary,
} = require("../app/diagram/libraryBackup.ts");
test("a manual checkpoint captures the submitted edit even before autosave has drained", async () => {
  const writer = new DrawingWriter();
  writer.load(await start());
  writer.submit(draft("first", 612).document);
  const { document } = draft("final", 943);
  writer.submit(document, "Tên đã sửa", true);
  assert.equal(await writer.flush(), true);
  const { info } = writer.snapshot();
  const snapshot = await getVersion(info.id, info.versions[0].revision);
  assert.equal(snapshot.width, 943);
  assert.equal(info.title, "Tên đã sửa");
  assert.deepEqual(snapshot, document);
});

test("each manual checkpoint survives later edits while the first autosave is still writing", async () => {
  const writer = new DrawingWriter();
  writer.load(await start());
  writer.submit(draft("A", 605).document);
  await Promise.resolve(); // Start the IndexedDB write without waiting for it.
  writer.submit(draft("A", 620).document, "A", true);
  writer.submit(draft("A", 625).document);
  writer.submit(draft("A", 650).document, "A", true);
  writer.submit(draft("A", 675).document);
  assert.equal(writer.snapshot().status, "saving");
  assert.equal(await writer.flush(), true);
  const { info } = writer.snapshot();
  assert.equal((await openDrawing(info.id)).document.width, 675);
  const widths = await Promise.all(
    info.versions.map(
      async (v) => (await getVersion(info.id, v.revision)).width,
    ),
  );
  assert.deepEqual(widths, [650, 620, 700]);
  assert.equal(info.revision, 5);
});

test("queued checkpoints follow a stale tab into one copy and leave the winner intact", async () => {
  const initial = await start();
  const writer = new DrawingWriter();
  writer.load(initial);
  await saveDrawing(initial.info, draft("B", 400));
  writer.submit(draft("A", 600).document, "A", true);
  writer.submit(draft("A", 610).document, "A", true);
  writer.submit(draft("A", 620).document);
  assert.equal(await writer.flush(), true);
  const { info } = writer.snapshot();
  assert.notEqual(info.id, initial.info.id);
  assert.equal(info.title, "A (bản sao từ tab)");
  assert.equal((await listDrawings()).length, 2);
  assert.equal((await openDrawing(initial.info.id)).document.width, 400);
  assert.equal((await openDrawing(info.id)).document.width, 620);
  assert.equal((await getVersion(info.id, 1)).width, 600);
  assert.equal((await getVersion(info.id, 2)).width, 610);
});

test("a failed checkpoint can be retried without losing or duplicating it", async () => {
  const writer = new DrawingWriter();
  writer.load(await start());
  const checkpoint = draft("A", 520).document;
  const storage = globalThis.indexedDB;
  try {
    globalThis.indexedDB = {
      open() {
        throw new DOMException("Temporary error", "QuotaExceededError");
      },
    };
    writer.submit(checkpoint, "A", true);
    assert.equal(await writer.flush(), false);
    assert.equal(writer.snapshot().status, "error");
  } finally {
    globalThis.indexedDB = storage;
  }
  writer.submit(checkpoint, "A", true);
  writer.submit(draft("A", 580).document);
  assert.equal(await writer.flush(), true);
  const { info } = writer.snapshot();
  assert.equal(info.versions.length, 1);
  assert.equal(
    (await getVersion(info.id, info.versions[0].revision)).width,
    520,
  );
  assert.equal((await openDrawing(info.id)).document.width, 580);
});

test("a burst of checkpoints keeps the newest 12 and a distinct final autosave", async () => {
  const writer = new DrawingWriter();
  writer.load(await start());
  for (let i = 0; i < MAX_VERSIONS + 5; ++i) {
    writer.submit(draft("A", 400 + i).document, "A", true);
  }
  writer.submit(draft("A", 900).document);
  assert.equal(await writer.flush(), true);
  const { info } = writer.snapshot();
  assert.equal(info.versions.length, MAX_VERSIONS);
  assert.equal(info.revision, MAX_VERSIONS + 2);
  assert.equal((await openDrawing(info.id)).document.width, 900);
  for (let i = 0; i < MAX_VERSIONS; i++) {
    const version = await getVersion(info.id, info.versions[i].revision);
    assert.equal(version.width, 404 + MAX_VERSIONS - i);
  }
});

test("a rejected invalid checkpoint cannot block the next corrected drawing", async () => {
  const writer = new DrawingWriter();
  writer.load(await start());
  writer.submit(draft("A", 0).document, "A", true);
  assert.equal(await writer.flush(), false);
  writer.submit(draft("A", 770).document, "A", true);
  assert.equal(await writer.flush(), true);
  const { info } = writer.snapshot();
  assert.equal((await getVersion(info.id, info.revision)).width, 770);
});

test("backups preserve archived status and add copies without modifying open drawing or its history", async () => {
  const initial = await start();
  const archived = await createDrawing(draft("Tệp lưu trữ", 222));
  await openDrawing(initial.info.id);
  await archiveDrawing(archived.info, true);
  const { info } = await saveDrawing(initial.info, draft("A", 708));
  const contents = parseBackup(
    JSON.parse(await (await backupLibrary()).text()),
  );
  assert.equal(contents.drawings.length, 2);
  assert.equal(contents.drawings.filter((e) => e.archived).length, 1);
  const added = await restoreBackup(contents);
  assert.equal(added.length, 2);
  assert.equal(added.find((d) => d.archived).width, 222);
  assert.equal(added.find((d) => !d.archived).title, "A (2)");
  assert.equal((await listDrawings()).length, 4);
  assert.deepEqual((await start()).info, info);
  assert.deepEqual(await getVersion(info.id, 1), initial.document);
  const second = await restoreBackup(contents);
  assert.equal(second.find((d) => !d.archived).title, "A (3)");
});

test("versioned backups preserve selected snapshots, archive status and independent revisions", async () => {
  const source = await start();
  let info = source.info;
  for (let i = 1; i <= MAX_VERSIONS + 2; i++) {
    ({ info } = await saveDrawing(
      info,
      draft("A", 300 + i),
      "current",
      10000 + i,
    ));
  }
  const other = await createDrawing(draft("Không xuất", 800));
  await archiveDrawing(info, true);
  const onlyA = new Set([info.id]);
  const latest = JSON.parse(await (await backupLibrary(onlyA)).text());
  assert.equal(latest.version, 1);
  assert.equal(Object.hasOwn(latest.drawings[0], "history"), false);
  const withHistory = parseBackup(
    JSON.parse(await (await backupLibrary(onlyA, true)).text()),
  );
  assert.equal(withHistory.version, 2);
  assert.equal(withHistory.drawings.length, 1);
  assert.equal(withHistory.drawings[0].history.versions.length, MAX_VERSIONS);
  assert.equal(JSON.stringify(withHistory).includes(info.id), false);
  const [copy] = await restoreBackup(withHistory);
  assert.notEqual(copy.id, info.id);
  assert.equal(copy.archived, true);
  assert.equal(copy.revision, info.revision + 1);
  assert.deepEqual(copy.versions, info.versions);
  assert.equal((await start()).info.id, other.info.id);
  for (const { revision } of info.versions)
    assert.deepEqual(
      await getVersion(copy.id, revision),
      await getVersion(info.id, revision),
    );
  await archiveDrawing(copy, false);
  const reopened = await openDrawing(copy.id);
  const updated = await saveDrawing(
    reopened.info,
    draft("A (2)", 898),
    "current",
  );
  assert.equal(updated.forked, false);
  assert.equal(updated.info.versions.length, MAX_VERSIONS);
  assert.equal((await getVersion(copy.id, updated.info.revision)).width, 898);
  const oldest = info.versions.at(-1).revision;
  await assert.rejects(getVersion(copy.id, oldest));
  assert.equal((await getVersion(info.id, oldest)).width, 303);
});

test("invalid history or a missing historical image aborts the whole import before it writes", async () => {
  const initial = await start();
  const { info } = await saveDrawing(initial.info, draft("A", 720), "current");
  await createDrawing(draft("B"));
  const original = JSON.parse(
    await (await backupLibrary(undefined, true)).text(),
  );
  const old = await listDrawings();
  const histories = (file) =>
    file.drawings.find((d) => d.title === "A").history;
  const latest = (file) => histories(file).versions[0];
  for (const damage of [
    (file) => (file.version = 1),
    (file) => delete file.drawings[1].history,
    (file) => (histories(file).revision = 0),
    (file) => (histories(file).revision = Number.MAX_SAFE_INTEGER),
    (file) => histories(file).versions.push(latest(file)),
    (file) => (latest(file).revision = histories(file).revision + 1),
    (file) => (latest(file).savedAt = -2),
    (file) => (latest(file).savedAt = Number.MAX_SAFE_INTEGER),
    (file) => (latest(file).document.width = -99),
    (file) =>
      latest(file).document.elements.push({
        ...makeElement("image", 10, 20),
        imageHref: "asset:missing",
      }),
    (file) =>
      (histories(file).versions = new Array(MAX_VERSIONS + 1).fill(
        latest(file),
      )),
  ]) {
    const file = structuredClone(original);
    damage(file);
    await assert.rejects(restoreBackup(file), /không hợp lệ/);
    assert.deepEqual(await listDrawings(), old);
    assert.equal((await getVersion(info.id, info.revision)).width, 720);
  }
});

test("damaged backups, incomplete image sets and unsupported versions cannot partially write a library", async () => {
  await start();
  const contents = JSON.parse(await (await backupLibrary()).text());
  const before = await listDrawings();
  for (const change of [
    { version: 400 },
    { assets: { "asset:123": "invalid" } },
    { drawings: [] },
    { drawings: [...contents.drawings, null] },
    {
      drawings: [
        ...contents.drawings,
        { ...draft("x", 999999), archived: false },
      ],
    },
    {
      drawings: [
        ...contents.drawings,
        {
          title: "Missing",
          archived: false,
          document: {
            ...blankDocument(),
            elements: [
              {
                ...makeElement("image", 10, 20),
                imageHref: "asset:unresolved",
              },
            ],
          },
        },
      ],
    },
  ]) {
    await assert.rejects(restoreBackup({ ...contents, ...change }));
    assert.deepEqual(await listDrawings(), before);
  }
});
test("a gesture exceeding the document budget restores the last editable drawing and preserves redo", () => {
  const {
    MAX_ELEMENTS,
    MAX_PATH_POINTS,
    MAX_POINTS,
  } = require("../app/diagram/documentIO.ts");
  const { historyReducer } = require("../app/diagram/currentHistory.ts");
  const before = draft().document;
  const valid = { ...before, width: 900 };
  const s = { past: [], present: before, future: [valid], gesture: null };
  const points = Array.from({ length: MAX_PATH_POINTS }, (_, i) => ({
    x: i,
    y: 0,
  }));
  const paths = Array.from(
    { length: Math.floor(MAX_POINTS / MAX_PATH_POINTS) },
    () => ({ ...makeElement("freehand", 0, 0), points }),
  );
  const full = { ...before, elements: paths };
  assert.equal(validDocument(full), true);
  for (const elements of [
    [
      ...paths,
      { ...makeElement("freehand", 0, 0), points: points.slice(0, 2) },
    ],
    Array.from({ length: MAX_ELEMENTS + 1 }, () => makeElement("point", 1, 2)),
    [{ ...makeElement("freehand", 0, 0), points: [] }],
    [{ ...makeElement("polyline", 0, 0), points: [points[0]] }],
    [{ ...makeElement("point", 1, 2), x: NaN }],
  ]) {
    const next = { ...before, elements };
    const begun = historyReducer(s, { type: "begin" });
    const preview = historyReducer(begun, { type: "replace", next });
    assert.equal(preview.present, next);
    for (const state of [
      historyReducer(preview, { type: "end" }),
      historyReducer(s, { type: "commit", next }),
      historyReducer(s, { type: "replace", next }),
    ]) {
      assert.ok(state.rejection.message);
      assert.equal(state.present, before);
      assert.equal(state.gesture, null);
      assert.equal(state.past.length, 0);
      assert.equal(historyReducer(state, { type: "redo" }).present, valid);
    }
  }
});
test("a filtered backup reads only selected records and fails on an empty or missing selection", async () => {
  const a = await createDrawing(draft("Nội dung riêng", 241));
  const b = await createDrawing(draft("Tên giống nhau", 271));
  const c = await createDrawing(draft("Tên giống nhau", 361));
  await archiveDrawing(b.info, true);
  const selected = new Set([b.info.id, c.info.id]);
  const file = await backupLibrary(selected);
  const data = parseBackup(JSON.parse(await file.text()));
  assert.deepEqual(
    data.drawings.map(({ document, archived }) => [document.width, archived]),
    [
      [271, true],
      [361, false],
    ],
  );
  assert.equal((await file.text()).includes(a.info.title), false);
  assert.deepEqual(data.assets, {});
  await assert.rejects(backupLibrary(new Set()), /chọn bản vẽ/);
  await assert.rejects(
    backupLibrary(new Set([a.info.id, "missing"])),
    /đọc bản vẽ/,
  );
  assert.deepEqual((await start()).info, c.info);
  assert.equal((await listDrawings()).length, 3);
});
