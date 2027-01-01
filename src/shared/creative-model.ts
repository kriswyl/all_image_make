import { MIDJOURNEY_VERSIONS, MJ_GUIDE } from "./midjourney.js";
import { BANANA_GUIDE, GEMINI_IMAGE_RATIOS, geminiSizes } from "./gemini-image.js";
import { OPENAI_SIZE_PRESETS } from "./image-sizes.js";
import { IMAGE_COMPLEXITIES } from "./gpt-image-parameters.js";
import { SEEDREAM_SIZES, SEEDREAM_RATIOS, SEEDREAM_DEFAULT_SIZE, SEEDREAM_DEFAULT_WATERMARK, SEEDREAM_SIZE_HINT, isSeedream55 } from "./seedream.js";
import { MUSIC_MODE_LABELS, musicModeOptions } from "./suno.js";
import { CHANNEL_FIELD_SUPPORT } from "./channel-fields.js";
import { allVideoModes, isVideoAdapterType, referenceMediaLimits, videoInputFields, supportsAudioFor, videoRatioIsAdaptive, studioAssetSpec, maxImagesForMode, resolutionOptionsFor } from "./video-modes.js";
import { seedanceLimits } from "./seedance-capabilities.js";
import type { AdapterType } from "./types.js";
import { isImageAdapter } from "./kinds.js";

import { z } from "zod";
import { generationSchema } from "./generation-schema.js";
import { imageOptions, videoOptions, speechOptions } from "./creative-options.js";

type Key = keyof typeof generationSchema.shape;
function parameters(fields: object, extra: Key[]) {
  const names = new Set(["prompt", ...Object.keys(fields), ...extra]);
  const shape = Object.fromEntries(Object.entries(generationSchema.shape).filter(([name]) => names.has(name)));
  return z.toJSONSchema(z.object(shape), { io: "input" }).properties as Record<string, z.core.JSONSchema.JSONSchema>;
}

export function creativeModel(adapter: AdapterType, model: string, upload = true) {
  const fields = { ...CHANNEL_FIELD_SUPPORT[adapter] };
  if (isVideoAdapterType(adapter)) {
    const { studioModes, ...video } = videoOptions(adapter, model, upload)!;
    const input = videoInputFields(adapter);
    const extra: Key[] = input ? [input.mode, input.media] : ["referenceImages"];
    if (adapter === "kling-video") extra.push("klingCharacterOrientation", "klingMultiShot");
    if (adapter === "wan-video" && model === "happywan") {
      extra.push("wanOutputFormat", "wanReturnLastFrame");
      delete fields.seed;
      delete fields.promptExtend;
    }
    const modes = allVideoModes(adapter, model);
    const fallback = studioAssetSpec(adapter, model);
    if (!modes.length && fallback) modes.push(fallback);
    const schema = parameters(fields, extra);
    const caps = video.capabilities;
    if (schema.referenceImages) schema.referenceImages.maxItems = caps.maxReferenceImages;
    if (schema.duration) {
      const { fixed, min, max } = caps.durations;
      const duration = { type: "integer" as const, minimum: fixed ?? min, maximum: fixed ?? max };
      schema.duration = caps.supportsSmartDuration ? { anyOf: [duration, { const: -1 }] } : duration;
    }
    if (input && schema[input.mode]) schema[input.mode]!.enum = modes.map(mode => mode.id);
    if (schema.wanVideoMedia && model !== "happywan") schema.wanVideoMedia.maxItems = 20;
    if (schema.seedanceVideoMedia) schema.seedanceVideoMedia.maxItems = seedanceLimits(model).maxTotal;
    return { fields, ...video, parameters: schema, localVideoUploadConfigured: upload,
      studioModes: studioModes.map(mode => mode.id),
      ...(adapter === "seedance-video" && { mediaLimits: seedanceLimits(model) }),
      modes: modes.map(mode => ({ ...mode, available: !mode.needsReferenceVideo || upload,
        localMedia: referenceMediaLimits(adapter, model, mode, upload),
        audio: supportsAudioFor(adapter, mode.id), adaptiveRatio: videoRatioIsAdaptive(adapter, model, mode.id),
        maxImages: maxImagesForMode(adapter, model, mode.id), resolutions: resolutionOptionsFor(adapter, mode.id) })) };
  }
  if (isImageAdapter(adapter)) {
    const opts = imageOptions(adapter, model);
    const extra: Key[] = ["count"];
    if (opts.references.max) extra.push("referenceImages");
    if (opts.mask) extra.push("maskImage");
    if (opts.complexity) extra.push("complexity");
    if (opts.banana) extra.push("bananaOptions");
    if (opts.seedream) extra.push("seedreamOptions");
    if (adapter === "midjourney") extra.push("midjourneyVersion");
    if (fields.outputFormat) extra.push("frameCount", "frameDurationMs", "responseFormat", "stream");
    if (adapter === "gemini-content") extra.push("temperature", "topP", "topK", "maxOutputTokens", "responseModalities");
    const schema = parameters(fields, extra);
    if (schema.referenceImages) schema.referenceImages.maxItems = opts.references.max;
    if (schema.midjourneyVersion) schema.midjourneyVersion.enum = [...MIDJOURNEY_VERSIONS];
    if (schema.quality) schema.quality.enum = [...opts.qualities];
    if (schema.imageSize && adapter === "gemini-content") schema.imageSize.enum = [...opts.imageSizes];
    const advanced = schema.seedreamOptions?.properties;
    if (advanced && isSeedream55(model)) advanced.promptOptimization = { const: "standard" };
    else if (advanced) {
      delete advanced.textRecognition;
      delete advanced.maxLayerImages;
    }
    return { fields, parameters: schema, maxImages: opts.references.max, maskImages: opts.mask?.max,
      ...(adapter === "gemini-content" && { ratios: GEMINI_IMAGE_RATIOS, imageSizes: opts.imageSizes }),
      ...(adapter === "midjourney" && { guidance: MJ_GUIDE }),
      ...(opts.banana && { guidance: BANANA_GUIDE, layers: { requiresImage: true, svgSizes: geminiSizes(true, { layers: "svg" }) } }),
      ...(adapter === "seedream-image" && { ratios: SEEDREAM_RATIOS, imageSizes: SEEDREAM_SIZES,
        customSize: SEEDREAM_SIZE_HINT, defaults: { imageSize: SEEDREAM_DEFAULT_SIZE, watermark: SEEDREAM_DEFAULT_WATERMARK },
        ...(opts.seedream && { layerRules: { references: 1, background: false, transparentRequiresPng: true,
          supportsMaxLayerImagesAndTextRecognition: isSeedream55(model), supportsFastOptimization: !isSeedream55(model) } }) }),
      ...(fields.size && fields.quality && { sizePresets: OPENAI_SIZE_PRESETS, qualities: opts.qualities }),
      ...(opts.complexity && { complexities: IMAGE_COMPLEXITIES }),
    };
  }
  const keys = Object.keys(generationSchema.shape) as Key[];
  if (adapter === "gemini-tts") return { fields, ...speechOptions, parameters: parameters(fields, keys.filter(k => k.startsWith("tts"))) };
  if (adapter === "suno-music") {
    const modes = Object.keys(MUSIC_MODE_LABELS) as (keyof typeof MUSIC_MODE_LABELS)[];
    const options = musicModeOptions("inspiration");
    return { fields, modes: MUSIC_MODE_LABELS, versions: options.versions, defaultVersion: options.defaultVersion,
      targetDurations: options.targetDurations,
      parameters: parameters(fields, keys.filter(k => k.startsWith("music"))),
      byMode: Object.fromEntries(modes.map(mode => {
        const { versions, ...rest } = musicModeOptions(mode);
        return [mode, { ...rest, versions: versions.map(v => v.value) }];
      })) };
  }
  return { fields };
}
