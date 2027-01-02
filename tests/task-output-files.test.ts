import { describe, expect, it } from "vitest";
import { imageOutputLimit } from "../src/server/task-output-files";

const gemini = { adapterType: "gemini-content" as const };

describe("image output size policy", () => {
  it("allows up to 100 MiB for Nano Banana 3 at 8K", () => {
    expect(imageOutputLimit(gemini, "gemini-nano-banana-3", "8K")).toBe(100 * 1024 * 1024);
    expect(imageOutputLimit(gemini, "gemini-nano-banana-3-c", "8K")).toBe(100 * 1024 * 1024);
  });

  it.each([
    ["gemini-nano-banana-3", "4K"],
    ["gemini-2.5-flash-image", "8K"],
    ["gemini-nano-banana-3", undefined],
  ])("keeps the uniform 100 MiB cap for %s / %s", (model, imageSize) => {
    expect(imageOutputLimit(gemini, model, imageSize)).toBe(100 * 1024 * 1024);
  });

  it("applies the same limit to non-Gemini image outputs", () => {
    expect(imageOutputLimit({ adapterType: "openai-images" }, "gemini-nano-banana-3", "8K")).toBe(100 * 1024 * 1024);
  });
});
