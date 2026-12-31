import { generationDefaults, migrateGenerationDefaults, saveGenerationDefault } from "../src/server/agent-settings.js";
import { AgentConfirmationService } from "../src/server/agent-confirmation.js";
import { buildConfirmPreview } from "../src/server/agent-confirm.js";
import type { AppDatabase } from "../src/server/db.js";
import type { Conversation } from "../src/shared/agent-types.js";
import { expect, it } from "vitest";
import { resolveChatModel, resolveGenerationAlias, type CapabilityAlias } from "../src/server/capabilities.js";

const videos: CapabilityAlias[] = ["sd-2.5", "sd-2.0"].map((model, i) => ({
  model, alias: model.replace("sd", "seedance"), kind: "video", channelId: String(i),
  adapterType: "seedance-video", traits: "", channelName: "local",
}));

it("明确版本号不能被模糊匹配或默认值替代", () => {
  for (const hint of ["seedance-9", "sd-2", "seedance", "sd-2.5-fast"]) {
    expect(resolveGenerationAlias(videos, hint, "video", "seedance-2.5")).toBeNull();
  }
  expect(resolveChatModel(videos, undefined, "video", "seedance-2.5", "用 sd-2.0 做视频")?.model).toBe("sd-2.0");
  expect(resolveChatModel(videos, "seedance-2.5", "video", undefined, "用 sd-2.0 做视频")).toBeNull();
  expect(resolveChatModel(videos, undefined, "video", undefined, "用 chosen.mp4 做参考")?.model).toBe("sd-2.5");
});

it("多个渠道同型号需明确别名，MCP 无默认时不猜测", () => {
  const duplicates = [1,2].map(i => ({ ...videos[0]!, alias: "seedance-2.5-" + i, channelId: String(i) }));
  expect(resolveGenerationAlias(duplicates, "sd-2.5", "video")).toBeNull();
  expect(resolveGenerationAlias(duplicates, "seedance-2.5-2", "video")?.channelId).toBe("2");
  expect(resolveGenerationAlias(videos, undefined, "video", undefined, true)).toBeNull();
  expect(resolveGenerationAlias(videos, undefined, "video", "seedance-2.0", true)?.model).toBe("sd-2.0");
});

const images: CapabilityAlias[] = ["gemini-nano-banana-3", "gemini-nano-banana-3-c", "gpt-image-2"].map((model,i) => ({
  model, alias: ["gemini-3", "gemini-3-c", "gpt-image-2"][i]!, kind: "image", channelId: String(i),
  adapterType: i === 2 ? "openai-images" : "gemini-content", traits: "", channelName: "local",
}));

it.each([["请用 Banana 3 画花",0],["画一张图，用 Banana 3-c",1],["用 GPT Image 2 画花",2]] as const)(
  "按完整名称解析 %s", (text, index) => {
    expect(resolveChatModel(images, undefined, "image", images[2]!.alias, text)?.model).toBe(images[index]!.model);
  });

it("普通版不能回退到 -c，明确版本不可截断成家族", () => {
  expect(resolveGenerationAlias([images[1]!], "banana3", "image")).toBeNull();
  expect(resolveChatModel([images[1]!], undefined, "image", undefined, "用 Banana 3 画花")).toBeNull();
  expect(resolveChatModel([videos[0]!], "sd-2.5", "video", undefined, "用 Seedance 2.0 做短片")).toBeNull();
});

it("跨模态指令互不干扰，默认值优先于 Agent 自选", () => {
  const text = "用 GPT Image 2 画首帧，再用 Seedance 2.5 做视频";
  const all = [...images, ...videos];
  expect(resolveChatModel(all, undefined, "image", "gemini-3", text)?.model).toBe("gpt-image-2");
  expect(resolveChatModel(all, undefined, "video", "sd-2.0", text)?.model).toBe("sd-2.5");
  expect(resolveChatModel(all, "gemini-3-c", "image", "gemini-3", "画猫")?.alias).toBe("gemini-3");
  expect(resolveChatModel(all, "gemini-3-c", "image", "gemini-3", "画猫", true)?.alias).toBe("gemini-3-c");
});

function fixture() {
  const channels = ["A","B","C"].map(id => ({ id, name:id, enabled:true, updatedAt:"v1",
    models:["sd-2.5"], adapterType:"seedance-video" }));
  const settings = new Map<string,string>();
  const db = { getSetting: (key:string) => settings.get(key), setSetting: (k:string,v:string) => settings.set(k,v),
    listChannels: () => channels, getChannel: (id:string) => channels.find(c => c.id === id),
    canvasImages: () => [], getConversation: () => ({id:"chat"}), getNativeMediaConfirmation: () => null,
  } as unknown as AppDatabase;
  return { db, channels, settings };
}

it("旧别名迁移后跟随原渠道，停用时拒绝同序号替代，恢复后可复用", () => {
  const {db, channels, settings} = fixture();
  settings.set("agentDefaultVideoAlias","seedance-2.5-1");
  migrateGenerationDefaults(db);
  channels.reverse();
  expect(generationDefaults(db).video).toBe("seedance-2.5-3");
  channels[2]!.enabled = false;
  expect(generationDefaults(db).video).toContain("失效");
  channels[2]!.enabled = true;
  expect(generationDefaults(db).video).toBe("seedance-2.5-3");
  saveGenerationDefault(db,"video","seedance-2.5-2");
  expect(generationDefaults(db).video).toBe("seedance-2.5-2");
  saveGenerationDefault(db,"video","");
  expect(generationDefaults(db).video).toBeUndefined();
});

it("旧协议视频确认卡无附件时也保存目标，渠道变化时在提交前阻断", async () => {
  const {db, channels} = fixture();
  const call = { tool: "generate_video" as const, args: { prompt:"猫" } };
  const confirm = buildConfirmPreview(db,{id:"chat"} as Conversation,[call],"video_policy",undefined,undefined,{video:"seedance-2.5-2"});
  expect(confirm.generationTargets?.[0]).toMatchObject({channelId:"B",model:"sd-2.5",channelVersion:"v1"});
  Object.assign(db,{getMessage:()=>({conversationId:"chat",status:"pending",confirm,toolName:call.tool,plan:call})});
  channels[1]!.updatedAt = "v2";
  const service = new AgentConfirmationService({db,hasActiveTurn:()=>false} as unknown as ConstructorParameters<typeof AgentConfirmationService>[0]);
  await expect(service.resolveConfirmation("chat","card","approve")).rejects.toMatchObject({code:"CONFIRMATION_STALE"});
});

it("升级前的单张确认卡按显示的渠道恢复，重名时拒绝提交", async () => {
  const {db, channels} = fixture();
  let submitted: unknown;
  const confirm = {reason:"video_policy", model:"sd-2.5",channelName:"B"};
  Object.assign(db,{
    getMessage:()=>({conversationId:"chat",status:"pending",confirm,toolName:"generate_video",toolArgs:{prompt:"猫"}}),
    claimAgentConfirmation: (_message:unknown,_decision:string,args:unknown) => { submitted = args; return true; },
  });
  const service = new AgentConfirmationService({db,hasActiveTurn:()=>false,launchConfirmedTurn:()=>{}} as unknown as ConstructorParameters<typeof AgentConfirmationService>[0]);
  await service.resolveConfirmation("chat","card","approve");
  expect(submitted).toMatchObject({modelHint:"seedance-2.5-2"});
  channels[0]!.name = "B";
  await expect(service.resolveConfirmation("chat","card","approve")).rejects.toMatchObject({code:"CONFIRMATION_STALE"});
});
