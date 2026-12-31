import { z } from "zod";
import { IMAGE_SIZE_VALUES } from "./types.js";
import { BANANA_3_MODELS } from "./banana-models.js";
export { BANANA_3_MODELS } from "./banana-models.js";

export const GEMINI_IMAGE_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9", "1:4", "4:1", "1:8", "8:1"] as const;
export const BANANA_3_SIZES = [...IMAGE_SIZE_VALUES, "8K"] as const;
export function supportsBanana3(adapter: string | undefined, model: string) {
  return adapter === "gemini-content" && BANANA_3_MODELS.some(id => id === model);
}

export const bananaOptionsSchema = z.object({
  transparent: z.boolean().optional(),
  layers: z.enum(["split", "svg"]).optional(),
  googleSearch: z.boolean().optional(),
}).strict();
export type BananaOptions = z.infer<typeof bananaOptionsSchema>;

export function geminiSizes(banana: boolean, options?: BananaOptions) {
  if (!banana) return IMAGE_SIZE_VALUES;
  return options?.layers === "svg" ? ["1K", "2K"] as const : BANANA_3_SIZES;
}

export function bananaOptionsError(options: BananaOptions | undefined, references: number, size?: string) {
  if (options?.layers && !references) return "图层拆分和分层 SVG 需要参考图";
  if (options?.layers === "svg" && (size === "4K" || size === "8K")) return "分层 SVG 请选择 1K 或 2K";
}

export const BANANA_GUIDE = `bananaOptions.transparent 透明背景、googleSearch 搜索。需参考图的 layers：split 拆成多张独立图片（请明确要求独立输出，禁止拼贴），svg 分层 SVG（仅 ${geminiSizes(true, { layers: "svg" }).join("/")}，不用 outputFormat）。拆层只提交一次，不用批量或 count，按实际返回张数报告，单张不算拆分成功。`;

// Only infer an output mode, not subjects such as 拆分示意图 or 分层蛋糕.
export function layerIntent(text: string): BananaOptions["layers"] {
  const request = text.normalize("NFKC").trim();
  if (/(?:不要|别|无需|不用|禁止|不需要)\s*(?:拆|分层|分解)|(?:拆分|分层|分解)(?:示意图|效果图|展示图|图解|拼贴|海报)/.test(request)) return;
  if (/分层\s*svg|svg\s*分层|拆分?[成为]?\s*svg|layered\s+svg/i.test(request)) return "svg";
  const splitLayers = /图层拆分|拆图层|拆层|图层分解|拆分(?:成|为|出|图层|各层|背景|前景|这张图)|(?:按|逐)层(?:输出|导出)|(?:拆分|分离|分层|分别输出|单独输出).{0,20}(?:独立|每层|每一层|多张|单独)/;
  const separateFiles = /(?:拆|分|输出|导出|生成).{0,12}(?:独立|单独)的?(?:图片|图像|图层)(?:文件)?/;
  const shorthand = /(?:^|画|图|做|请|帮我|banana\s*-?3)\s*拆分\s*(?:$|[,。!！]|[1248]K)/i;
  if (splitLayers.test(request) || separateFiles.test(request) || shorthand.test(request)) return "split";
}
