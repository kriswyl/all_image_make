import { createNativeTurnBudget } from "../src/server/agent-native-budget";
import type { Conversation } from "../src/shared/agent-types";
import type { AppDatabase } from "../src/server/db";
import type { BrainRunner } from "../src/server/agent-brain";
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/server/app";

/**
 * 推理模型把输出额度全用在 reasoning 上时，正文是空串（finish_reason=length）。
 * 这时不应该直接落「模型没有返回内容」，而要加长额度再试一次。
 *
 * 用户实际撞到的就是这条：让它写一个 SVG 鹈鹕骑车的 HTML 动画，
 * 结果只拿到一句「（模型没有返回内容，请再试一次。）」。
 */

interface ReceivedBody {
  max_tokens: number;
  messages: Array<{ role: string; content: string | null }>;
}

async function runTurn(responder: (callIndex: number) => { message: object; finishReason: string }) {
  const received: ReceivedBody[] = [];
  const mock = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    received.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    const { message, finishReason } = responder(received.length - 1);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: finishReason }] }));
  });
  await new Promise<void>((resolve) => mock.listen(0, "127.0.0.1", resolve));
  const address = mock.address();
  if (!address || typeof address === "string") throw new Error("mock");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "chat-empty-content-"));
  const { app, context } = createApp({ dataDir: dir });
  try {
    await request(app).post("/api/channels").send({
      name: "Brain", baseUrl: `http://127.0.0.1:${address.port}`, adapterType: "openai-chat",
      authType: "none", authHeaderName: "", secretEnv: "", endpoint: "/v1/chat/completions",
      models: ["mock"], allowPrivateNetwork: true, enabled: true,
    }).expect(201);
    const id = (await request(app).post("/api/conversations").send({ toolScope: "all" }).expect(201)).body.data.id;
    await request(app).post(`/api/conversations/${id}/messages`).send({ text: "创建一个 SVG 动画" }).expect(202);
    await expect.poll(() => context.db.getConversation(id)?.status, { timeout: 8000 }).toBe("idle");
    const messages = context.db.listMessages(id);
    // 调用方负责收尾：先关数据库、删临时目录，mock 服务器在这里一并关掉
    context.db.close();
    await fs.rm(dir, { recursive: true, force: true });
    await new Promise<void>((resolve) => mock.close(() => resolve()));
    return { received, messages };
  } catch (error) {
    context.db.close();
    await fs.rm(dir, { recursive: true, force: true });
    await new Promise<void>((resolve) => mock.close(() => resolve()));
    throw error;
  }
}

it("空正文时加长输出额度重试一次，第二次有内容就正常落库", async () => {
  const { received, messages } = await runTurn((index) =>
    index === 0
      // 第一次：额度全花在思考上，正文空串
      ? { message: { content: "", reasoning_content: "想了很多…" }, finishReason: "length" }
      : { message: { content: "<!DOCTYPE html><html><body>动画</body></html>" }, finishReason: "stop" });
  // 第二次必须带着加长后的额度
  expect(received.map((body) => body.max_tokens)).toEqual([16384, 32768]);
  const last = messages.at(-1);
  expect(last?.role).toBe("assistant");
  expect(last?.status).toBe("ok");
  expect(last?.content).toContain("<!DOCTYPE html>");
  // 不该再出现「模型没有返回内容」
  expect(messages.some((message) => message.content?.includes("模型没有返回内容"))).toBe(false);
}, 20000);

it("加长额度后仍是空正文，只重试一次并如实说明原因", async () => {
  const { received, messages } = await runTurn(() =>
    ({ message: { content: "", reasoning_content: "还是想不完…" }, finishReason: "length" }));
  // 只重试一次，不会拿空响应无限重试
  expect(received).toHaveLength(2);
  expect(received.map((body) => body.max_tokens)).toEqual([16384, 32768]);
  const assistant = messages.find((message) => message.role === "assistant");
  expect(assistant?.status).toBe("error");
  expect(assistant?.content).toContain("模型没有返回内容");
  // 系统提示要说清是输出上限，而不是让用户以为是别的问题
  const notice = messages.find((message) => message.role === "system");
  expect(notice?.content).toContain("输出上限");
}, 20000);

function mockTurn(abort = false) {
  const controller = new AbortController();
  const callBrainRaw = vi.fn<BrainRunner["callBrainRaw"]>(async () => {
    if (abort) controller.abort();
    return {
      content: "  ", reasoning: "", toolCalls: [], finishReason: "length", truncated: true,
      durationMs: 1, usedFallback: false,
      usage: { complete: true, promptTokens: 300, completionTokens: 700, reasoningTokens: 700 },
    };
  });
  const budget = createNativeTurnBudget({ db: {} as AppDatabase, broadcast: vi.fn(),
    brain: { callBrainRaw, degradeVision: vi.fn() } },
    { id: "chat", chatTokenLimit: 24_000 } as Conversation, controller, null);
  return { callBrainRaw, budget };
}

it("空正文扩额受剩余 token 约束，多次调用共享本轮重试次数", async () => {
  const { callBrainRaw, budget } = mockTurn();
  await budget.call([], { plain: true });
  await budget.call([], { plain: true });
  expect(callBrainRaw.mock.calls.map(call => call[4]?.maxTokens)).toEqual([undefined, 23_000, undefined]);
});

it("显式额度或取消时不追加空正文请求", async () => {
  const explicit = mockTurn();
  await explicit.budget.call([], { maxTokens: 512 });
  expect(explicit.callBrainRaw).toHaveBeenCalledTimes(1);
  const cancelled = mockTurn(true);
  await expect(cancelled.budget.call([], {})).rejects.toMatchObject({ name: "AbortError" });
  expect(cancelled.callBrainRaw).toHaveBeenCalledTimes(1);
});
