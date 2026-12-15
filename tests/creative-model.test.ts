import { referenceMediaLimits, videoModeSpec, videoModesFor } from "../src/shared/video-modes";
import { modelMcp } from "../src/server/model-mcp";
import { VIDEO_ADAPTER_TYPES } from "../src/shared/kinds";
import { modelQueries } from "../src/server/chat-tools/model-query";
import { ChatToolRegistry } from "../src/server/chat-tools/registry";
import type { AppDatabase } from "../src/server/db";
import { it, expect } from "vitest";
import { creativeModel } from "../src/shared/creative-model";
import { seedanceLimits } from "../src/shared/seedance-capabilities";
import { initialToolGroups } from "../src/server/chat-tools/capability-search";
import { acceptInstructions, offerInstruction, takeInstructions } from "../src/server/turn-instructions";

it("模型查询使用工作台素材限制和参数", () => {
  for (const model of ["sd-2.5", "sd-2.0-fast"]) {
    expect(creativeModel("seedance-video", model)).toMatchObject({ mediaLimits: seedanceLimits(model) });
  }
  expect(creativeModel("seedream-image", "doubao-seedream-5-5")).toMatchObject({ defaults: { watermark: false } });
  expect(creativeModel("gemini-tts", "tts")).toMatchObject({ defaultVoice: "Kore" });
});

it("短指令预加载对应工具，闲聊不额外加载模型工具", () => {
  const groups = (text: string) => initialToolGroups({ text, hasAttachments: false, hasVideoAttachments: false, hasImages: false, hasDocuments: false });
  expect(groups("第二首换成女声")).toContain("audio");
  expect(groups("做成5秒，缓慢推近")).toContain("video");
  expect(groups("查一下模型参数")).toContain("models");
  expect(groups("你好")).toEqual(new Set(["core"]));
});

it("补充指令绑定当前执行轮，只消费一次", () => {
  const turn = new AbortController();
  expect(offerInstruction(turn, "尚未开始")).toBe(false);
  acceptInstructions(turn);
  expect(offerInstruction(turn, "换成竖屏")).toBe(true);
  expect(takeInstructions(new AbortController())).toEqual([]);
  expect(takeInstructions(turn)).toEqual(["换成竖屏"]);
  expect(takeInstructions(turn)).toEqual([]);
  turn.abort();
  expect(offerInstruction(turn, "已停止")).toBe(false);
});

it("查询只返回已启用的模型和参数，不暴露渠道配置", async () => {
  const channel = { id: "private-id", name: "private-name", enabled: true, adapterType: "seedance-video",
    models: ["sd-2.5"], apiKey: "private-key", baseUrl: "https://private-host" };
  const db = { listChannels: () => [channel, { ...channel, enabled: false, models: ["hidden-model"] }] } as unknown as AppDatabase;
  const registry = new ChatToolRegistry();
  for (const tool of modelQueries(db, registry)) registry.register(tool);
  const catalog = await registry.get("model_search")!.run("{}");
  expect(catalog.ok).toBe(true);
  const models = JSON.parse(catalog.agentContext!);
  expect(models).toHaveLength(1);
  const detail = await registry.get("model_inspect")!.run(JSON.stringify({ query: models[0].alias }));
  expect(JSON.parse(detail.agentContext!).workbench.mediaLimits.maxImages).toBe(30);
  expect(JSON.stringify([detail,catalog])).not.toMatch(/private-|hidden-model/);
});

it("Suno 只使用 v6，各模式保留独立参数", () => {
  expect(creativeModel("suno-music", "suno")).toMatchObject({
    defaultVersion: "chirp-hawk", byMode: { cover: { clipCount: 1 }, mashup: { clipCount: 2 } },
  });
  expect(creativeModel("suno-music", "suno_damobi_music")).toMatchObject({
    byMode: { sound: { versions: ["chirp-hawk"] }, custom: { targetDurations: [45, 60], styleControls: true } },
    parameters: { musicStyleWeight: { minimum: 0, maximum: 1 } },
  });
});

it("所有视频渠道区分模式、上传配置和本地素材上限", () => {
  for (const adapter of VIDEO_ADAPTER_TYPES) {
    const detail = creativeModel(adapter, "sd-2.5", false);
    expect(detail.modes).toEqual(expect.arrayContaining([expect.objectContaining({ localMedia: expect.objectContaining({ videos: 0 }) })]));
    expect(detail.parameters).not.toHaveProperty("rawParameters");
  }
  expect(creativeModel("wan-video", "wan3.0-video", false)).not.toMatchObject({ studioModes: expect.arrayContaining(["video-edit"]) });
  expect(creativeModel("wan-video", "wan3.0-video", true)).toMatchObject({ studioModes: expect.arrayContaining(["video-edit"]) });
});

it("查询按图像模型裁剪高级参数", () => {
  const gpt = creativeModel("openai-images", "gpt-image-2.6-flare-c");
  expect(gpt.parameters).toHaveProperty("complexity");
  expect(creativeModel("seedance-video", "sd-2.0-fast")).toMatchObject({ capabilities: { maxReferenceImages: 9 }, parameters: { seedanceVideoMedia: { maxItems: 15 } } });
  expect(gpt.parameters).not.toHaveProperty("seedreamOptions");
  expect(creativeModel("gemini-content", "basic").parameters).not.toHaveProperty("bananaOptions");
  expect(creativeModel("seedream-image", "doubao-seedream-5-5")).toMatchObject({ layerRules: { supportsFastOptimization: false } });
});

it("只读 MCP 与对话共用同一查询，不允许生成", async () => {
  const db = { listChannels: () => [{ enabled: true, adapterType: "gemini-tts", models: ["tts"], id: "secret-id", name: "secret-name" }] } as unknown as AppDatabase;
  const handle = modelMcp(db);
  const call = async (name: string, query = "") => JSON.parse(JSON.stringify(await handle(JSON.stringify({
    jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { query } },
  }))));
  const search = await call("model_search");
  expect(JSON.stringify(search)).not.toContain("secret");
  const [item] = JSON.parse(search.result.content[0].text);
  const inspect = await call("model_inspect", item.alias);
  expect(JSON.parse(inspect.result.content[0].text).workbench).toEqual(creativeModel("gemini-tts", "tts"));
  expect((await call("generate_image")).error.code).toBe(-32602);
});

it("超过 40 个模型可以翻页查询", async () => {
  const db = { listChannels: () => [{ enabled: true, adapterType: "openai-images",
    models: Array.from({ length: 43 }, (_, i) => "image-" + i), id: "channel", name: "name" }] } as unknown as AppDatabase;
  const search = modelQueries(db)[0]!;
  const first = await search.run("{}");
  const second = await search.run('{"offset":40}');
  expect(JSON.parse(first.agentContext!)).toHaveLength(40);
  expect(JSON.parse(second.agentContext!)).toHaveLength(3);
});

it("万相 3.0 的工作台和参考模式共用五段上限，编辑和旧版仍单段", () => {
  const limits = (model: string, mode: string) => referenceMediaLimits("wan-video", model,
    mode === "prompt" ? videoModesFor("wan-video", model).find(m => m.id === "prompt")! : videoModeSpec("wan-video", model, mode));
  for (const model of ["wan3.0-video", "wan3.0-video-prime"]) {
    for (const mode of ["prompt", "reference"]) expect(limits(model, mode)).toMatchObject({ videos: 5, maxVideoSeconds: 15 });
    for (const mode of ["video-edit", "video-extend"]) expect(limits(model, mode).videos).toBe(1);
  }
  expect(limits("wan2.5-i2v", "reference").videos).toBe(1);
});
