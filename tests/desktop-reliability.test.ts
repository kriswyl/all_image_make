import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppDatabase } from "../src/server/db";
import { KeyStore } from "../src/server/key-store";
import { recoverStaleConversations } from "../src/server/agent-recovery";

let root: string;
let db: AppDatabase;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "desktop-recovery-"));
  db = new AppDatabase(root);
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});
function conversation(kind: "chat" | "board") {
  return db.createConversation({ kind, title: kind, brainChannelId: "mock", brainModel: "mock",
    visionEnabled: false, verbatimPrompt: false, videoConfirmPolicy: "auto_only" }).id;
}

it("重启后画布和普通会话各收口一次，保留正在执行的任务", () => {
  const ids = [conversation("chat"), conversation("board"), conversation("board")];
  for (const id of ids) {
    db.createTask({ id, channelId: "mock", model: "test", prompt: "test", input: {},
      ownerConversationId: id, status: id === ids[2] ? "running" : "failed" });
    db.appendMessage({ conversationId: id, role: "tool", taskId: id, toolName: "generate_video",
      toolResult: { ok: true, async: true, summary: "waiting" }, status: "pending" });
    db.setConversationStatus(id, "waiting_task");
  }
  db.close();
  db = new AppDatabase(root);
  const host = { db, broadcast: vi.fn(), hasActiveTurn: () => false, startTurn: vi.fn(),
    startRecoveredTurn: vi.fn(), reportTurnFailure: vi.fn() };
  recoverStaleConversations(host);
  recoverStaleConversations(host);
  expect(ids.map(id => db.listPendingMessages(id).length)).toEqual([0, 0, 1]);
  expect(db.listConversations().map(item => item.id)).toEqual([ids[0]]);
  expect(host.startTurn.mock.calls.length).toBeLessThanOrEqual(2);
});

it("替换密钥文件失败时保留磁盘和内存里的原值，并回滚渠道变更", () => {
  const keys = new KeyStore(root);
  keys.set("a", "before");
  vi.spyOn(fs, "renameSync").mockImplementationOnce(() => { throw Object.assign(new Error(), { code: "ENOSPC" }); });
  expect(() => db.withChannelChange(() => {
    conversation("chat");
    keys.set("a", "after");
  })).toThrow("磁盘空间不足");
  expect(db.listConversations()).toHaveLength(0);
  expect(keys.get("a")).toBe("before");
  expect(new KeyStore(root).get("a")).toBe("before");
  expect(fs.readdirSync(root).filter(name => name.endsWith(".tmp"))).toHaveLength(0);
});

it("密钥文件损坏时拒绝覆盖", () => {
  const file = path.join(root, "channel-keys.json");
  fs.writeFileSync(file, "{");
  expect(() => new KeyStore(root).set("a", "after")).toThrow("原文件未覆盖");
  expect(fs.readFileSync(file, "utf8")).toBe("{");
});

it("历史分页不丢消息，不跨会话，不改变完整历史", () => {
  const id = conversation("chat");
  db.appendMessage({ conversationId: conversation("chat"), role: "user", content: "other" });
  for (let i = 0; i < 161; i++) db.appendMessage({ conversationId: id, role: "user", content: String(i) });
  const last = db.messagePage(id, Number.MAX_SAFE_INTEGER);
  const middle = db.messagePage(id, last.messages[0]!.seq);
  const first = db.messagePage(id, middle.messages[0]!.seq);
  expect([first, middle, last].map(p => p.hasEarlierMessages)).toEqual([false, true, true]);
  expect([...first.messages, ...middle.messages, ...last.messages]).toEqual(db.listMessagesAfter(id, 0));
});

it("诊断保留策略默认关闭，启用后仅清理已结束的历史诊断", () => {
  for (const id of ["done", "active"]) {
    db.createTask({ id, channelId: "mock", model: "mock", prompt: "test", input: {}, status: "running" });
    db.insertDiagnostic({ taskId: id, request: {}, response: {} });
  }
  db.updateTask("done", { status: "succeeded", finishedAt: new Date().toISOString() });
  const later = Date.now() + 35 * 86400000;
  expect(db.pruneDiagnostics(NaN, later)).toBe(0);
  expect(db.pruneDiagnostics(30, later)).toBe(1);
  expect(db.listDiagnostics("active")).toHaveLength(1);
  expect(db.getTaskRow("done")?.status).toBe("succeeded");
});
