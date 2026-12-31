import type {
  MinimaxVideoMode, KlingVideoMode, SeedanceVideoMode, WanVideoMode,
} from "./types.js";
import { VIDEO_ADAPTER_TYPES } from "./kinds.js";
import { MINIMAX_REFERENCE_LIMITS, KLING_MODE_CAPABILITIES, klingModesForModel, VIDEO_CAPABILITIES, type ConversationVideoMode, type VideoAdapter } from "./video-capabilities.js";
import { seedanceLimits, seedanceVersion } from "./seedance-capabilities.js";

/**
 * 视频工作台的「生成方式」真相。
 *
 * 放在 shared 是因为三处必须按同一份表说话：
 * 1. 前端只渲染这张表里列出的模式（按渠道 + 模型算），不再画点不动的按钮；
 * 2. 服务端在 `tasks.create` 用同一张表校验模式与素材，防止绕过界面直接提交；
 * 3. 适配器按表里的素材槽组装请求，界面和请求体不会再各写一套。
 *
 * 这里只描述「这家渠道真的能做什么」。上游没有编辑/延长时间线语义的渠道
 * （Seedance）就不列这些模式，而不是画一个灰按钮假装支持。
 *
 * 素材一律走本地上传：界面不再提供「粘贴公网地址」的输入框，模式表里也就
 * 没有 urlSlots。仍然接受 URL 的只剩服务端接口（Agent / 画布 / 脚本直连），
 * 那是接口能力，不是页面上的输入方式。
 */

/**
 * 界面上的「合并模式」。
 *
 * 上游的模式是按素材类型切开的（文生 / 参考 / 首帧 / 首尾帧），但对用户来说
 * 只有一件事：往框里放不放东西、放几张。所以界面上只留两个入口，
 * 提交前再按实际素材解析成具体模式：
 *
 * - `prompt`：没素材 = 文生视频；有参考图/视频/音频 = 参考生视频
 * - `frames`：1 张图 = 首帧生视频；2 张图 = 首尾帧生视频
 */
export type StudioComposeMode = "prompt" | "frames";

export type VideoStudioMode = WanVideoMode | SeedanceVideoMode | KlingVideoMode | StudioComposeMode;

const VIDEO_INPUT_FIELDS = {
  "wan-video": { mode: "wanVideoMode", media: "wanVideoMedia" },
  "seedance-video": { mode: "seedanceVideoMode", media: "seedanceVideoMedia" },
  "kling-video": { mode: "klingVideoMode", media: "klingVideoMedia" },
  "minimax-video": { mode: "minimaxVideoMode", media: "minimaxVideoMedia" },
} as const satisfies Record<Exclude<VideoAdapter, "grok-video" | "gemini-omni-video">, { mode: string; media: string }>;

export type VideoModeField = typeof VIDEO_INPUT_FIELDS[keyof typeof VIDEO_INPUT_FIELDS]["mode"];

export function videoUsesGenericImages(adapter: string | undefined): adapter is "grok-video" | "gemini-omni-video" {
  return adapter === "grok-video" || adapter === "gemini-omni-video";
}

export function videoInputFields(adapter: string | undefined) {
  return isVideoAdapterType(adapter) && !videoUsesGenericImages(adapter) ? VIDEO_INPUT_FIELDS[adapter] : null;
}

export interface VideoModeSpec {
  id: VideoStudioMode;
  label: string;
  hint: string;
  /** 按顺序分配给上传图片的素材类型；长度即该模式的图片槽数 */
  imageSlots: readonly string[];
  /** 图片槽是否可重复（参考图模式可传多张） */
  imageRepeatable: boolean;
  /** 固定槽位模式下至少要几张图，默认等于槽位数（合并的首尾帧是 1，尾帧可选） */
  imageMin?: number;
  /** 接受参考视频（本地文件，提交时上传换公网地址） */
  acceptsReferenceVideo: boolean;
  /** 必须有参考视频才能提交（视频编辑 / 视频延长 / 运动控制） */
  needsReferenceVideo: boolean;
  /** 接受一段参考音频（本地文件；Seedance 可内联 base64） */
  acceptsReferenceAudio: boolean;
  /** 该模式下 duration 是否可调 */
  durationEditable: boolean;
  /** 合并入口标记：提交时要按素材数量落成具体模式 */
  compose?: StudioComposeMode;
}

export const WAN_MODE_SPECS: Record<WanVideoMode, VideoModeSpec> = {
  "text-to-video": {
    id: "text-to-video",
    label: "文生视频",
    hint: "仅凭提示词生成，不需要任何素材",
    imageSlots: [],
    imageRepeatable: false,
    acceptsReferenceVideo: false,
    needsReferenceVideo: false,
    acceptsReferenceAudio: false,
    durationEditable: true,
  },
  "first-frame": {
    id: "first-frame",
    label: "首帧生视频",
    hint: "上传 1 张图作为视频第一帧",
    imageSlots: ["first_frame"],
    imageRepeatable: false,
    acceptsReferenceVideo: false,
    needsReferenceVideo: false,
    acceptsReferenceAudio: false,
    durationEditable: true,
  },
  "first-last-frame": {
    id: "first-last-frame",
    label: "首尾帧生视频",
    hint: "第 1 张为首帧，第 2 张为尾帧",
    imageSlots: ["first_frame", "last_frame"],
    imageRepeatable: false,
    acceptsReferenceVideo: false,
    needsReferenceVideo: false,
    acceptsReferenceAudio: false,
    durationEditable: true,
  },
  reference: {
    id: "reference",
    label: "参考生视频",
    hint: "最多 10 张参考图，可搭配参考视频/音频；提示词里用 @ 引用素材",
    imageSlots: ["reference_image"],
    imageRepeatable: true,
    acceptsReferenceVideo: true,
    needsReferenceVideo: false,
    acceptsReferenceAudio: true,
    durationEditable: true,
  },
  "video-edit": {
    id: "video-edit",
    label: "视频编辑",
    hint: "对一段视频做风格或内容改写，不支持设置时长",
    imageSlots: [],
    imageRepeatable: false,
    acceptsReferenceVideo: true,
    needsReferenceVideo: true,
    acceptsReferenceAudio: false,
    durationEditable: false,
  },
  "video-extend": {
    id: "video-extend",
    label: "视频延长",
    hint: "在原视频之后续接新内容，输入与输出总时长不超过 30 秒",
    imageSlots: [],
    imageRepeatable: false,
    acceptsReferenceVideo: true,
    needsReferenceVideo: true,
    acceptsReferenceAudio: false,
    durationEditable: true,
  },
  "file-to-video": {
    id: "file-to-video",
    label: "参考文件生视频",
    hint: "依据文档或网页内容生成，提示词改写会强制开启",
    imageSlots: [],
    imageRepeatable: false,
    acceptsReferenceVideo: false,
    needsReferenceVideo: false,
    acceptsReferenceAudio: false,
    durationEditable: true,
  },
};

/** Seedance 的 content 只认图片/视频/音频 + role，没有编辑、延长、参考文件语义 */
export const SEEDANCE_MODE_SPECS: Record<SeedanceVideoMode, VideoModeSpec> = {
  "text-to-video": {
    id: "text-to-video",
    label: "文生视频",
    hint: "仅凭提示词生成，不需要任何素材",
    imageSlots: [],
    imageRepeatable: false,
    acceptsReferenceVideo: false,
    needsReferenceVideo: false,
    acceptsReferenceAudio: false,
    durationEditable: true,
  },
  "first-frame": {
    id: "first-frame",
    label: "首帧生视频",
    hint: "上传 1 张图作为视频第一帧",
    imageSlots: ["first_frame"],
    imageRepeatable: false,
    acceptsReferenceVideo: false,
    needsReferenceVideo: false,
    acceptsReferenceAudio: false,
    durationEditable: true,
  },
  "first-last-frame": {
    id: "first-last-frame",
    label: "首尾帧生视频",
    hint: "第 1 张为首帧，第 2 张为尾帧；2.5 下宽高比固定为自适应",
    imageSlots: ["first_frame", "last_frame"],
    imageRepeatable: false,
    acceptsReferenceVideo: false,
    needsReferenceVideo: false,
    acceptsReferenceAudio: false,
    durationEditable: true,
  },
  reference: {
    id: "reference",
    label: "参考生视频",
    hint: "参考图最多 9/30 张，可加参考视频与参考音频；提示词里用 @ 引用素材",
    imageSlots: ["reference_image"],
    imageRepeatable: true,
    acceptsReferenceVideo: true,
    needsReferenceVideo: false,
    acceptsReferenceAudio: true,
    durationEditable: true,
  },
};

export const MINIMAX_MODE_SPECS: Record<MinimaxVideoMode, VideoModeSpec> = {
  "text-to-video": SEEDANCE_MODE_SPECS["text-to-video"],
  "first-frame": { ...SEEDANCE_MODE_SPECS["first-frame"], hint: "上传 1 张首帧图，视频比例随图片" },
  "first-last-frame": { ...SEEDANCE_MODE_SPECS["first-last-frame"], hint: "第 1 张为首帧，第 2 张为尾帧；视频比例随图片" },
  reference: { ...SEEDANCE_MODE_SPECS.reference, hint: "参考图、视频和音频可以组合。参考音频需搭配图片或视频。" },
};

export function klingModeSpec(mode: KlingVideoMode): VideoModeSpec {
  const cap = KLING_MODE_CAPABILITIES[mode];
  return {
    id: mode,
    label: cap.label,
    hint: cap.hint,
    imageSlots: cap.imageSlots,
    imageRepeatable: cap.imageRepeatable,
    acceptsReferenceVideo: cap.needsReferenceVideo,
    needsReferenceVideo: cap.needsReferenceVideo,
    acceptsReferenceAudio: false,
    durationEditable: cap.durationEditable,
  };
}

/** 合并入口要按素材解析成具体模式时用的计数 */
export interface StudioMediaCounts {
  images: number;
  video: boolean;
  audio: boolean;
}

/** 万相 3.0 全模态参考。编辑、延长仍以单个原视频为输入。 */
const WAN_REFERENCE = { videos: 5, maxVideoSeconds: 15 } as const;
import { happyWan, HAPPY_WAN, videoCaps } from "./video-capabilities.js";
export function referenceMediaLimits(
  adapter: string | undefined,
  model: string,
  spec: VideoModeSpec | null,
  localVideoUploadConfigured = true,
): { videos: number; audios: number; maxVideoSeconds?: number; total?: number; audioNeedsVisual?: boolean } {
  if (!spec) return { videos: 0, audios: 0 };
  const seedance = adapter === "seedance-video" ? seedanceLimits(model) : null;
  const minimax = adapter === "minimax-video" && spec.acceptsReferenceAudio ? MINIMAX_REFERENCE_LIMITS : null;
  if (happyWan(adapter, model) && (spec.id === "reference" || spec.id === "prompt")) {
    return { videos: localVideoUploadConfigured ? HAPPY_WAN.videos : 0, audios: HAPPY_WAN.audios, total: HAPPY_WAN.total, maxVideoSeconds: HAPPY_WAN.maxVideoSeconds };
  }
  const wan = adapter === "wan-video" && /^wan3\.0(?:[-.]|$)/i.test(model)
    && (spec.id === "reference" || spec.id === "prompt") ? WAN_REFERENCE : null;
  const videos = localVideoUploadConfigured && (spec.acceptsReferenceVideo || spec.needsReferenceVideo)
    ? (seedance?.maxVideos ?? minimax?.videos ?? wan?.videos ?? 1) : 0;
  const audios = spec.acceptsReferenceAudio ? (seedance?.maxAudios ?? minimax?.audios ?? 1) : 0;
  return { videos, audios, ...(wan && { maxVideoSeconds: wan.maxVideoSeconds }), ...(minimax ? { total: minimax.total, audioNeedsVisual: true } : {}) };
}

export function videoTotalError(limits: ReturnType<typeof referenceMediaLimits>, seconds: number) {
  if (limits.maxVideoSeconds && seconds > limits.maxVideoSeconds + 1e-8) {
    return "参考视频总时长不能超过 " + limits.maxVideoSeconds + " 秒";
  }
}

export function referenceVideoDurationRange(mode?: string, orientation?: string, adapter?: string, model?: string) {
  if (happyWan(adapter, model)) return { min: 2, max: 45 };
  if (adapter === "minimax-video") return { min: MINIMAX_REFERENCE_LIMITS.minClipSeconds, max: MINIMAX_REFERENCE_LIMITS.maxClipSeconds };
  return mode === "motion-control"
    ? { min: 3, max: orientation === "image" ? 10 : 30 }
    : { min: 1, max: 15 };
}

/**
 * 「提示词生视频」入口：文生与参考生二合一。
 *
 * 模型没有参考模式（可灵 3.0 / Turbo）时这个入口就是纯文生：不给图片槽，
 * 免得用户放进去一张图却只能按首帧提交、还以为自己在用参考图。
 */
function composePromptSpec(adapter: string, model: string): VideoModeSpec {
  const reference = videoModeSpec(adapter, model, "reference");
  const hasReference = adapter === "grok-video" || Boolean(reference);
  const maxImages = adapter === "grok-video" ? VIDEO_CAPABILITIES[adapter].maxReferenceImages
    : reference ? maxImagesForMode(adapter, model, reference.id) : 0;
  const video = Boolean(reference?.acceptsReferenceVideo);
  const audio = Boolean(reference?.acceptsReferenceAudio);
  return {
    id: "prompt",
    label: hasReference ? "提示词生视频" : "文生视频",
    hint: hasReference
      ? `不传素材就是文生视频；添加${[`参考图（最多 ${maxImages} 张）`, ...(video ? ["参考视频"] : []), ...(audio ? ["参考音频"] : [])].join(" / ")}后按参考生视频提交`
      : "仅凭提示词生成；要放首帧 / 尾帧请切到「首尾帧生视频」",
    imageSlots: hasReference ? ["reference_image"] : [],
    imageRepeatable: hasReference,
    imageMin: 0,
    acceptsReferenceVideo: video,
    needsReferenceVideo: false,
    acceptsReferenceAudio: audio,
    durationEditable: true,
    compose: "prompt",
  };
}

/** 「首尾帧生视频」入口：1 张图 = 首帧，2 张图 = 首尾帧 */
function composeFramesSpec(): VideoModeSpec {
  return {
    id: "frames",
    label: "首尾帧生视频",
    hint: "上传 1 张图作为首帧；再加 1 张自动按首尾帧提交",
    imageSlots: ["first_frame", "last_frame"],
    imageRepeatable: false,
    imageMin: 1,
    acceptsReferenceVideo: false,
    needsReferenceVideo: false,
    acceptsReferenceAudio: false,
    durationEditable: true,
    compose: "frames",
  };
}

/** 具体模式的查找：只在真实模式表里找，合并入口不算 */
function concreteModeSpec(adapter: string | undefined, model: string, mode: string | undefined): VideoModeSpec | null {
  return allVideoModes(adapter, model).find((spec) => spec.id === mode) ?? null;
}

/**
 * 提交前的关键一步：把合并入口按素材解析成上游真实模式。
 *
 * 返回的 spec 已经带好该具体模式的槽位，素材构造函数直接按它分配角色。
 */
export function resolveStudioMode(
  adapter: string | undefined,
  model: string,
  modeId: string | undefined,
  counts: StudioMediaCounts,
): { mode: string; spec: VideoModeSpec } | null {
  const fallback = studioAssetSpec(adapter, model);
  // Grok 这类没有模式表的渠道：界面规格就是全部真相，上游仍按有没有 reference_images
  // 自己区分文生/图生，不需要往请求体里塞 mode 字段。
  if (fallback && (!modeId || modeId === "prompt")) {
    return { mode: "text-to-video", spec: fallback };
  }
  if (modeId === "frames") {
    const id = counts.images >= 2 ? "first-last-frame" : "first-frame";
    const spec = concreteModeSpec(adapter, model, id);
    return spec ? { mode: id, spec } : null;
  }
  if (modeId === "prompt") {
    const hasReferences = counts.images > 0 || counts.video || counts.audio;
    if (hasReferences) {
      const reference = concreteModeSpec(adapter, model, "reference");
      if (reference) return { mode: "reference", spec: reference };
    }
    const text = concreteModeSpec(adapter, model, "text-to-video");
    return text ? { mode: "text-to-video", spec: text } : null;
  }
  const spec = concreteModeSpec(adapter, model, modeId);
  return spec ? { mode: String(spec.id), spec } : null;
}

/** 历史任务存的是具体模式；回到界面时折回合并入口，快照复用才不会「找不到模式」 */
export function studioModeForConcrete(concreteId: string | undefined): string | undefined {
  if (!concreteId) return undefined;
  if (concreteId === "first-frame" || concreteId === "first-last-frame") return "frames";
  if (concreteId === "text-to-video" || concreteId === "reference") return "prompt";
  return concreteId;
}

/** 界面上真正列出来的顺序 */
const WAN_MODE_ORDER: WanVideoMode[] = [
  "text-to-video", "first-frame", "first-last-frame", "reference",
  "video-edit", "video-extend",
];

/**
 * 「参考文件生视频」只能靠文档地址 / 网页链接，页面上已经没有链接输入，
 * 所以不再出现在界面上；接口与适配器仍保留，供 Agent、画布与脚本直连。
 */
const WAN_API_ONLY_MODES: WanVideoMode[] = ["file-to-video"];

const SEEDANCE_MODE_ORDER: SeedanceVideoMode[] = [
  "text-to-video", "first-frame", "first-last-frame", "reference",
];

export function isVideoAdapterType(adapter: string | undefined): adapter is VideoAdapter {
  return VIDEO_ADAPTER_TYPES.some((item) => item === adapter);
}

/** 该渠道 + 模型能做的全部模式，含不提供界面入口的（接口仍可用） */
export function allVideoModes(adapter: string | undefined, model: string): VideoModeSpec[] {
  if (adapter === "gemini-omni-video") return [WAN_MODE_SPECS["text-to-video"], WAN_MODE_SPECS["first-frame"]];
  if (happyWan(adapter, model)) return WAN_MODE_ORDER.map(id => ({
    ...WAN_MODE_SPECS[id], ...(id === "reference" && { hint: "最多 50 张图、10 段视频和 10 段音频" }),
    ...(id === "video-extend" && { hint: "延长原视频，画幅自适应" }),
  }));
  if (adapter === "wan-video") return [...WAN_MODE_ORDER, ...WAN_API_ONLY_MODES].map((mode) => WAN_MODE_SPECS[mode]);
  if (adapter === "seedance-video") return SEEDANCE_MODE_ORDER.map((mode) => SEEDANCE_MODE_SPECS[mode]);
  if (adapter === "minimax-video") return Object.values(MINIMAX_MODE_SPECS);
  if (adapter === "kling-video") return klingModesForModel(model).map(klingModeSpec);
  return [];
}

/** 各创作入口共有的文字、首帧、首尾帧和参考模式。 */
export function supportedVideoModes(adapter: string, model = ""): ConversationVideoMode[] {
  if (adapter === "grok-video") return ["text-to-video", "reference"];
  return allVideoModes(adapter, model).flatMap(({ id }) => id === "text-to-video" || id === "first-frame" || id === "first-last-frame" || id === "reference" ? [id] : []);
}

/**
 * 界面上真正列出来的模式：合并后的入口 + 确实需要独立入口的模式。
 *
 * 文生/参考、首帧/首尾帧都收成两个入口；视频编辑/延长（万相）与运动控制
 * （可灵）语义差得远，保留独立入口。
 */
export function videoModesFor(adapter: string | undefined, model: string): VideoModeSpec[] {
  if (adapter === "gemini-omni-video") return [
    { ...WAN_MODE_SPECS["text-to-video"], id: "prompt", compose: "prompt" },
    { ...WAN_MODE_SPECS["first-frame"], id: "frames", compose: "frames" },
  ];
  if (adapter === "wan-video") {
    return [
      composePromptSpec(adapter, model), composeFramesSpec(),
      ...allVideoModes(adapter, model).filter(m => m.id === "video-edit" || m.id === "video-extend"),
    ];
  }
  if (adapter === "seedance-video" || adapter === "minimax-video") return [composePromptSpec(adapter, model), composeFramesSpec()];
  if (adapter === "kling-video") {
    const modes = [composePromptSpec(adapter, model), composeFramesSpec()];
    if (klingModesForModel(model).includes("motion-control")) modes.push(klingModeSpec("motion-control"));
    return modes;
  }
  return [];
}

/**
 * 没有「生成方式」列表的渠道（Grok）在创作框里用的素材规格。
 *
 * Grok 上游只有一个端点，靠 `reference_images` 区分文生/图生，所以服务端
 * 与对话工具都不给它模式表（`videoModesFor` 返回空）。但创作框仍需要知道
 * 「能放几张参考图、能不能放视频音频、最多几张」——之前 `spec` 为 null，
 * 参考内容入口整块不渲染，提交时 `resolveStudioMode` 也返回 null 直接报
 * 「当前模型没有可用的生成方式」。这里给一个只用于界面/参数收敛的规格，
 * 不把 Grok 塞进模式表，服务端的「按参考图上限兜底」校验原样保留。
 */
export function studioAssetSpec(adapter: string | undefined, model: string): VideoModeSpec | null {
  if (!isVideoAdapterType(adapter)) return null;
  if (videoModesFor(adapter, model).length) return null;
  return composePromptSpec(adapter, model);
}

/** 按界面模式 id 找规格（含合并入口）；服务端守卫用 `videoModeSpec` 只认具体模式 */
export function studioModeSpec(adapter: string | undefined, model: string, mode: string | undefined): VideoModeSpec | null {
  return videoModesFor(adapter, model).find((spec) => spec.id === mode) ?? null;
}

export function videoModeSpec(adapter: string | undefined, model: string, mode: string | undefined): VideoModeSpec | null {
  return allVideoModes(adapter, model).find((spec) => spec.id === mode) ?? null;
}

/** 模式 id → 中文名。历史任务只带 id，界面要能翻译成人话 */
export const VIDEO_MODE_LABELS: Record<VideoStudioMode, string> = {
  "text-to-video": "文生视频",
  "first-frame": "首帧生视频",
  "first-last-frame": "首尾帧生视频",
  reference: "参考生视频",
  "video-edit": "视频编辑",
  "video-extend": "视频延长",
  "file-to-video": "参考文件生视频",
  "motion-control": "运动控制",
  prompt: "提示词生视频",
  frames: "首尾帧生视频",
};

export function videoModeLabel(mode: string | undefined): string | undefined {
  if (!mode) return undefined;
  return (VIDEO_MODE_LABELS as Record<string, string>)[mode];
}

export function videoModeField(adapter: string | undefined): VideoModeField | null {
  return videoInputFields(adapter)?.mode ?? null;
}

/** 该模式下最多能放几张图：可重复的参考图按渠道上限，其余按槽位数 */
export function maxImagesForMode(adapter: string | undefined, model: string, mode: string | undefined): number {
  // Grok 没有模式表但有素材规格：别因为 studioModeSpec 找不到就给出 0 张额度
  const spec = videoModeSpec(adapter, model, mode) ?? studioModeSpec(adapter, model, mode) ?? studioAssetSpec(adapter, model);
  if (!spec) return 0;
  if (!spec.imageRepeatable) return spec.imageSlots.length;
  if (adapter === "seedance-video") return seedanceLimits(model).maxImages;
  if (adapter && isVideoAdapterType(adapter)) return videoCaps(adapter, model).maxReferenceImages;
  return 0;
}

/**
 * 参数面板里「格式」与「数量」的真相。
 *
 * 上游请求体没有 format 字段、也没有 n：万相/Seedance/可灵都是「一次一条 mp4」。
 * 所以这两组在面板里可见但锁定，理由写在 hint 里——不做能点却无效的控件。
 */
export const VIDEO_FORMAT_CHOICES = [
  { value: "mp4", label: "MP4", supported: true },
  { value: "mov", label: "MOV", supported: false, reason: "上游接口固定输出 MP4" },
] as const;

export const VIDEO_VARIANT_CHOICES = [
  { value: 1, label: "1", supported: true },
  { value: 2, label: "2", supported: false, reason: "一次提交只出一条视频，多条需重复提交（多次计费）" },
  { value: 3, label: "3", supported: false, reason: "一次提交只出一条视频，多条需重复提交（多次计费）" },
  { value: 4, label: "4", supported: false, reason: "一次提交只出一条视频，多条需重复提交（多次计费）" },
] as const;

/** 分辨率档位跟着模式走：运动控制只到 1080P */
export function resolutionOptionsFor(adapter: string | undefined, mode: string | undefined): string[] {
  // 合并过的入口（prompt / frames）没有独立档位，只有运动控制真的少一档
  if (adapter === "kling-video" && mode === "motion-control") {
    return KLING_MODE_CAPABILITIES["motion-control"].resolutions;
  }
  if (adapter && isVideoAdapterType(adapter)) return VIDEO_CAPABILITIES[adapter].resolutions;
  return [];
}

export function resolveMinimaxMode(media: Array<{ type: string }> = [], videoUploads = 0): MinimaxVideoMode {
  if (media.some((item) => item.type === "last_frame")) return "first-last-frame";
  if (media.some((item) => item.type === "first_frame")) return "first-frame";
  return media.length || videoUploads ? "reference" : "text-to-video";
}

export function referenceMediaCombinationError(
  limits: ReturnType<typeof referenceMediaLimits>,
  counts: { images: number; videos: number; audios: number },
): string | undefined {
  if (limits.total !== undefined && counts.images + counts.videos + counts.audios > limits.total) {
    return `素材合计最多 ${limits.total} 份`;
  }
  if (limits.audioNeedsVisual && counts.audios && !counts.images && !counts.videos) {
    return "MiniMax H3 的参考音频需搭配参考图片或视频";
  }
}

export function videoRatioIsAdaptive(adapter: string | undefined, model: string, mode: string | undefined): boolean {
  if (happyWan(adapter, model) && (mode === "video-edit" || mode === "video-extend")) return true;
  return (mode === "frames" || mode === "first-frame" || mode === "first-last-frame")
    && (adapter === "minimax-video" || (adapter === "seedance-video" && seedanceVersion(model) === "2.5"));
}

export function supportsAudioFor(adapter: string | undefined, mode: string | undefined): boolean {
  if (!adapter || !isVideoAdapterType(adapter)) return false;
  if (adapter === "kling-video" && mode === "motion-control") return true;
  return VIDEO_CAPABILITIES[adapter].supportsAudio;
}
