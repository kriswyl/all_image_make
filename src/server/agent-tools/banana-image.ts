import { bananaOptionsError, supportsBanana3, type BananaOptions } from "../../shared/gemini-image.js";
import type { GenerateImageArgs } from "../../shared/agent-types.js";

// Only infer an output mode, not subjects such as 拆分示意图 or 分层蛋糕.
function layerIntent(text: string): BananaOptions["layers"] {
  const request = text.normalize("NFKC").trim();
  if (/(?:不要|别|无需|不用|禁止|不需要)\s*(?:拆|分层|分解)|(?:拆分|分层|分解)(?:示意图|效果图|展示图|图解|拼贴|海报)/.test(request)) return;
  if (/分层\s*svg|svg\s*分层|拆分?[成为]?\s*svg|layered\s+svg/i.test(request)) return "svg";
  const splitLayers = /图层拆分|拆图层|拆层|图层分解|拆分(?:成|为|出|图层|各层|背景|前景|这张图)|(?:按|逐)层(?:输出|导出)|(?:拆分|分离|分层|分别输出|单独输出).{0,20}(?:独立|每层|每一层|多张|单独)/;
  const separateFiles = /(?:拆|分|输出|导出|生成).{0,12}(?:独立|单独)的?(?:图片|图像|图层)(?:文件)?/;
  const shorthand = /(?:^|画|图|做|请|帮我|banana\s*-?3)\s*拆分\s*(?:$|[,。!！]|[1248]K)/i;
  if (splitLayers.test(request) || separateFiles.test(request) || shorthand.test(request)) return "split";
}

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
