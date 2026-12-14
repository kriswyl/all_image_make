import { describe, expect, it } from "vitest";
import { imageReferenceCountError, imageReferenceLimit } from "../src/shared/image-reference-limits";
import { BANANA_3_MODELS } from "../src/shared/banana-models";

describe("Banana 3 reference image limits", () => {
  it.each(BANANA_3_MODELS)("%s has 14 inputs", model => {
    expect(imageReferenceLimit("gemini-content", model).max).toBe(14);
    expect(imageReferenceCountError("gemini-content", model, 14)).toBeUndefined();
    expect(imageReferenceCountError("gemini-content", model, 15)).toContain("最多使用 14 张");
  });

  it("keeps Gemini preview normalization and unrelated model defaults", () => {
    expect(imageReferenceLimit("gemini-content", "gemini-3-pro-image-preview").max).toBe(14);
    expect(imageReferenceLimit("gemini-content", "other-image-model").max).toBe(8);
    expect(imageReferenceLimit("openai-images", "other-image-model").max).toBe(8);
  });
});
