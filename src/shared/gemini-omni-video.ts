export const GEMINI_OMNI_VIDEO_ADAPTER = "gemini-omni-video";
export const GEMINI_OMNI_VIDEO_MODEL = "gemini-omni-1.2-flash";

export function geminiOmniVideoParameters(input: { duration?: number; resolution?: string; aspectRatio?: string }) {
  const duration = input.duration ?? 10;
  const resolution = (input.resolution || "720p").toLowerCase();
  const aspectRatio = input.aspectRatio || (duration > 10 ? "9:16" : "16:9");
  if (!Number.isInteger(duration) || duration < 3 || duration > 15) throw new Error("Gemini Omni 时长须为 3–15 秒的整数");
  if (resolution !== "720p") throw new Error("当前 Gemini Omni 渠道支持 720p");
  if (aspectRatio !== "9:16" && (aspectRatio !== "16:9" || duration > 10)) {
    throw new Error(duration > 10 ? "Gemini Omni 在 11–15 秒时仅支持 9:16" : "Gemini Omni 画幅须选 16:9 或 9:16");
  }
  return { seconds: String(duration), resolution, aspect_ratio: aspectRatio };
}
