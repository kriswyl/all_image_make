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
