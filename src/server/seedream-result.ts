import { z } from "zod";
import type { SeedreamTaskMeta } from "../shared/seedream.js";
import type { ImageCandidate } from "./adapters.js";

const amount = z.number().int().nonnegative().optional().catch(undefined);
const bounds = z.array(z.number()).length(4).optional().catch(undefined);
const box = z.object({ absolute: bounds, normalized: bounds });
const text = z.string().max(16_000).optional().catch(undefined);
const layer = z.object({
  z_index: amount, s_index: amount, name: text, description: text,
  bounding_box: box.optional().catch(undefined),
  text_recognition: z.object({
    text,
    lines: z.array(z.object({
      bounding_box: box.optional(),
      runs: z.array(z.object({ text, style: z.object({
        similar_font_family: text, foreground_color: text, bold: z.boolean().optional(), italic: z.boolean().optional(),
        underline: z.boolean().optional(), strikethrough: z.boolean().optional(), shadow: z.boolean().optional(), translucent: z.boolean().optional(),
      }).optional() })).max(100).optional(),
    })).max(200).optional().catch(undefined),
  }).optional().catch(undefined),
});
const responseSchema = z.object({
  model: z.string().trim().max(200).optional().catch(undefined),
  usage: z.object({ input_images: amount, generated_images: amount, output_tokens: amount }).optional().catch(undefined),
  data: z.array(layer.optional().catch(undefined)).max(100).optional().catch(undefined),
});

export function seedreamLayerImages(payload: unknown): ImageCandidate[] {
  const parsed = z.object({ data: z.array(z.object({
    url: z.string().optional(), b64_json: z.string().optional(), output_format: z.enum(["png", "jpeg"]).optional(),
  })).max(100) }).safeParse(payload);
  return parsed.data?.data.flatMap<ImageCandidate>(({ url, b64_json, output_format }) => {
    const mimeType = output_format ? `image/${output_format}` : undefined;
    return b64_json ? [{ base64: b64_json, mimeType }] : url ? [{ url, mimeType }] : [];
  }) ?? [];
}

export function seedreamResultMeta(payload: unknown, requestedReferences: number): SeedreamTaskMeta {
  const result = responseSchema.safeParse(payload).data;
  const acceptedReferences = result?.usage?.input_images;
  let warning: string | undefined;
  if (requestedReferences > 0) {
    if (acceptedReferences === undefined) warning = "上游未提供参考图用量";
    else if (acceptedReferences === 0) warning = `上游报告未使用参考图（提交 ${requestedReferences} 张）`;
    else if (acceptedReferences < requestedReferences) warning = `上游报告使用 ${acceptedReferences}/${requestedReferences} 张参考图`;
  }
  const layers = result?.data?.flatMap((item, resultIndex) => {
    const index = item?.z_index ?? item?.s_index;
    return item && index !== undefined ? [{ index, resultIndex, name: item.name, description: item.description,
      absolute: item.bounding_box?.absolute, normalized: item.bounding_box?.normalized, textRecognition: item.text_recognition }] : [];
  });
  return {
    returnedModel: result?.model, requestedReferences, acceptedReferences,
    generatedImages: result?.usage?.generated_images, outputTokens: result?.usage?.output_tokens,
    layers: layers?.length ? layers : undefined, warning,
  };
}
