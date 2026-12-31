/**
 * 生成前的确认闸门：该不该问、卡片上显示什么、确认后的参数怎么合并。
 *
 * 这里不碰 SSE，也不执行工具；`agent.ts` 只负责决定何时调用。
 */
import type { AppDatabase } from "./db.js";
import { buildCapabilityAliases, resolveChatModel } from "./capabilities.js";
import { supportsVideoReferenceImageUpload } from "../shared/video-reference-image-policy.js";
import type { VideoSelection } from "./agent-tools.js";
import { asBool, asNumber, asString } from "./agent-plan.js";
import type {
  AgentToolName,
  ConfirmPreview,
  ConfirmVideoInput,
  Conversation,
  PlannedCall,
  VideoConfirmPolicy,
} from "../shared/agent-types.js";

/**
 * 视频和音乐确认闸门（§13.1）。
 *
 * `isContinuation` 的含义是「这次生成是链条上的后续步骤」：同一条用户消息里
 * 先画了图再生成视频（round > 0），或者视频/音乐是自动续跑触发的。
 * 所以「一句话先生图再生视频」会问，「直接说生成个视频」不会问。
 */
export function shouldConfirm(tool: AgentToolName, isContinuation: boolean, policy: VideoConfirmPolicy): boolean {
  if (tool !== "generate_video" && tool !== "generate_music") return false;
  if (policy === "always") return true;
  if (policy === "never") return false;
  return isContinuation;
}

/**
 * 用户在确认卡片上能调的旋钮。
 *
 * 刻意不含 `alias` / `model`：模型是大脑按用户那句话选的，卡片上那行是**结果展示**。
 */
const CONFIRM_OVERRIDABLE_ARGS = ["prompt", "duration", "resolution", "audio", "promptExtend"] as const;

export function mergeConfirmArgs(
  tool: AgentToolName | null,
  stored: Record<string, unknown>,
  override: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!override || tool !== "generate_video") return stored;
  const merged = { ...stored };
  for (const key of CONFIRM_OVERRIDABLE_ARGS) {
    const value = override[key];
    if (value === undefined || value === null) continue;
    if (typeof value === "string" && !value.trim()) continue;
    merged[key] = value;
  }
  return merged;
}

/**
 * 确认时把卡片上显示的素材写回参数。
 *
 * 新卡片有 `videoInputs`，直接照抄；升级前的卡片只有 `referenceAssetId`，
 * 按「画布主图当首帧」补成 `imageRefs`，不要让老卡片点不下去。
 */
export function withConfirmedVideoSelection(
  args: Record<string, unknown>,
  preview: ConfirmPreview | null,
): Record<string, unknown> {
  if (!preview || (preview.reason !== "video_policy" && !preview.videoUploadTarget)) return args;
  const hasRefs = Array.isArray(args.imageRefs) && args.imageRefs.length > 0;
  if (preview.videoInputs?.length) {
    const videos = preview.videoInputs.filter((item) => item.role === "reference_video");
    const audios = preview.videoInputs.filter((item) => item.role === "reference_audio");
    if (videos.length || audios.length) {
      return {
        ...args,
        mode: "reference",
        imageRefs: preview.videoInputs.filter((item) => item.role !== "reference_video" && item.role !== "reference_audio").map((item) => item.assetId),
        videoRefs: videos.map((item) => item.assetId),
        ...(audios.length ? { audioRefs: audios.map((item) => item.assetId) } : {}),
      };
    }
    if (hasRefs) return args;
    return {
      ...args,
      imageRefs: preview.videoInputs.map((item) => item.assetId),
      ...(preview.mode ? { mode: preview.mode } : {}),
    };
  }
  if (!preview.referenceAssetId || hasRefs) return args;
  return {
    ...args,
    imageRefs: [preview.referenceAssetId],
    ...(preview.adapterType === "grok-video" ? { mode: "reference" } : {}),
  };
}

export function buildConfirmPreview(
  db: AppDatabase,
  conversation: Conversation,
  calls: PlannedCall[],
  reason: ConfirmPreview["reason"],
  selection: VideoSelection | undefined,
  consistency: "character" | "style" | undefined,
  defaultAliases: { image?: string; video?: string; music?: string; speech?: string },
): ConfirmPreview {
  const aliases = buildCapabilityAliases(db.listChannels());
  const first = calls[0]!;
  const args = first.args;
  const isVideo = first.tool === "generate_video";
  const isMusic = first.tool === "generate_music";
  const userText = db.lastUserText?.(conversation.id);
  const generationTargets = calls.map(call => {
    const group = call.tool === "generate_video" ? "video" : call.tool === "generate_music" ? "music"
      : call.tool === "generate_speech" ? "speech" : "image";
    const candidates = group === "speech" ? aliases.filter(a => a.adapterType === "gemini-tts")
      : group === "music" ? aliases.filter(a => a.adapterType === "suno-music") : aliases;
    const hit = resolveChatModel(candidates, asString(call.args.modelHint),
      group === "speech" || group === "music" ? "audio" : group, defaultAliases[group], userText);
    const channel = hit && db.getChannel(hit.channelId);
    return hit && channel ? { channelId: hit.channelId, model: hit.model, alias: hit.alias, channelVersion: channel.updatedAt } : null;
  });
  const aliasResolution = generationTargets[0];
  const channel = aliasResolution ? db.getChannel(aliasResolution.channelId) : null;
  const canvasImages = db.canvasImages(conversation);
  // 视频卡片按实际提交的素材渲染。
  const videoInputs: ConfirmVideoInput[] | undefined = isVideo && selection
    ? [
      ...selection.assets.map((asset, index) => ({ assetId: asset.id, role: selection.roles[index]! })),
      ...(selection.videos ?? []).map((asset) => ({
        assetId: asset.id, role: "reference_video" as const, fileName: asset.title || asset.fileName,
        ...(asset.duration != null ? { duration: asset.duration } : {}),
      })),
      ...(selection.audios ?? []).map((asset) => ({
        assetId: asset.id, role: "reference_audio" as const, fileName: asset.title || asset.fileName,
        ...(asset.duration != null ? { duration: asset.duration } : {}),
      })),
    ]
    : undefined;
  const imageUsesCanvas = !isVideo && !isMusic && Boolean(canvasImages[0]) && args.fromScratch !== true;
  const mode = isVideo && selection ? selection.mode : asString(args.mode);
  return {
    reason, generationTargets,
    prompt: asString(args.prompt) ?? "",
    model: aliasResolution?.model
      ?? (isVideo ? "（还没有配置视频渠道）" : isMusic ? "（还没有配置音乐渠道）" : "（还没有配置生图渠道）"),
    channelName: channel?.name ?? "",
    ...(channel ? { adapterType: channel.adapterType } : {}),
    ...(mode ? { mode } : {}),
    ...(asNumber(args.duration) !== undefined ? { duration: asNumber(args.duration) } : {}),
    ...(asString(args.resolution) ? { resolution: asString(args.resolution) } : {}),
    ...(channel?.adapterType !== "minimax-video" && asBool(args.audio) !== undefined ? { audio: asBool(args.audio) } : {}),
    ...(asBool(args.promptExtend) !== undefined ? { promptExtend: asBool(args.promptExtend) } : {}),
    ...(isMusic ? (() => {
      const known = ["inspiration", "custom", "cover", "mashup", "sound", "playlist", "sample"] as const;
      const rawMode = asString(args.mode)?.toLowerCase();
      const musicMode = (known as readonly string[]).includes(rawMode ?? "")
        ? rawMode as typeof known[number]
        : asString(args.tags) || asString(args.title) ? "custom" : "inspiration";
      const sourceRefs = Array.isArray(args.sourceAssetRefs)
        ? args.sourceAssetRefs.filter((ref): ref is string => typeof ref === "string")
        : undefined;
      return {
        musicMode,
        ...(asString(args.title) ? { musicTitle: asString(args.title) } : {}),
        ...(asString(args.tags) ? { musicTags: asString(args.tags) } : {}),
        ...(asBool(args.instrumental) !== undefined ? { musicInstrumental: asBool(args.instrumental) } : {}),
        ...(sourceRefs?.length ? { musicSourceAssetRefs: sourceRefs } : {}),
        ...(asNumber(args.tempo) !== undefined ? { musicTempo: asNumber(args.tempo) } : {}),
        ...(asString(args.key) ? { musicKey: asString(args.key) } : {}),
        ...(asBool(args.loop) !== undefined ? { musicLoop: asBool(args.loop) } : {}),
        ...(asNumber(args.targetDuration) !== undefined ? { musicTargetDuration: asNumber(args.targetDuration) } : {}),
        ...(asNumber(args.styleWeight) !== undefined ? { musicStyleWeight: asNumber(args.styleWeight) } : {}),
        ...(asNumber(args.weirdness) !== undefined ? { musicWeirdness: asNumber(args.weirdness) } : {}),
      };
    })() : {}),
    ...(videoInputs !== undefined ? { videoInputs } : {}),
    ...(channel && selection?.videos?.length ? { videoUploadTarget: { channelId: channel.id, channelVersion: channel.updatedAt } } : {}),
    ...(channel && aliasResolution && selection?.assets.length
      && (channel.adapterType !== "minimax-video" || selection.mode === "reference")
      && supportsVideoReferenceImageUpload(channel, aliasResolution.model) ? { videoImageUploadPossible: true } : {}),
    ...(videoInputs?.length
      ? { referenceAssetId: videoInputs[0]!.assetId, referenceCount: videoInputs.length }
      : imageUsesCanvas
        ? { referenceAssetId: canvasImages[0]!.id, ...(canvasImages.length > 1 ? { referenceCount: canvasImages.length } : {}) }
        : {}),
    ...(calls.length > 1 ? { count: calls.length } : {}),
    ...(calls.length > 1 && consistency ? { consistency } : {}),
    message: reason === "session_limit"
      ? calls.length > 1
        ? consistency
          ? `这个会话已经提交过 ${conversation.taskCount} 个生成任务了，这次要生成 ${calls.length} 张图：先生成第 1 张基准图，再以它为准并行生成其余 ${calls.length - 1} 张（共 ${calls.length} 笔费用）。确认继续吗？`
          : `这个会话已经提交过 ${conversation.taskCount} 个生成任务了，这次要一次提交 ${calls.length} 个任务并行跑（就是 ${calls.length} 笔费用）。确认继续吗？`
        : `这个会话已经提交过 ${conversation.taskCount} 个生成任务了，确认继续吗？`
      : isMusic
        ? "这次生成会产生费用，通常返回 2 个成品。请确认参数。"
        : "接下来要生成视频：耗时几分钟，也会产生费用。确认一下参数：",
  };
}
