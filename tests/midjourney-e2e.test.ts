import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";

import { createApp } from "../src/server/app";
import type { Task } from "../src/shared/types";

const pngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

async function startMock() {
  const submits: Array<{ path: string; body: Record<string, unknown> }> = [];
  let origin = "";
  let chatCalls = 0;
  const task = (id: string, status: string, image = false) => ({
    id,
    action: id === "mj-1" ? "IMAGINE" : "UPSCALE",
    status,
    progress: status === "SUCCESS" ? "100%" : "50%",
    imageUrl: image ? `${origin}/mj/image/${id}` : "",
    failReason: "",
    promptEn: "a cat",
    buttons: image ? [
      { customId: "MJ::JOB::upsample::1::abc", label: "U1", type: 2, style: 2 },
      { customId: "MJ::JOB::variation::1::abc", label: "V1", type: 2, style: 2 },
      { customId: "MJ::JOB::reroll::0::abc::SOLO", emoji: "🔄", label: "", type: 2, style: 2 },
    ] : [],
  });

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", origin || "http://127.0.0.1");
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
        chatCalls += 1;
        const plan = chatCalls === 1
          ? { tool: "generate_image", args: { prompt: "a cat", midjourneyVersion: "9" }, say: "这就画。" }
          : { tool: "reply", args: { text: "画好了。" }, say: "画好了。" };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(plan) } }] }));
        return;
      }
      if (req.method === "POST" && (url.pathname === "/mj/submit/imagine" || url.pathname === "/mj/submit/action")) {
        submits.push({ path: url.pathname, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown> });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ code: 1, description: "Submit Success", result: url.pathname.endsWith("imagine") ? "mj-1" : "mj-2" }));
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/mj/task/")) {
        const id = url.pathname.split("/")[3]!;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(task(id, "SUCCESS", true)));
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/mj/image/")) {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(Buffer.from(pngBase64, "base64"));
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/mj/image/")) {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(Buffer.from(pngBase64, "base64"));
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Mock server did not start");
  origin = `http://127.0.0.1:${address.port}`;
  return { origin, submits, calls: () => chatCalls };
}

async function waitForTask(app: ReturnType<typeof createApp>["app"], id: string): Promise<Task> {
  let task: Task | null = null;
  for (let index = 0; index < 60; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 30));
    task = (await request(app).get(`/api/generations/${id}`).expect(200)).body.data as Task;
    if (["succeeded", "failed", "cancelled"].includes(task.status)) break;
  }
  if (!task) throw new Error("task never loaded");
  return task;
}

describe("Midjourney 端到端", () => {
  it("提交 → 轮询 → 图片落盘 → 按钮触发放大", async () => {
    const mock = await startMock();
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "chatcanvas-mj-test-"));
    const { app, context } = createApp({ dataDir });
    cleanups.push(() => { context.db.close(); return fs.rm(dataDir, { recursive: true, force: true }); });

    const channel = await request(app).post("/api/channels").send({
      name: "MJ Mock", baseUrl: mock.origin, adapterType: "midjourney", authType: "bearer",
      authHeaderName: "", secretEnv: "", endpoint: "/mj/submit/imagine",
      models: ["mj_imagine", "mj_edits", "mj_upscale", "mj_variation", "mj_reroll"],
      allowPrivateNetwork: true, enabled: true, apiKey: "sk-test",
    }).expect(201);

    const created = await request(app).post("/api/generations").send({
      channelId: channel.body.data.id,
      model: "mj_imagine",
      prompt: "a cat",
      aspectRatio: "1:1",
    }).expect(202);
    const first = await waitForTask(app, created.body.data.id as string);
    expect(first.status).toBe("succeeded");
    expect(first.assets).toHaveLength(1);
    expect(first.assets[0]!.mimeType).toBe("image/png");
    expect(first.remoteMeta?.midjourney?.buttons).toHaveLength(3);
    expect(mock.submits[0]).toMatchObject({
      path: "/mj/submit/imagine",
      body: { prompt: "a cat --ar 1:1" },
    });

    const action = await request(app)
      .post(`/api/generations/${first.id}/action`)
      .send({ customId: "MJ::JOB::upsample::1::abc", label: "U1" })
      .expect(202);
    expect(action.body.data.model).toBe("mj_upscale");
    const second = await waitForTask(app, action.body.data.id as string);
    expect(second.status).toBe("succeeded");
    expect(second.assets).toHaveLength(1);
    expect(mock.submits[1]).toMatchObject({
      path: "/mj/submit/action",
      body: { taskId: "mj-1", customId: "MJ::JOB::upsample::1::abc" },
    });
  }, 20_000);
});

describe("Midjourney 对话结果", () => {
  it("生成图片的工具结果带上 U/V/R 按钮", async () => {
    const mock = await startMock();
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "chatcanvas-mj-chat-"));
    const { app, context } = createApp({ dataDir });
    cleanups.push(() => {
      context.agent.dispose();
      context.db.close();
      return fs.rm(dataDir, { recursive: true, force: true });
    });

    const brain = await request(app).post("/api/channels").send({
      name: "Brain", baseUrl: mock.origin, adapterType: "openai-chat", authType: "none",
      authHeaderName: "", secretEnv: "", endpoint: "/v1/chat/completions",
      models: ["mock-brain"], allowPrivateNetwork: true, enabled: true,
    }).expect(201);
    await request(app).post("/api/channels").send({
      name: "MJ", baseUrl: mock.origin, adapterType: "midjourney", authType: "none",
      authHeaderName: "", secretEnv: "", endpoint: "/mj/submit/imagine",
      models: ["mj_imagine", "mj_edits", "mj_upscale", "mj_variation", "mj_reroll"],
      allowPrivateNetwork: true, enabled: true,
    }).expect(201);

    const conversationId = (await request(app).post("/api/conversations")
      .send({ brainChannelId: brain.body.data.id, brainModel: "mock-brain" }).expect(201)).body.data.id as string;
    await request(app).post(`/api/conversations/${conversationId}/messages`).send({ text: "画一只猫" }).expect(202);

    type ToolRow = {
      role: string; toolName: string | null; status: string;
      toolResult: { data?: { midjourneyButtons?: unknown[]; midjourneyTaskId?: string } } | null;
    };
    let row: ToolRow | null = null;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const view = (await request(app).get(`/api/conversations/${conversationId}`).expect(200)).body.data as { messages: ToolRow[] };
      row = view.messages.find((item) => item.role === "tool" && item.status === "ok") ?? null;
      // 工具结果已落库时，Agent 可能还在请求模型生成收尾回复。
      if (row && !context.agent.isRunning(conversationId)) break;
    }

    expect(context.agent.isRunning(conversationId)).toBe(false);
    expect(row).toBeTruthy();
    expect(row!.toolResult?.data?.midjourneyButtons).toHaveLength(3);
    expect(mock.submits[0].body.prompt).toContain("--v 9");
    const parent = row!.toolResult!.data!.midjourneyTaskId!;
    expect(parent).toBeTruthy();
    const calls = mock.calls();
    const body = { customId: "MJ::JOB::upsample::1::abc", operationKey: crypto.randomUUID() };
    const click = () => request(app).post(`/api/generations/${parent}/action`).send(body).expect(202);
    const [a, b] = await Promise.all([click(), click()]);
    const childId = a.body.data.id;
    expect(b.body.data.id).toBe(childId);
    const child = await waitForTask(app, childId);
    expect(child.status).toBe("succeeded");
    expect((await click()).body.data.id).toBe(childId);
    const messages = (await request(app).get(`/api/conversations/${conversationId}`)).body.data.messages;
    const cards = messages.filter((m: {taskId: string}) => m.taskId === childId);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ status: "ok", assetId: child.assets[0].id, toolResult: { data: { manualMidjourney: true } } });
    await request(app).post(`/api/generations/${childId}/action`).send(body).expect(400);
    expect(mock.submits).toHaveLength(2);
    expect(mock.calls()).toBe(calls);
  }, 20_000);
});
