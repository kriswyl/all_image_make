import { seedanceLimits } from "./seedance-capabilities.js";
import { CHANNEL_FIELD_SUPPORT } from "./channel-fields.js";
import { imageReferenceLimit } from "./image-reference-limits.js";
import { supportsBanana3, geminiSizes, type BananaOptions } from "./gemini-image.js";
import { supportsSeedreamOptions } from "./seedream.js";
import { supportsGptImageComplexity, STANDARD_IMAGE_QUALITIES, EXTENDED_IMAGE_QUALITIES } from "./gpt-image-parameters.js";
import { VIDEO_CAPABILITIES, videoCaps, videoDefaultsFor } from "./video-capabilities.js";
import { isVideoAdapterType, referenceMediaLimits, supportedVideoModes, videoModesFor } from "./video-modes.js";
import { TTS_DEFAULT_VOICE, TTS_VOICES, TTS_LANGUAGES, TTS_SPEAKERS, TTS_STYLE_PRESETS } from "./tts.js";
import type { AdapterType } from "./types.js";

// Keep UI reads cheap. Schema serialization is only needed for model_inspect.
export function imageOptions(adapter: AdapterType | undefined, model: string, options?: BananaOptions) {
  const complexity = supportsGptImageComplexity(adapter, model);
  const banana = supportsBanana3(adapter, model);
  return {
    fields: adapter ? CHANNEL_FIELD_SUPPORT[adapter] ?? {} : {},
    references: imageReferenceLimit(adapter, model),
    mask: adapter === "openai-images" ? imageReferenceLimit(adapter, model, "mask") : undefined,
    banana, complexity, seedream: supportsSeedreamOptions(adapter, model),
    qualities: complexity ? EXTENDED_IMAGE_QUALITIES : STANDARD_IMAGE_QUALITIES,
    imageSizes: geminiSizes(banana, options),
  };
}


export function videoOptions(adapter: string | undefined, model: string, upload = true) {
  if (!isVideoAdapterType(adapter)) return null;
  return {
    capabilities: adapter === "seedance-video"
      ? { ...VIDEO_CAPABILITIES[adapter], maxReferenceImages: seedanceLimits(model).maxImages }
      : videoCaps(adapter, model),
    defaults: videoDefaultsFor(adapter, model),
    chatModes: supportedVideoModes(adapter, model),
    studioModes: videoModesFor(adapter, model).filter(spec =>
      !spec.needsReferenceVideo || referenceMediaLimits(adapter, model, spec, upload).videos > 0),
  };
}

export const speechOptions = {
  voices: TTS_VOICES, defaultVoice: TTS_DEFAULT_VOICE, languages: TTS_LANGUAGES,
  speakers: TTS_SPEAKERS, styles: TTS_STYLE_PRESETS,
};
