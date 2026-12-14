export const IMAGE_COMPLEXITIES = ["low", "medium", "high"] as const;
export type ImageComplexity = (typeof IMAGE_COMPLEXITIES)[number];

export const STANDARD_IMAGE_QUALITIES = ["auto", "low", "medium", "high"] as const;
export const EXTENDED_IMAGE_QUALITIES = [...STANDARD_IMAGE_QUALITIES, "xhigh", "max"] as const;

export function supportsGptImageComplexity(adapter: string | undefined, model: string) {
  return adapter === "openai-images" && /^gpt-image-2\.[56](?:-|$)/i.test(model);
}
