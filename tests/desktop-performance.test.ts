import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { AppDatabase } from "../src/server/db";
import { rectsIntersect, zoomBoardViewport } from "../src/client/board/board-geometry";

it("会话摘要、历史权限和批量产物保持语义，查询次数与页面记录数解耦", () => {
  const big = process.env.CC_PERF === "1";
  const n = big ? 1000 : 12;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cc-benchmark-"));
  const db = new AppDatabase(root);
  try {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const id = db.createConversation({ kind: "chat", title: "bench", brainChannelId: "offline",
        brainModel: "fixture", visionEnabled: false, verbatimPrompt: false, videoConfirmPolicy: "auto_only" }).id;
      ids.push(id);
      for (let j = 0; j < 10; j++) db.appendMessage({ conversationId: id, role: "user", content: String(j).repeat(200) });
      db.createTask({ id, channelId: "offline", model: "fixture", prompt: "test", input: {}, libraryScope: "public" });
      db.insertAsset({ id, taskId: id, mimeType: "image/png", byteSize: 1, fileName: id, relativePath: id,
        baseDir: db.assetsDir, sha256: "mock" });
    }
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    const start = performance.now();
    const summaries = db.conversationSummaries();
    const summaryMs = performance.now() - start;
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(summaries).toHaveLength(n);
    expect(summaries.every(s => s.lastMessage === "9".repeat(120) && s.messageCount === 2)).toBe(true);
    prepare.mockClear();
    const pageStart = performance.now();
    const tasks = db.listLibraryTaskViews({ kind: "all", mode: "assets", query: "", offset: 0, limit: 60 });
    const pageMs = performance.now() - pageStart;
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(tasks).toHaveLength(Math.min(n, 60));
    expect(tasks.every(t => t.assets.length === 1 && t.assets[0]?.id === t.id)).toBe(true);
    prepare.mockRestore();
    expect(db.isLibraryTask(ids[0]!)).toBe(true);
    expect(db.isLibraryTask("missing")).toBe(false);
    if (big) {
      const baseline = performance.now();
      for (const c of db.listConversations()) db.listMessages(c.id, 2);
      console.info({ conversations: n, messages: n * 10, tasks: n, summaryMs, pageMs, priorListMs: performance.now() - baseline });
    }
  } finally {
    vi.restoreAllMocks();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}, 120000);

it("200 节点连续缩放后回到原视口，裁剪保留可见节点", () => {
  const nodes = Array.from({ length: 200 }, (_, i) => ({ x: i % 20 * 300, y: Math.floor(i / 20) * 300, width: 250, height: 250 }));
  let view = { x: 0, y: 0, scale: 1 };
  const start = performance.now();
  let visible = 0;
  for (let i = 0; i < 600; i++) {
    view = zoomBoardViewport(view, i % 2 ? 1 / 1.1 : 1.1, 600, 400);
    const area = { x: -view.x / view.scale, y: -view.y / view.scale, width: 1200 / view.scale, height: 800 / view.scale };
    visible = nodes.filter(n => rectsIntersect(n, area)).length;
  }
  expect(view.scale).toBeCloseTo(1);
  expect(visible).toBe(12);
  if (process.env.CC_PERF) console.info({ geometry600FramesMs: performance.now() - start });
});
