import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppDatabase } from "../src/server/db.js";
import { startThumbnailWarmup } from "../src/server/thumbnail-warmup.js";
import * as vision from "../src/server/vision.js";

let db: AppDatabase;
let stop: (() => void) | undefined;

beforeEach(() => {
  db = new AppDatabase(mkdtempSync(path.resolve(".thumbnail-test-")));
  db.createTask({ id: "task", channelId: "upload", model: "upload", prompt: "", input: {}, origin: "upload" });
  vi.useFakeTimers();
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (!db.isClosed) db.close();
  rmSync(db.dataDir, { recursive: true, force: true });
});

function add(id: string, mimeType = "image/png", thumbPath = "", missing = false) {
  if (!missing) writeFileSync(path.join(db.assetsDir, id), "original");
  db.insertAsset({ id, taskId: "task", fileName: id, mimeType, thumbPath, relativePath: id,
    baseDir: db.assetsDir, byteSize: 8, sha256: id });
}

it("按 rowid 倒序翻页，整页非位图和新增记录不影响游标", () => {
  add("z", "image/jpeg");
  add("a", "image/webp");
  add("svg", "image/svg+xml");
  add("gif", "image/gif");
  const first = db.listThumbnailPage(null, 2);
  expect(first.ids).toEqual([]);
  expect(first.nextRowid).not.toBeNull();
  add("new");
  expect(db.listThumbnailPage(first.nextRowid, 3)).toEqual({ ids: ["a", "z"], nextRowid: null });
});

it("延迟启动，跨过纯音频页，跳过现有缩略图和丢失原图，补回丢失的缩略图", async () => {
  add("png");
  add("jpg", "image/jpeg", "lost.jpg");
  add("webp", "image/webp");
  add("missing", "image/png", "", true);
  add("ready", "image/png", "ready.jpg");
  writeFileSync(path.join(db.thumbsDir, "ready.jpg"), "thumbnail");
  for (let i = 0; i < 8; i++) add(`audio${i}`, "audio/mpeg");
  const page = vi.spyOn(db, "listThumbnailPage");
  const ensure = vi.spyOn(vision, "ensureThumbnail").mockResolvedValue(null);
  stop = startThumbnailWarmup(db);
  await vi.advanceTimersByTimeAsync(14_999);
  expect(page).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(page).toHaveBeenCalledTimes(1);
  expect(ensure).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(ensure.mock.calls.map(([, asset]) => asset.id)).toEqual(["webp", "jpg", "png"]));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(page).toHaveBeenCalledTimes(2);
});

it("停止后不再扫描或调度同批剩余素材", async () => {
  for (let i = 0; i < 9; i++) add(`png${i}`);
  const page = vi.spyOn(db, "listThumbnailPage");
  let finish!: (value: null) => void;
  const pending = new Promise<null>(resolve => { finish = resolve; });
  const ensure = vi.spyOn(vision, "ensureThumbnail").mockReturnValue(pending);
  stop = startThumbnailWarmup(db);
  await vi.advanceTimersByTimeAsync(15_000);
  await vi.waitFor(() => expect(ensure).toHaveBeenCalledOnce());
  await vi.advanceTimersByTimeAsync(60_000);
  stop();
  finish(null);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(ensure).toHaveBeenCalledOnce();
  expect(page).toHaveBeenCalledOnce();
});

it("启动延迟期间可取消，关库后不再查询", async () => {
  const page = vi.spyOn(db, "listThumbnailPage");
  startThumbnailWarmup(db)();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(page).not.toHaveBeenCalled();
  stop = startThumbnailWarmup(db);
  expect(db.isClosed).toBe(false);
  db.close();
  expect(db.isClosed).toBe(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(page).not.toHaveBeenCalled();
});
