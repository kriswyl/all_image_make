import { bananaOptionsError, supportsBanana3, layerIntent } from "../../shared/gemini-image.js";
import type { GenerateImageArgs } from "../../shared/agent-types.js";

export function chatBananaOptions(adapter: string, model: string, args: GenerateImageArgs, references: number, userText: () => string | null) {
  if (!supportsBanana3(adapter, model)) {
    return { options: undefined, error: args.imageSize === "8K" ? "仅 Banana 3 支持 imageSize=8K" : undefined };
  }
  const options = args.bananaOptions;
  const layers = options?.layers ?? layerIntent(userText() || args.prompt);
  const resolved = layers ? { ...options, layers } : options;
  const error = bananaOptionsError(resolved, references, args.imageSize)
    ?? (layers && (args.count ?? 1) > 1 ? "图层拆分或分层 SVG 只提交一次，请勿用 count 重复生成" : undefined);
  return { options: resolved, error };
}

export function splitResultNotice(count: number) {
  return count === 1 ? "渠道仅返回 1 张图片，未得到多张独立图层，不能视为拆分成功。" : `渠道实际返回 ${count} 张图片。`;
}
