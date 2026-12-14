import type { AdapterType } from "../shared/types";

export type ToastKind = "success" | "error";

export const adapterLabels: Record<AdapterType, string> = {
  "openai-images": "OpenAI Images",
  "seedream-image": "豆包 Seedream 生图",
  "openai-chat-image": "OpenAI Chat Image",
  "gemini-content": "Gemini Content",
  midjourney: "Midjourney",
  "generic-json": "Generic JSON",
  "wan-video": "万相视频",
  "grok-video": "Grok 视频",
  "gemini-omni-video": "Gemini Omni 视频",
  "seedance-video": "Seedance 视频",
  "kling-video": "可灵视频",
  "minimax-video": "MiniMax 视频",
  "suno-music": "Suno 音乐",
  "gemini-tts": "Gemini 语音",
  "openai-chat": "对话模型（大脑）",
};
