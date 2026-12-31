import { expect, it, vi } from "vitest";
import { generateImageSchema, editImageSchema } from "../src/server/agent-tools";
import { generateImage } from "../src/server/agent-tools/image";
import { prepareNativeImage } from "../src/server/chat-tools/native-image";
import { buildCapabilityAliases } from "../src/server/capabilities";
import { handleTaskEvent } from "../src/server/agent-task-events";
import type { ToolContext } from "../src/server/agent-tools/shared";

it.each([
  { adapterType: "openai-image", model: "gpt-image-2.6", settings: { quality: "max", complexity: "high" } },
  { adapterType: "seedream-image", model: "doubao-seedream-5-5", settings: { seedreamOptions: { outputFormat: "png", background: "transparent" } } },
])("$model 生图和改图参数保留，任务完成后按产出顺序回填全部图片", async ({ adapterType, model, settings }) => {
  const args = { prompt: "猫", ...settings };
  expect(editImageSchema.parse(args)).toMatchObject(settings);
  const assets = ["b", "a", "c"].map(id => ({ id, mimeType: "image/png" }));
  const create = vi.fn(async () => ({ id: "task", status: "running" }));
  const ctx = {
    aliases: [{ kind: "image", model, alias: model, channelId: "channel", adapterType }],
    defaultAliases: {}, conversation: { id: "chat" }, turnAttachmentIds: [], emit: vi.fn(),
    db: { getChannel: () => ({ adapterType }), canvasImages: () => [] },
    runner: { create, waitFor: async () => ({ id: "task", status: "succeeded", model, assets }) },
  } as unknown as ToolContext;
  const { result } = await generateImage(ctx, generateImageSchema.parse(args), false);
  expect(create.mock.calls[0]?.at(0)).toMatchObject(settings);
  expect(result).toMatchObject({ ok: true, taskId: "task", assetId: "b", assetIds: ["b", "a", "c"] });
});

vi.mock("../src/server/vision", () => ({
  prepareImageBytes: async () => ({ bytes: Buffer.from("mock"), mimeType: "image/png", fileName: "ref.png" }),
  REFERENCE_PROFILE: {},
}));

function bananaChat(text = "用banana3画拆分", model = "gemini-nano-banana-3", outputs = 1) {
  const channel = { id: "channel", enabled: true, adapterType: "gemini-content", models: ["gemini-2.5-flash-image", model] };
  const db = {
    getChannel: () => channel, listChannels: () => [channel], lastUserText: () => text, canvasImages: () => [],
    listConversationAssets: () => [{ asset: { id: "ref1", mimeType: "image/png" } }],
  } as unknown as ToolContext["db"];
  const create = vi.fn(async (_input: unknown) => ({ id: "task", status: "running" }));
  const assets = Array.from({ length: outputs }, (_, i) => ({ id: `out${i}`, mimeType: "image/png" }));
  const task = { id: "task", channelId: channel.id, status: "succeeded", model, assets };
  const ctx = {
    aliases: buildCapabilityAliases(db.listChannels()), db, defaultAliases: {}, conversation: { id: "chat" },
    turnAttachmentIds: [], emit: vi.fn(), runner: { create, waitFor: async () => task },
  } as unknown as ToolContext;
  const prepare = (args: object, tool: "edit_image" | "generate_image" = "edit_image", refs = ["ref1"]) =>
    prepareNativeImage(db, ctx.conversation, tool, JSON.stringify({ modelHint: "banana3", prompt: "重绘", ...args }), refs);
  return { ctx, create, prepare, task };
}

it.each(["gemini-nano-banana-3", "gemini-nano-banana-3-c"])("%s 原生改图和 legacy 生图从原话识别拆分，保留 8K 和搜索，单张不报多图成功", async model => {
  const variant = model.endsWith("-c") ? "banana3-c" : "banana3";
  const { ctx, create, prepare } = bananaChat("用" + variant + "画拆分", model);
  const args = { prompt: "重绘", imageSize: "8K", modelHint: variant, imageRefs: ["ref1"], bananaOptions: { googleSearch: true } };
  const expected = { imageSize: "8K", bananaOptions: { layers: "split", googleSearch: true } };
  const native = prepare(args);
  expect(native.args).toMatchObject(expected);
  expect(native.preview?.message).toContain("独立图片");
  expect(ctx.aliases[1]?.traits).toContain("8K");
  expect(ctx.aliases[0]?.traits).not.toContain("8K");
  const { result } = await generateImage(ctx, generateImageSchema.parse(args), false);
  expect(create.mock.calls[0]?.[0]).toMatchObject(expected);
  expect(result.summary).toContain("仅返回 1 张");
  expect(result.data?.count).toBe(1);
});

it("分层 SVG 不等于普通 SVG，校验参考图、次数和分辨率", async () => {
  const { prepare, ctx, create } = bananaChat("转为分层 SVG", undefined, 2);
  expect(prepare({ imageSize: "2K" }, "generate_image").args?.bananaOptions).toEqual({ layers: "svg" });
  expect(prepare({ imageSize: "8K" }).error).toContain("2K");
  expect(prepare({}, "generate_image", []).error).toContain("参考图");
  expect(prepare({ count: 2 }, "generate_image").error).toContain("一次");
  const { result } = await generateImage(ctx, editImageSchema.parse({ prompt: "拆分", modelHint: "banana3", imageRefs: ["ref1"], bananaOptions: { layers: "split" } }), true);
  expect(create.mock.calls[0]?.[0]).toMatchObject({ bananaOptions: { layers: "split" } });
  expect(result.assetIds).toEqual(["out0", "out1"]);
  expect(result.summary).not.toContain("仅返回");
});

it("普通 Gemini 不透传 Banana 参数或接受 8K；不把示意图和否定指令当拆层", async () => {
  const { ctx, create, prepare } = bananaChat("画拆分示意图");
  const args = { modelHint: ctx.aliases[0]!.alias, prompt: "拆分", bananaOptions: { layers: "split" } };
  expect(prepare(args).args?.bananaOptions).toBeUndefined();
  expect(prepare({ ...args, imageSize: "8K" }).error).toContain("8K");
  await generateImage(ctx, generateImageSchema.parse(args), false);
  expect(create.mock.calls[0]?.[0]).not.toHaveProperty("bananaOptions");
  for (const text of ["画拆分示意图", "不要拆分", "画分层蛋糕", "生成 SVG 图标"]) {
    expect(bananaChat(text).prepare({}).args).not.toHaveProperty("bananaOptions");
  }
});

it("原生后台任务收口按实际产物报告单张", async () => {
  const { ctx, prepare, task } = bananaChat();
  const { result } = await generateImage({ ...ctx, backgroundMedia: true }, editImageSchema.parse(prepare({}).args), true);
  const pending = { taskId: task.id, toolResult: { ...result, data: { ...result.data, agentOperationId: "op" } } };
  const finishNativeTask = vi.fn();
  const db = { ...ctx.db, getTaskRow: () => null, findConversationByTask: () => ctx.conversation,
    listPendingMessages: () => [pending], getMessage: () => ({ conversationId: "chat", id: "op" }),
    getNativeMediaConfirmation: () => ({ target: { kind: "image" } }) };
  handleTaskEvent({ db, finishNativeTask } as unknown as Parameters<typeof handleTaskEvent>[0], { task } as Parameters<typeof handleTaskEvent>[1]);
  expect(finishNativeTask.mock.calls[0]?.[3]).toMatchObject({ summary: expect.stringContaining("仅返回 1 张"), assetIds: ["out0"] });
});

it("用户点名 Banana 3 时，遗漏时按原话解析，冲突时拒绝向其他渠道提交", async () => {
  const { ctx, create, prepare } = bananaChat("请用banana3画花");
  expect(prepare({ modelHint: undefined }).args?.modelHint).toBe(ctx.aliases[1]!.alias);
  const args = { prompt: "花", modelHint: ctx.aliases[0]!.alias };
  expect(prepare(args).error).toContain("未提交");
  await generateImage(ctx, generateImageSchema.parse(args), false);
  expect(create).not.toHaveBeenCalled();
});
