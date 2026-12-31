/**
 * Agent 的默认渠道 / 默认策略读取。
 *
 * 从 app.ts 抽出来是因为无限画布线程也要用同一套默认值；放在 app.ts 里会让
 * board 服务反过来 import app，形成环。
 */
import type { AppDatabase } from "./db.js";
import { AppError } from "./tasks.js";
import { isChatAdapter } from "../shared/types.js";
import { IMAGE_CONFIRM_POLICIES, VIDEO_CONFIRM_POLICIES, type ImageConfirmPolicy, type VideoConfirmPolicy } from "../shared/agent-types.js";
import { buildCapabilityAliases } from "./capabilities.js";

export interface AgentDefaults {
  videoConfirmPolicy: VideoConfirmPolicy;
  imageConfirmPolicy: ImageConfirmPolicy;
  visionEnabled: boolean;
  defaultImageAlias: string;
  defaultVideoAlias: string;
  defaultMusicAlias: string;
  defaultSpeechAlias: string;
  defaultAudioAlias: string;
}

/**
 * 旧版只有一个 `agentDefaultAudioAlias`，音乐和语音共用一个值。
 * 新装或已迁移的配置读到空的新键时，把旧值按实际适配器归到对应的一类，
 * 避免升级后用户的默认模型「看起来丢了」。
 */
function legacyAudioDefault(db: AppDatabase, adapterType: "suno-music" | "gemini-tts") {
  const legacy = db.getSetting("agentDefaultAudioAlias") ?? "";
  if (!legacy) return "";
  const entry = buildCapabilityAliases(db.listChannels()).find((alias) => alias.alias === legacy);
  return entry?.adapterType === adapterType ? legacy : "";
}

const defaultKeys = {
  image: "agentDefaultImageAlias", video: "agentDefaultVideoAlias",
  music: "agentDefaultMusicAlias", speech: "agentDefaultSpeechAlias",
};
type Group = keyof typeof defaultKeys;
type Binding = { alias: string; channelId: string; model: string };
function candidates(db: AppDatabase, group: Group) {
  return buildCapabilityAliases(db.listChannels()).filter(a =>
    group === "music" ? a.adapterType === "suno-music" : group === "speech" ? a.adapterType === "gemini-tts" : a.kind === group);
}

// 保留老版本的别名键。新键按渠道和原始型号绑定，列表排序变化只影响显示别名。
function bind(db: AppDatabase, group: Group, alias: string) {
  const hits = alias ? candidates(db, group).filter(a => a.alias === alias) : [];
  const hit = hits.length === 1 ? hits[0] : undefined;
  db.setSetting(defaultKeys[group] + "Target", alias ? JSON.stringify({
    alias, channelId: hit?.channelId ?? "", model: hit?.model ?? "",
  }) : "");
}

export function saveGenerationDefault(db: AppDatabase, group: Group, alias: string) {
  bind(db, group, alias);
  db.setSetting(defaultKeys[group], alias);
}

function rawDefault(db: AppDatabase, group: Group) {
  return db.getSetting(defaultKeys[group]) ?? (group === "music" ? legacyAudioDefault(db, "suno-music")
    : group === "speech" ? legacyAudioDefault(db, "gemini-tts") : "");
}

// 在渠道变更前迁移已有配置，避免停用渠道后才把旧序号绑定到新渠道。
export function migrateGenerationDefaults(db: AppDatabase) {
  for (const group of Object.keys(defaultKeys) as Group[]) {
    const alias = rawDefault(db, group);
    if (alias && !db.getSetting(defaultKeys[group] + "Target")) bind(db, group, alias);
  }
}

function currentDefault(db: AppDatabase, group: Group) {
  const raw = db.getSetting(defaultKeys[group] + "Target");
  if (!raw) return rawDefault(db, group);
  try {
    const target = JSON.parse(raw) as Binding;
    if (!target.channelId && !candidates(db, group).some(a => a.alias === target.alias)) return target.alias;
    const hit = candidates(db, group).find(a => a.channelId === target.channelId && a.model === target.model);
    return hit?.alias ?? "（默认模型已失效，请重新选择）";
  } catch {
    return "（默认模型配置异常，请重新选择）";
  }
}

/** 新建会话时的 Agent 默认值，存在 settings 表里，用户可在设置页改 */
export function readAgentDefaults(db: AppDatabase): AgentDefaults {
  const policy = db.getSetting("agentVideoConfirmPolicy");
  const imagePolicy = db.getSetting("agentImageConfirmPolicy");
  return {
    // 默认「自动续跑时才问」：用户明确开口要视频时不拦，链条自己往前跑时才拦一下（§13.2）
    videoConfirmPolicy: (VIDEO_CONFIRM_POLICIES as readonly string[]).includes(policy ?? "")
      ? (policy as VideoConfirmPolicy) : "auto_only",
    imageConfirmPolicy: (IMAGE_CONFIRM_POLICIES as readonly string[]).includes(imagePolicy ?? "")
      ? (imagePolicy as ImageConfirmPolicy) : "batch_only",
    visionEnabled: db.getSetting("agentVisionEnabled") !== "0",
    // 空串 = 没设，大脑不点名时退回类目第一个（问题 5）。alias 是否还有效不在这里判断
    defaultImageAlias: currentDefault(db, "image"),
    defaultVideoAlias: currentDefault(db, "video"),
    defaultMusicAlias: currentDefault(db, "music"),
    defaultSpeechAlias: currentDefault(db, "speech"),
    // 旧字段继续回传，老前端还能用；新前端不再读它
    defaultAudioAlias: db.getSetting("agentDefaultAudioAlias") ?? "",
  };
}

/**
 * 挑一个对话渠道当大脑。
 *
 * 用户没指定时取第一个启用的对话渠道——通常只配了一个，
 * 加个下拉反而多一步。一个都没有时直接报错，而不是等到第一次说话才失败。
 */
export function pickBrainChannel(db: AppDatabase, channelId?: string, model?: string): { channelId: string; model: string } {
  const brains = db.listChannels().filter((channel) => channel.enabled && isChatAdapter(channel.adapterType));
  if (!brains.length) {
    throw new AppError("BRAIN_UNAVAILABLE", "还没有配置对话模型渠道，请先到「渠道配置」添加一个对话模型（大脑）", 400);
  }
  const channel = channelId ? brains.find((item) => item.id === channelId) : brains[0];
  if (!channel) throw new AppError("BRAIN_UNAVAILABLE", "指定的对话渠道不存在或未启用", 400);
  const resolved = model && channel.models.includes(model) ? model : channel.models[0];
  if (!resolved) throw new AppError("BRAIN_UNAVAILABLE", `渠道「${channel.name}」还没有配置任何模型`, 400);
  return { channelId: channel.id, model: resolved };
}

export function generationDefaults(db: AppDatabase) {
  const defaults = readAgentDefaults(db);
  return { image: defaults.defaultImageAlias || undefined, video: defaults.defaultVideoAlias || undefined,
    music: defaults.defaultMusicAlias || undefined, speech: defaults.defaultSpeechAlias || undefined };
}
