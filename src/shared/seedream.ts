import { z } from "zod";

export const SEEDREAM_ADAPTER = "seedream-image";
export const SEEDREAM_MODELS = ["doubao-seedream-5-5", "doubao-seedream-5-0-pro-260628"] as const;
const SEEDREAM_55_VERSION = "doubao-seedream-5-5-261028";
const modelLabels: Readonly<Record<string, string>> = {
  [SEEDREAM_MODELS[0]]: "豆包 Seedream 5.5",
  [SEEDREAM_55_VERSION]: "豆包 Seedream 5.5",
  [SEEDREAM_MODELS[1]]: "豆包 Seedream 5.0 Pro",
};
export function seedreamModelLabel(model: string): string | undefined {
  return Object.hasOwn(modelLabels, model) ? modelLabels[model] : undefined;
}

export const seedreamOptionsSchema = z.object({
  promptOptimization: z.enum(["standard", "fast"]).optional(),
  background: z.enum(["transparent", "opaque"]).optional(),
  outputFormat: z.enum(["png", "jpeg"]).optional(),
  layerDecomposition: z.boolean().optional(),
  maxLayerImages: z.number().int().min(2).max(100).optional(),
  textRecognition: z.boolean().optional(),
}).strict();
export type SeedreamOptions = z.infer<typeof seedreamOptionsSchema>;

export function isSeedream55(model: string | undefined) {
  return model === SEEDREAM_MODELS[0] || model === SEEDREAM_55_VERSION;
}

export function supportsSeedreamOptions(adapter: string | undefined, model: string) {
  return adapter === SEEDREAM_ADAPTER && (model === SEEDREAM_MODELS[1] || isSeedream55(model));
}

export function seedreamOptionsError(model: string, options: SeedreamOptions | undefined, references: number) {
  if (!options || !Object.values(options).some(Boolean)) return;
  if (!supportsSeedreamOptions(SEEDREAM_ADAPTER, model)) return "这些设置适用于豆包 Seedream 5.5 和 5.0 Pro";
  const is55 = isSeedream55(model);
  if (is55 && options.promptOptimization === "fast") return "Seedream 5.5 仅支持标准提示词优化";
  if (options.layerDecomposition && references !== 1) return "图层分解需要恰好一张参考图";
  if (options.layerDecomposition && options.background) return "图层分解请使用自动背景，拆出的图层自带透明通道";
  if ((options.maxLayerImages !== undefined || options.textRecognition) && (!is55 || !options.layerDecomposition)) {
    return "输出张数上限和文字识别仅可用于 Seedream 5.5 的图层分解";
  }
  if (options.maxLayerImages !== undefined && (!Number.isInteger(options.maxLayerImages) || options.maxLayerImages < 2 || options.maxLayerImages > 100)) {
    return "输出张数上限须为 2–100 的整数（含底图）";
  }
  if (!is55 && options.background === "transparent" && references !== 1) return "Seedream 5.0 Pro 的透明背景需要恰好一张参考图";
  if (options.background === "transparent" && options.outputFormat === "jpeg") return "透明背景需要 PNG 输出";
}
export const SEEDREAM_REFERENCE_LIMIT = 10;
export const SEEDREAM_SIZES = ["1K", "1.5K", "2K"] as const;
export const SEEDREAM_DEFAULT_SIZE = "2K";
export const SEEDREAM_DEFAULT_WATERMARK = false;
export const SEEDREAM_MIN_PIXELS = 921600;
export const SEEDREAM_MAX_PIXELS = 4624220;

const pixelsByRatio = {
  "1:1": ["1024x1024", "1536x1536", "2048x2048"],
  "4:3": ["1152x864", "1792x1344", "2368x1776"],
  "3:4": ["864x1152", "1344x1792", "1776x2368"],
  "16:9": ["1424x800", "2048x1152", "2816x1584"],
  "9:16": ["800x1424", "1152x2048", "1584x2816"],
  "3:2": ["1248x832", "1872x1248", "2496x1664"],
  "2:3": ["832x1248", "1248x1872", "1664x2496"],
  "21:9": ["1568x672", "2352x1008", "3136x1344"],
} as const;
type SeedreamRatio = keyof typeof pixelsByRatio;
export const SEEDREAM_RATIOS = Object.keys(pixelsByRatio) as SeedreamRatio[];
export const SEEDREAM_SIZE_HINT = "自定义尺寸总像素须为 921,600–4,624,220，宽高比须在 1:16–16:1 之间";

export function seedreamSize(values: { size?: string; imageSize?: string; aspectRatio?: string; model?: string; seedreamOptions?: SeedreamOptions }): string {
  const explicit = values.size?.trim().toUpperCase().replace(/\s/g, "").replace(/×/g, "X");
  if (values.seedreamOptions?.layerDecomposition) {
    const tier = explicit || values.imageSize?.trim().toUpperCase() || "AUTO";
    if (tier === "AUTO") return "auto";
    if (SEEDREAM_SIZES.some(value => value === tier)) return tier;
    throw new Error("图层分解尺寸请选择自动、1K、1.5K 或 2K");
  }
  if (explicit && explicit !== "AUTO" && !SEEDREAM_SIZES.some(value => value === explicit)) {
    const match = /^(\d+)X(\d+)$/.exec(explicit);
    if (!match) throw new Error("豆包生图尺寸请填写宽×高，或选择 1K、1.5K、2K");
    const width = Number(match[1]);
    const height = Number(match[2]);
    const area = width * height;
    const maxPixels = isSeedream55(values.model) ? 8_294_400 : SEEDREAM_MAX_PIXELS;
    if (!Number.isSafeInteger(area) || area < SEEDREAM_MIN_PIXELS || area > maxPixels || width > height * 16 || height > width * 16) {
      throw new Error(`自定义尺寸总像素须为 921,600–${maxPixels.toLocaleString("en-US")}，宽高比须在 1:16–16:1 之间`);
    }
    return `${width}x${height}`;
  }
  const requested = explicit && explicit !== "AUTO" ? explicit : values.imageSize?.trim().toUpperCase();
  const tier = !requested || requested === "AUTO" ? SEEDREAM_DEFAULT_SIZE : requested;
  const index = SEEDREAM_SIZES.findIndex(value => value === tier);
  if (index < 0) throw new Error("豆包生图支持 1K、1.5K、2K 清晰度");
  const ratio = values.aspectRatio?.trim().toLowerCase().replace(/\s/g, "").replace(/：/g, ":");
  if (!ratio || ratio === "auto" || ratio === "adaptive") return tier;
  if (!Object.hasOwn(pixelsByRatio, ratio)) throw new Error("请使用豆包生图提供的画幅比例，其他比例可填写自定义宽×高");
  return pixelsByRatio[ratio as SeedreamRatio][index]!;
}

interface SeedreamOcr {
  text?: string;
  lines?: Array<{
    bounding_box?: { absolute?: number[]; normalized?: number[] };
    runs?: Array<{ text?: string; style?: Record<string, string | boolean | undefined> }>;
  }>;
}

export interface SeedreamTaskMeta {
  returnedModel?: string;
  requestedReferences: number;
  acceptedReferences?: number;
  generatedImages?: number;
  outputTokens?: number;
  layers?: Array<{ index: number; resultIndex: number; name?: string; description?: string; absolute?: number[]; normalized?: number[]; textRecognition?: SeedreamOcr }>;
  warning?: string;
}
