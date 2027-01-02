import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/server/app";

import sharp from "sharp";
async function sample(r: number) {
  return new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: { r, g: 0, b: 0 } } }).png().toBuffer());
}
import { extractImageCandidates } from "../src/server/adapters";

it("保留 Gemini、Data URL 和 Markdown 多图，合并相同来源", () => {
  const values = ["A", "B"].map(x => "a".repeat(200) + x.repeat(4));
  const parts = values.map(data => ({ inlineData: { mimeType: "image/png", data } }));
  expect(extractImageCandidates({ candidates: [{ content: { parts } }] }).map(x => x.base64)).toEqual(values);
  expect(extractImageCandidates(values.map(data => ({ image_url: { url: "data:image/png;base64," + data } })))).toHaveLength(2);
  const url = "https://cdn.example.test/" + "a".repeat(100);
  expect(extractImageCandidates({ text: "![](" + url + "1) ![](" + url + "2)", url: url + "1" })).toHaveLength(2);
});

it.each(["distinct", "same", "alias", "short"])("多图归档 %s 不重新生成", async mode => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "image-count-"));
  const { app, context } = createApp({ dataDir: dir });
  const png = (background: string) => sharp({ create: { width: 1024, height: 1024, channels: 3, background } }).png().toBuffer();
  const red = await png("red"), blue = await png("blue");
  const first = red.toString("base64"), second = blue.toString("base64");
  expect(first.slice(0, 80)).toBe(second.slice(0, 80));
  expect(first).not.toBe(second);
  const data = [{ b64_json: first }, ...(mode === "alias" ? [{ url: "https://cdn.example.test/red.png" }] : []),
    ...(mode === "short" ? [] : [{ b64_json: mode === "same" ? first : second }])];
  let submits = 0;
  vi.stubGlobal("fetch", vi.fn(async (_input: string, init: RequestInit) => {
    if (init.method !== "POST") return new Response(new Uint8Array(red), { headers: { "content-type": "image/png" } });
    submits++;
    return Response.json({ data });
  }));
  try {
    const channel = await request(app).post("/api/channels").send({
      name: "image", baseUrl: "https://relay.example.test", adapterType: "openai-images", authType: "bearer",
      authHeaderName: "", secretEnv: "", endpoint: "/v1/images/generations", models: ["gpt-image-2-c"],
      allowPrivateNetwork: true, enabled: true, apiKey: "sk-test",
    }).expect(201);
    const { id } = (await request(app).post("/api/generations").send({
      channelId: channel.body.data.id, model: "gpt-image-2-c", prompt: "cat", count: 2,
    }).expect(202)).body.data;
    const task = await context.runner.waitFor(id, { timeoutMs: 5000 });
    const expected = mode === "same" || mode === "short" ? 1 : 2;
    expect(task.status, task.errorMessage ?? "").toBe("succeeded");
    expect(task.assets).toHaveLength(expected);
    expect(submits).toBe(1);
    const summary = context.db.listDiagnostics(id).find(item => (item.request as any)?.检查项 === "图片数量");
    expect(summary?.request).toMatchObject({ 任务设置张数: 2, 实际请求张数: 2 });
    expect(summary?.response).toMatchObject({ 上游条目数: data.length, 本次确认归档数: expected, 内容重复数: mode === "alias" ? 1 : 0 });
    if (expected === 1) expect(summary?.response).toHaveProperty("提示");
  } finally {
    vi.unstubAllGlobals();
    context.agent.dispose();
    context.db.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it.each([2, 4, 8])("归档 %i 张，前置重复链接不挤占有效名额", async count => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "multi-output-"));
  const { TaskOutputFiles } = await import("../src/server/task-output-files");
  const saved: string[] = [];
  try {
    const files = new TaskOutputFiles({ assetsDir: dir, thumbsDir: dir, insertAsset: a => { saved.push(a.sha256); } }, { get: () => "" });
    const data = await Promise.all(Array.from({ length: count }, async (_, i) => ({ b64_json: Buffer.from(await sample(i)).toString("base64") })));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(await sample(0), { headers: { "content-type": "image/png" } })));
    await files.saveSynchronous("sample", { data: [data[0], { url: "https://example.test/duplicate" }, ...data] },
      { adapterType: "openai-images", authType: "none", allowPrivateNetwork: true } as import("../src/server/db").DbChannel, "");
    expect(new Set(saved).size).toBe(count);
    expect(saved).toHaveLength(count);
  } finally {
    vi.unstubAllGlobals();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it("部分成功后重开 SQLite，只下载缺失的原图，不暴露签名、不再生成", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "resume-images-"));
  let instance = createApp({ dataDir: dir });
  const calls: string[] = [];
  const signed = "https://cdn.example.test/missing.png?token=PRIVATE_VALUE";
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push(init.method + " " + url);
    if (init.method === "POST") return Response.json({ data: [{ url: signed }, { url: "https://cdn.example.test/good.png" }] });
    if (String(url).includes("missing") && calls.length === 2) return new Response("", { status: 403 });
    return new Response(await sample(String(url).includes("missing") ? 1 : 2), { headers: { "content-type": "image/png" } });
  }));
  try {
    const channel = await request(instance.app).post("/api/channels").send({
      name: "image", baseUrl: "https://relay.example.test", adapterType: "openai-images", authType: "bearer",
      authHeaderName: "", secretEnv: "", endpoint: "/v1/images/generations", models: ["gpt-image-2-c"],
      allowPrivateNetwork: true, enabled: true, apiKey: "sk-test",
    }).expect(201);
    const { id } = (await request(instance.app).post("/api/generations").send({
      channelId: channel.body.data.id, model: "gpt-image-2-c", prompt: "cat", count: 2,
    }).expect(202)).body.data;
    const task = await instance.context.runner.waitFor(id, { timeoutMs: 5000 });
    expect(task).toMatchObject({ status: "failed", canRedownload: true, errorCode: "ASSET_PARTIAL" });
    expect(task.assets).toHaveLength(1);
    expect(JSON.stringify([task, instance.context.db.listDiagnostics(id)])).not.toContain("PRIVATE_VALUE");
    instance.context.agent.dispose();
    instance.context.db.close();
    instance = createApp({ dataDir: dir });
    await Promise.all(Array.from({ length: 10 }, () =>
      request(instance.app).post("/api/generations/" + id + "/continue-query").expect(202)));
    const restored = await instance.context.runner.waitFor(id, { timeoutMs: 5000 });
    expect(restored.status).toBe("succeeded");
    expect(restored.assets).toHaveLength(2);
    expect(restored.assets[1]!.id).toBe(task.assets[0]!.id);
    expect(calls.filter(c => c.startsWith("POST"))).toHaveLength(1);
    expect(calls.filter(c => c.includes("good.png"))).toHaveLength(1);
    expect(calls.at(-1)).toBe("GET " + signed);
    expect(instance.context.db.pendingOutputs(id)).toEqual([]);
    expect(calls.filter(c => c.includes("missing.png"))).toHaveLength(2);
    expect(JSON.stringify(instance.context.db.listDiagnostics(id))).not.toContain("上游返回不足");
    const late = await request(instance.app).post("/api/generations/" + id + "/retry").expect(202);
    expect(late.body.data.id).toBe(id);
    instance.context.db.updateTask(id, { status: "submitting" });
    await instance.context.runner.resume();
    expect(instance.context.db.getTaskView(id)?.status).toBe("succeeded");
    expect((await instance.context.runner.retry(id)).id).toBe(id);
    expect(calls.filter(c => c.startsWith("POST"))).toHaveLength(1);
    const redraw = await request(instance.app).post("/api/generations/" + id + "/retry").send({ intent: "regenerate" }).expect(202);
    expect(redraw.body.data.id).not.toBe(id);
    await instance.context.runner.waitFor(redraw.body.data.id, { timeoutMs: 5000 });
    expect(calls.filter(c => c.startsWith("POST"))).toHaveLength(2);
    instance.context.db.rememberOutput(id, "image:9", { index: 9, slot: "image:9", image: { url: signed } });
    instance.context.db.updateTask(id, { status: "failed", errorCode: "ASSET_PARTIAL", finishedAt: "2020-01-01T00:00:00.000Z" });
    instance.context.db.pruneOutputs();
    expect(instance.context.db.pendingOutputs(id)).toEqual([]);
    expect(instance.context.db.hasRecovery(id)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    instance.context.agent.dispose();
    instance.context.db.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it("旧任务从成功诊断恢复 URL，无法恢复时禁止重发", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legacy-image-"));
  const { app, context } = createApp({ dataDir: dir });
  const download = vi.fn(async () => new Response(await sample(0), { headers: { "content-type": "image/png" } }));
  vi.stubGlobal("fetch", download);
  try {
    const channel = await request(app).post("/api/channels").send({
      name: "image", baseUrl: "https://relay.example.test", adapterType: "openai-images", authType: "bearer",
      authHeaderName: "", secretEnv: "", endpoint: "/v1/images/generations", models: ["gpt-image-2-c"],
      allowPrivateNetwork: true, enabled: true, apiKey: "sk-test",
    }).expect(201);
    const id = crypto.randomUUID();
    context.db.createTask({ id, channelId: channel.body.data.id, prompt: "test", model: "gpt-image-2-c", input: {} });
    context.db.updateTask(id, { status: "failed", errorCode: "ASSET_DOWNLOAD_FAILED" });
    await expect(context.runner.retry(id)).rejects.toMatchObject({ code: "TASK_NOT_RESUMABLE" });
    expect(download).not.toHaveBeenCalled();
    context.db.insertDiagnostic({ taskId: id, httpStatus: 200, request: null, response: { data: [{ url: "https://cdn.example.test/image" }] } });
    await context.runner.retry(id);
    const restored = await context.runner.waitFor(id, { timeoutMs: 3000 });
    expect(restored.status).toBe("succeeded");
    expect(download).toHaveBeenCalledExactlyOnceWith("https://cdn.example.test/image", expect.objectContaining({ method: "GET" }));
  } finally {
    vi.unstubAllGlobals();
    context.agent.dispose();
    context.db.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it("伪图片及截断 PNG 不落库，清理临时文件", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "invalid-output-"));
  try {
    const { TaskOutputFiles } = await import("../src/server/task-output-files");
    const insertAsset = vi.fn();
    const files = new TaskOutputFiles({ assetsDir: dir, thumbsDir: dir, insertAsset }, { get: () => "" });
    for (const data of [Buffer.from("not an image"), Buffer.from(await sample(3)).subarray(0, -12)]) {
      await expect(files.saveSynchronous("invalid", { data: [{ b64_json: data.toString("base64") }] },
        { adapterType: "openai-images" } as import("../src/server/db").DbChannel, "")).rejects.toMatchObject({ code: "ASSET_INVALID" });
    }
    expect(insertAsset).not.toHaveBeenCalled();
    expect(await fs.readdir(dir)).toEqual([]);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

it("8K PNG 经 Gemini 内联响应分块归档，保留尺寸与文件字节", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "image-8k-"));
  const { TaskOutputFiles } = await import("../src/server/task-output-files");
  const saved: string[] = [];
  try {
    const bytes = await sharp({ create: { width: 8192, height: 4320, channels: 3, background: "#246" } })
      .png({ compressionLevel: 1 }).toBuffer();
    const data = bytes.toString("base64");
    expect(data.length).toBeGreaterThan(256 * 1024);
    const files = new TaskOutputFiles({ assetsDir: dir, thumbsDir: dir, insertAsset: a => { saved.push(a.fileName); } }, { get: () => "" });
    await files.saveSynchronous("eight-k", { candidates: [{ content: { parts: [
      { inlineData: { mimeType: "image/png", data } },
    ] } }] }, { adapterType: "gemini-content" } as import("../src/server/db").DbChannel,
    "", false, { model: "gemini-nano-banana-3", imageSize: "8K" });
    expect(saved).toHaveLength(1);
    const file = path.join(dir, saved[0]!);
    expect((await fs.readFile(file)).equals(bytes)).toBe(true);
    expect(await sharp(file).metadata()).toMatchObject({ width: 8192, height: 4320 });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
