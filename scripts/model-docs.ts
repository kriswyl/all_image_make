import { creativeModel } from "../src/shared/creative-model.js";
import { PROVIDER_PRESETS } from "../src/shared/provider-presets.js";
import { isMidjourneyActionModel } from "../src/shared/midjourney.js";
import { channelKindOf } from "../src/shared/kinds.js";
import type { AdapterType } from "../src/shared/types.js";

type Profile = ReturnType<typeof creativeModel>;
type Group = { adapter: AdapterType; models: string[]; profile: Profile; offline?: Profile };
const examples: { adapterType: AdapterType; models: string[] }[] = [
  { adapterType: "openai-chat-image", models: ["自定义模型"] },
  { adapterType: "generic-json", models: ["自定义模型"] },
];

function profiles() {
  const groups = new Map<string, Group>();
  const actions = new Set<string>();
  const units = PROVIDER_PRESETS.flatMap(p => p.units);
  for (const { adapterType: adapter, models } of [...units, ...examples]) {
    const kind = channelKindOf(adapter);
    if (kind === "chat") continue;
    for (const model of models) {
      if (adapter === "midjourney" && isMidjourneyActionModel(model)) {
        actions.add(model);
        continue;
      }
      const profile = creativeModel(adapter, model);
      const offline = kind === "video" ? creativeModel(adapter, model, false) : undefined;
      const key = JSON.stringify([adapter, profile, offline]);
      const group = groups.get(key) ?? { adapter, models: [], profile, offline };
      if (!group.models.includes(model)) group.models.push(model);
      groups.set(key, group);
    }
  }
  return { groups: [...groups.values()], actions: [...actions] };
}

function list(values?: readonly unknown[]) {
  return values?.join("、") || "—";
}
function row(...cells: unknown[]) {
  return "| " + cells.map(c => String(c ?? "—").replaceAll("|", "\\|").replaceAll("\n", " ")).join(" | ") + " |";
}

export function renderModelDocs() {
  const { groups, actions } = profiles();
  const lines = [
    "", "## 当前应用能力（自动生成）", "",
    "来源为内置渠道预设和共享能力层。相同适配器下参数完全相同的型号合并展示。自定义模型和非预设 Suno 仅展示回退规则。未读取个人渠道、密钥或用户素材。",
    "", "按型号搜索即可定位。表中 0 表示当前模式不接受，— 表示未声明或不适用。参数详情是应用的生成接口定义，实际可用范围还受模式、组合规则和入口限制。对话可传字段以 model_inspect 返回的 chat 工具签名为准。",
    "", "## 图片", "", row("模型", "参考图上限", "尺寸或档位", "质量", "特殊能力"), row("---","---","---","---","---"),
  ];
  for (const { adapter, models, profile: p } of groups) {
    if (!("maxImages" in p)) continue;
    const special = [p.maskImages && "蒙版重绘限 " + p.maskImages + " 张原图",
      "complexities" in p && p.complexities && "复杂度 " + list(p.complexities),
      "layers" in p && p.layers && "分层 SVG 需参考图，限 " + list(p.layers.svgSizes),
      "layerRules" in p && p.layerRules && "分层限单图，" + (p.layerRules.supportsFastOptimization ? "支持快速优化" : "支持分层张数与文字识别")];
    const name = models[0] === "自定义模型" ? adapter + "（自定义）" : list(models);
    lines.push(row(name, p.maxImages, list(p.imageSizes ?? p.sizePresets), list(p.qualities), list(special.filter(Boolean))));
  }
  for (const { models, profile: p } of groups) {
    if (!("ratios" in p) || !p.ratios) continue;
    lines.push("", "- " + list(models) + " 可选比例 " + list(p.ratios) + "。");
    if ("customSize" in p && p.customSize) lines.push("  - " + p.customSize + "。默认 " + p.defaults?.imageSize + "，水印" + (p.defaults?.watermark ? "开启" : "关闭") + "。");
  }
  lines.push("", "Midjourney 后续操作单独列出，" + list(actions) + "。", "", "## 视频", "",
    "本地视频需要渠道上传服务将文件转换为模型可读取的 URL。下表按已配置的情况展示，同时列出未配置时的差异。素材上限不能替代单项、总量和时长校验。", "");
  for (const { models, profile: p, offline } of groups) {
    if (!("capabilities" in p)) continue;
    const caps = p.capabilities;
    const d = caps.durations;
    lines.push("### " + list(models), "",
      "- 时长 " + (d.fixed ?? (d.min + "–" + d.max)) + " 秒" + (caps.supportsSmartDuration ? "，支持智能时长 -1" : "") +
      "。默认 " + p.defaults?.duration + " 秒，" + p.defaults?.resolution + "。",
      "- 比例 " + list(caps.aspectRatios) + "。对话模式 " + list(p.chatModes) + "。",
      "- 工作台入口 " + list(p.studioModes) + "。未配置上传服务时 " + list(offline && "studioModes" in offline ? offline.studioModes : []) + "。",
      "", row("模式", "图片上限", "视频上限", "参考视频总秒数上限", "音频上限", "合计上限", "分辨率", "输出音频", "未配上传时本地视频上限"), row("---","---","---","---","---","---","---","---","---"));
    for (const mode of p.modes) {
      const without = offline && "capabilities" in offline ? offline.modes.find(m => m.id === mode.id) : undefined;
      lines.push(row(mode.label + " (" + mode.id + ")", mode.maxImages, mode.localMedia.videos, mode.localMedia.maxVideoSeconds, mode.localMedia.audios,
        mode.localMedia.total ?? ("mediaLimits" in p ? p.mediaLimits?.maxTotal : undefined),
        list(mode.resolutions), mode.audio ? "可调" : caps.nativeAudio ? "原生" : "不可调", without?.localMedia.videos));
    }
    lines.push("");
  }
  lines.push("## 音乐与语音", "");
  for (const { models, profile: p } of groups) {
    if (p.byMode) {
      lines.push("### " + list(models), "", row("模式","版本","默认版本","提示词上限","源歌曲数","目标秒数","风格控制"), row("---","---","---","---","---","---","---"));
      for (const [mode, opts] of Object.entries(p.byMode)) {
        lines.push(row(p.modes[mode as keyof typeof p.modes], list(opts.versions), opts.defaultVersion, opts.promptLimit,
          opts.clipCount, list(opts.targetDurations), opts.styleControls ? "是" : "否"));
      }
      lines.push("");
    } else if ("voices" in p) {
      lines.push("### " + list(models), "", "- 默认音色 " + p.defaultVoice + "。说话人 " + list(p.speakers),
        "- 音色 " + list(p.voices), "- 语言 " + list(p.languages.map(l => l.label)), "");
    }
  }
  lines.push("## 完整参数与组合规则", "", "展开查看参数名、枚举、范围、默认值和素材角色。fields 中 param 表示独立参数，prompt 表示写入提示词。", "");
  for (const { adapter, models, profile, offline } of groups) {
    lines.push("<details>", "<summary>" + adapter + " · " + list(models) + "</summary>", "", "```json",
      JSON.stringify(profile, null, 2), "```", "");
    if (offline) {
      const base = new Map(Object.entries(profile));
      const diff = Object.fromEntries(Object.entries(offline).filter(([k,v]) => JSON.stringify(base.get(k)) !== JSON.stringify(v)));
      lines.push("未配置本地上传服务时，以下字段替换上方同名字段。", "", "```json", JSON.stringify(diff, null, 2), "```", "");
    }
    lines.push("</details>", "");
  }
  return lines.join("\n");
}
