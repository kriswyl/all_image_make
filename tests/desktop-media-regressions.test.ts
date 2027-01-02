import { it, expect } from "vitest";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import crypto from "node:crypto";
import { createApp } from "../src/server/app";
import { libraryWindow } from "../src/client/views/useLibraryGrid";
import { TaskOutputFiles } from "../src/server/task-output-files";
import type { DbChannel } from "../src/server/db";

it("网格只挂载可见行及缓冲区，缩放换列后保留总高度", () => {
  for (const columns of [1, 3, 7]) {
    const result = libraryWindow(10001, columns, 220, 8800, 660);
    expect(result.start).toBe(columns * 38);
    expect(result.end).toBe(columns * 45);
    expect(result.before + result.after + 7 * 220).toBe(Math.ceil(10001 / columns) * 220);
  }
});

it("HappyWan 的可选尾帧失败仅警告，主视频失败仍报错", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "wan-tail-"));
  let origin = "";
  let failVideo = false;
  let submits = 0;
  let refreshed = false;
  const tail = await sharp({ create: { width: 16, height: 16, channels: 3, background: "blue" } }).jpeg().toBuffer();
  const server = http.createServer((req, res) => {
    if (req.method === "POST") submits++;
    if (refreshed && req.url === "/tail.jpg") return res.end(tail);
    if (req.method === "POST") return res.end(JSON.stringify({ output: { task_id: "job", task_status: "PENDING" } }));
    if (req.url === "/api/v1/tasks/job") return res.end(JSON.stringify({
      output: { task_status: "SUCCEEDED", video_url: origin + (refreshed ? "/fresh.mp4" : "/main.mp4"), last_frame_url: origin + "/tail.jpg" },
    }));
    if ((!failVideo && req.url === "/main.mp4") || req.url === "/fresh.mp4") {
      res.setHeader("Content-Type", "video/mp4");
      return res.end("mock-video");
    }
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + (server.address() as {port:number}).port;
  const { context: { db, agent, runner } } = createApp({dataDir});
  try {
    const channel = db.saveChannel({ name: "local", baseUrl: origin, adapterType: "wan-video", authType: "none",
      authHeaderName: "", secretEnv: "", endpoint: "/generate", models: ["happywan"], allowPrivateNetwork: true, enabled: true });
    async function run() {
      const task = await runner.create({ channelId: channel.id, model: "happywan", prompt: "fixture",
        wanVideoMode: "text-to-video", duration: 5, wanReturnLastFrame: true });
      return runner.waitFor(task.id, {timeoutMs: 8000});
    }
    const first = await run();
    expect(first.status, first.errorMessage ?? "").toBe("succeeded");
    expect(first.assets.map(a => a.mimeType)).toEqual(["video/mp4"]);
    expect(first.remoteMeta?.happyWan?.warning).toContain("尾帧");
    failVideo = true;
    const second = await run();
    expect(second.status).toBe("failed");
    expect(second.assets).toHaveLength(0);
    refreshed = true;
    runner.continuePolling(second.id);
    const recovered = await runner.waitFor(second.id, {timeoutMs:8000});
    expect(recovered.status, recovered.errorMessage ?? "").toBe("succeeded");
    expect(recovered.assets.map(a => a.mimeType).sort()).toEqual(["image/jpeg", "video/mp4"]);
    expect(submits).toBe(2);
  } finally {
    agent.dispose();
    db.close();
    server.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
}, 20000);

it("分块解码跨越空白和编码组边界，去重且不残留临时文件", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "stream-img-"));
  try {
    const saved: string[] = [];
    const files = new TaskOutputFiles({assetsDir: dir, thumbsDir: dir, insertAsset: asset => { saved.push(asset.sha256); }}, { get: () => "" });
    const bytes = await sharp(crypto.randomBytes(600 * 450 * 3), { raw: { width: 600, height: 450, channels: 3 } }).png().toBuffer();
    const data = bytes.toString("base64").replace(/.{8191}/g, "$&\n");
    await files.saveSynchronous("id", { data: [{b64_json:data}, {b64_json:bytes.toString("base64")}] }, {} as DbChannel, "");
    expect(saved).toEqual([crypto.createHash("sha256").update(bytes).digest("hex")]);
    expect(await fs.readdir(dir)).toHaveLength(1);
  } finally { await fs.rm(dir, {recursive:true, force:true}); }
});

it("普通图片流式保存 100 MiB，超出 1 字节时中止且清理临时文件", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-limit-"));
  const chunk = Buffer.alloc(1024 * 1024, 1);
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: "blue" } }).png().toBuffer();
  const last = Buffer.alloc(chunk.length);
  png.copy(last);
  // Keep the PNG end marker at the end of the padded boundary fixture.
  png.subarray(-12).copy(last, last.length - 12);
  const server = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "image/png");
    for (let i = 0; i < 100; i++) {
      if (!res.write(i === 0 || i === 99 ? last : chunk)) await new Promise<void>(resolve => res.once("drain", resolve));
    }
    res.end(req.url === "/over" ? "x" : "");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = "http://127.0.0.1:" + (server.address() as {port:number}).port;
  const channel = { baseUrl, allowPrivateNetwork: true, authType: "none", adapterType: "openai-images" } as DbChannel;
  try {
    const sizes: number[] = [];
    const files = new TaskOutputFiles({assetsDir: dir, thumbsDir: dir, insertAsset: asset => { sizes.push(asset.byteSize); }}, { get: () => "" });
    const save = (name: string) => files.saveResults(name, [{kind:"image", url: baseUrl + "/" + name, mimeType:"image/png", strong:true}], channel);
    await save("ok");
    await expect(save("over")).rejects.toMatchObject({code:"ASSET_TOO_LARGE"});
    expect(sizes).toEqual([100 * 1024 * 1024]);
    expect(await fs.readdir(dir)).toEqual(["ok-1.png"]);
  } finally {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
}, 30000);
