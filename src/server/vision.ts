/**
 * 缩略图与参考图预处理（AGENT_PLAN.md §11）。
 *
 * 三件事，共同点是都要在服务端解码图片：
 *
 * 1. **大脑看图**：当前画布缩到 512px JPEG，塞进 `image_url` content part（§11.2）
 * 2. **当参考图**：把画布产物喂给生图渠道做图生图，必要时重新编码避开体积上限
 * 3. **当首帧**：视频生成的内联素材总预算为 40 MiB 字符（`shared/types.ts`），
 *    原图直接 base64 仍可能撞线，必须先压
 *
 * 用 jimp 而不是客户端 canvas 回传：agent 的续跑是服务端驱动的，
 * 服务端要图时前端未必已经上传完，回传要额外一套请求 + 等待 + 超时协调（§11.3）。
 * 缩略图和高清预览由 Sharp 缩小解码；Jimp/WASM 保留给兼容回退和参考图处理。
 *
 * 所有函数**不抛异常**：缩略图是锦上添花，失败就该静默跳过让这一轮走盲改（§15）。
 */
import fs from "node:fs/promises";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { Jimp, JimpMime } from "jimp";
import { MAX_INLINE_MEDIA_CHARS, MAX_REFERENCE_IMAGE_BYTES } from "../shared/types.js";
import type { BrainContentPart } from "./brain.js";
import type { AppDatabase, AssetRow } from "./db.js";
import { GIF_VISION_MAX_FRAMES, readGifAnimation } from "./media-frames.js";
import { legacyPreviewPixelLimit, rasterDimensions, sharpJpegPreview, withImageWork } from "./image-derivatives.js";

/** 长边像素。512 实测 2000x1200 的 PNG 压到 36KB，base64 后约 48KB（§11.6） */
export const THUMB_MAX_EDGE = 512;
export const THUMB_QUALITY = 80;

/** 参考图入参上限，和 `tasks.ts` 的 MAX_REFERENCE_IMAGE_BYTES / app.ts 的 multer 限制对齐 */
export const MAX_REFERENCE_BYTES = MAX_REFERENCE_IMAGE_BYTES;

/**
 * 视频首帧保留原有压缩配置，为音频和其他素材留出空间。
 */
export const MAX_INLINE_FRAME_BYTES = 900 * 1024;

export interface EncodedImage {
  bytes: Buffer;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  fileName: string;
}

/** 某种用途的体积/画幅约束 */
export interface EncodeProfile {
  maxEdge: number;
  maxBytes: number;
  quality: number;
}

/** 图生图的参考图：画质优先，只在超过 20MB 时才动它 */
export const REFERENCE_PROFILE: EncodeProfile = { maxEdge: 2048, maxBytes: MAX_REFERENCE_BYTES, quality: 92 };

/**
 * 按字节头判断真实图片类型。
 *
 * Gemini 的 inlineData 经常把 JPEG 标成 `image/png`（实测 base64 以 `/9j/` 开头），
 * 直接用声明的 mimeType 去发给上游，会在「参考图格式与文件内容不匹配」那道校验上炸掉。
 * 所以落盘和当参考图之前都以字节为准。
 */
export type DetectedImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/svg+xml";

/** SVG 是文本，没有二进制签名；只看开头几百字节，别把任意 XML 都当图片。 */
export function isSvgBytes(bytes: Buffer): boolean {
  const head = bytes.subarray(0, 512).toString("utf8");
  return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)?(?:<svg[\s>]|<!DOCTYPE\s+svg[\s>])/i.test(head);
}

export function detectImageMime(bytes: Buffer): DetectedImageMime | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  if (bytes.length >= 6 && (bytes.subarray(0, 6).toString("ascii") === "GIF87a" || bytes.subarray(0, 6).toString("ascii") === "GIF89a")) return "image/gif";
  if (isSvgBytes(bytes)) return "image/svg+xml";
  return null;
}
/** 视频首帧：必须挤进内容长度限制，1280 对绝大多数视频模型已经够用 */
export const VIDEO_FRAME_PROFILE: EncodeProfile = { maxEdge: 1280, maxBytes: MAX_INLINE_FRAME_BYTES, quality: 90 };

/**
 * 多张图一起进视频请求体时的预算。
 *
 * `MAX_INLINE_MEDIA_CHARS` 是**所有** data URI 合计的上限（shared/types.ts，现 40 MiB 字符），
 * 而每张图 base64 后还会膨胀约 4/3。首尾帧 / 参考生视频一次要发 2~8 张。
 *
 * 以前这里硬编码 1.4M（对应早已作废的 1.4MB 旧限制），多张图会被压到每张不足 100KB；
 * 现在按真实预算均分，`maxBytes` 基本不再成为瓶颈，真正起作用的是下面的
 * `maxEdge` 与 `quality`。分摊逻辑保留，是为了万一预算再被调低时仍然安全。
 */
export function videoInlineProfile(count: number): EncodeProfile {
  const n = Math.max(1, count);
  if (n === 1) return VIDEO_FRAME_PROFILE;
  // 留 20% 余量给 JSON 结构、prompt 和其它字段；1.34 是 base64 的膨胀系数
  const perImage = Math.floor((MAX_INLINE_MEDIA_CHARS * 0.8) / n / 1.34);
  return {
    maxEdge: n >= 5 ? 768 : n >= 3 ? 960 : 1100,
    maxBytes: Math.max(48 * 1024, perImage),
    quality: 88,
  };
}

function extensionFor(mimeType: string) {
  if (mimeType.includes("jpeg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  return "png";
}

/** 与 `app.ts` 的 `/api/assets/:id/file` 同一套目录校验，别让相对路径跳出 base_dir */
export function assetAbsolutePath(db: AppDatabase, asset: Pick<AssetRow, "baseDir" | "relativePath">) {
  const baseDir = path.resolve(asset.baseDir);
  const absolutePath = path.resolve(baseDir, asset.relativePath);
  if (!absolutePath.startsWith(baseDir + path.sep)) return null;
  return absolutePath;
}

export function thumbAbsolutePath(db: AppDatabase, fileName: string) {
  const baseDir = path.resolve(db.thumbsDir);
  const absolutePath = path.resolve(baseDir, fileName);
  if (!absolutePath.startsWith(baseDir + path.sep)) return null;
  return absolutePath;
}

async function readFileOrNull(filePath: string | null): Promise<Buffer | null> {
  if (!filePath) return null;
  try {
    const bytes = await fs.readFile(filePath);
    return bytes.length ? bytes : null;
  } catch {
    return null;
  }
}

let webpDecoder: Promise<typeof import("@jsquash/webp/decode.js").default> | undefined;

async function loadWebpDecoder() {
  const { default: decodeWebp, init } = await import("@jsquash/webp/decode.js");
  // 桌面端的服务进程从磁盘加载 WASM，和解码模块一起离线分发。
  const wasmPath = createRequire(import.meta.url).resolve("@jsquash/webp/codec/dec/webp_dec.wasm");
  const wasmBinary = Uint8Array.from(await fs.readFile(wasmPath)).buffer;
  await init({ wasmBinary });
  return decodeWebp;
}

export async function decodeRasterImage(bytes: Buffer) {
  try {
    if (detectImageMime(bytes) === "image/webp") {
      const decodeWebp = await (webpDecoder ??= loadWebpDecoder());
      return Jimp.fromBitmap(await decodeWebp(Uint8Array.from(bytes).buffer));
    }
    return await Jimp.read(bytes);
  } catch {
    // 可能是视频、损坏的图，或 jimp 不认识的格式
    return null;
  }
}

/**
 * 缩略图落盘。
 *
 * 写进 `assets.thumb_path`（相对 thumbs/ 的文件名）而不是绝对路径：
 * 数据目录被整个搬走时缩略图要跟着走。
 */
const derivativeJobs = new Map<string, Promise<string | null>>();

async function writeRasterPreview(db: Pick<AppDatabase, "thumbsDir">, source: Buffer | (() => Promise<Buffer | null>), edge: number, quality: number, fileName: string) {
  const key = `${path.resolve(db.thumbsDir)}:${fileName}`;
  const pending = derivativeJobs.get(key);
  if (pending) return pending;
  const job = withImageWork(async () => {
    const input = typeof source === "function" ? await source() : source;
    if (!input || isSvgBytes(input)) return null;
    let output = await sharpJpegPreview(input, edge, quality);
    if (!output) {
      const dimensions = rasterDimensions(input);
      if (!dimensions || dimensions.pixels > legacyPreviewPixelLimit()) return null;
      try {
        const image = await decodeRasterImage(input);
        if (!image) return null;
        image.scaleToFit({ w: edge, h: edge });
        output = await image.getBuffer(JimpMime.jpeg, { quality });
      } catch {
        return null;
      }
    }
    if (!output) return null;
    const filePath = path.join(db.thumbsDir, fileName);
    const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    try {
      await fs.mkdir(db.thumbsDir, { recursive: true });
      await fs.writeFile(tempPath, output);
      await fs.rename(tempPath, filePath);
      return fileName;
    } catch {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      return null;
    }
  }).catch(() => null);
  derivativeJobs.set(key, job);
  try { return await job; }
  finally { derivativeJobs.delete(key); }
}

export async function writeThumbnail(db: Pick<AppDatabase, "thumbsDir">, assetId: string, source: Buffer): Promise<string | null> {
  return writeRasterPreview(db, source, THUMB_MAX_EDGE, THUMB_QUALITY, `${assetId}.jpg`);
}

export const ASSET_PREVIEW_MAX_EDGE = 2048;

const previewCache = new Map<string, Buffer>();
let previewBytes = 0;
const previewJobs = new Map<string, Promise<Buffer | null>>();
const thumbnailJobs = new Map<string, Promise<string | null>>();
const failedThumbnails = new Map<string, number>();

// Bound preheating independently of interactive preview requests.
let warming = 0;
export async function warmLargePreview(db: AppDatabase, asset: AssetRow, file: string) {
  if (warming >= 2 || db.isClosed) return;
  warming++;
  try {
    const handle = await fs.open(file, "r");
    const size = await handle.read(Buffer.alloc(65536), 0, 65536, 0)
      .then(({ buffer, bytesRead }) => rasterDimensions(buffer.subarray(0, bytesRead)))
      .finally(() => handle.close());
    if (!size || Math.max(size.width, size.height) <= ASSET_PREVIEW_MAX_EDGE) return;
    const preview = await readAssetPreview(db, asset);
    if (preview && !db.isClosed && db.getAsset(asset.id)) await ensureThumbnail(db, asset, preview);
  } finally { warming--; }
}

export async function readAssetPreview(db: AppDatabase, asset: AssetRow): Promise<Buffer | null> {
  const key = `${db.thumbsDir}:${asset.id}:${asset.sha256}`;
  const existing = previewCache.get(key);
  if (existing) {
    previewCache.delete(key);
    previewCache.set(key, existing);
    return existing;
  }
  const pending = previewJobs.get(key);
  if (pending) return pending;
  if (db.isClosed || thumbnailJobs.size + previewJobs.size >= 8) return null;
  const job = (async () => {
    const file = assetAbsolutePath(db, asset);
    if (!file) return null;
    const output = await withImageWork(async () => {
      return sharpJpegPreview(file, ASSET_PREVIEW_MAX_EDGE, 86, true);
    });
    if (!output || db.isClosed || !db.getAsset(asset.id)) return null;
    previewCache.set(key, output);
    previewBytes += output.length;
    while (previewBytes > 32 * 1024 * 1024 || previewCache.size > 48) {
      const oldest = previewCache.keys().next().value!;
      previewBytes -= previewCache.get(oldest)!.length;
      previewCache.delete(oldest);
    }
    return output;
  })().catch(() => null).finally(() => previewJobs.delete(key));
  previewJobs.set(key, job);
  return job;
}

/** 缓存缺失时按素材合并请求，失败短期内不重复解码。 */
export async function ensureThumbnail(db: AppDatabase, asset: AssetRow, preview?: Buffer): Promise<string | null> {
  if (asset.thumbPath) {
    const existing = await readFileOrNull(thumbAbsolutePath(db, asset.thumbPath));
    if (existing && detectImageMime(existing) === "image/jpeg") return asset.thumbPath;
  }
  if (!asset.mimeType.startsWith("image/") || asset.mimeType === "image/svg+xml" || db.isClosed) return null;
  const key = `${db.thumbsDir}:${asset.id}`;
  const pending = thumbnailJobs.get(key);
  if (pending) return pending;
  if ((failedThumbnails.get(key) ?? 0) > Date.now() || thumbnailJobs.size + previewJobs.size >= 8) return null;
  const job = (async () => {
    const sourcePath = assetAbsolutePath(db, asset);
    const fileName = sourcePath && await writeRasterPreview(db, preview ?? (async () => db.isClosed ? null : readFileOrNull(sourcePath)), THUMB_MAX_EDGE, THUMB_QUALITY, `${asset.id}.jpg`);
    if (!fileName) {
      if (failedThumbnails.size >= 256) failedThumbnails.delete(failedThumbnails.keys().next().value!);
      failedThumbnails.set(key, Date.now() + 60_000);
      return null;
    }
    if (db.isClosed || !db.getAsset(asset.id)) {
      await fs.rm(path.join(db.thumbsDir, fileName), { force: true }).catch(() => undefined);
      return null;
    }
    db.setAssetThumbPath(asset.id, fileName);
    return fileName;
  })().catch(() => null).finally(() => thumbnailJobs.delete(key));
  thumbnailJobs.set(key, job);
  return job;
}

/**
 * 当前画布的缩略图 data URI，喂给大脑（§11.2）。
 *
 * 用缩略图而不是原图：一张 4K 原图 base64 后有几 MB，既贵又慢，
 * 而「把背景换成雨夜」这个判断 512px 完全够用。
 */
export async function assetThumbDataUri(db: AppDatabase, asset: AssetRow): Promise<string | null> {
  const fileName = await ensureThumbnail(db, asset);
  if (!fileName) return null;
  const bytes = await readFileOrNull(thumbAbsolutePath(db, fileName));
  if (!bytes) return null;
  return `data:image/jpeg;base64,${bytes.toString("base64")}`;
}

/** 缩略图文件的字节流，`/api/assets/:id/thumb` 用它 */
export async function readThumbBytes(db: AppDatabase, asset: AssetRow): Promise<Buffer | null> {
  const fileName = await ensureThumbnail(db, asset);
  if (!fileName) return null;
  return readFileOrNull(thumbAbsolutePath(db, fileName));
}

export interface AssetVisionView {
  parts: BrainContentPart[];
  /** 至少附了一张实际画面 */
  loaded: boolean;
  /** 是多帧 GIF，已附抽样帧 */
  animated: boolean;
  frameCount?: number;
}

function formatSeconds(ms: number) {
  const seconds = ms / 1000;
  return Number.isInteger(seconds) ? `${seconds} 秒` : `${seconds.toFixed(1)} 秒`;
}

/**
 * 一张资产交给大脑“看”的内容块。
 *
 * 普通图片就是一张缩略图；多帧 GIF 会按时间抽几帧并明确写出总帧数和时长，
 * 这样大脑能判断“动作到底发没发生”，而不是把第一帧当成整段动画。
 * 单帧 GIF 会说明它是静态图，避免模型声称看到了动画。
 */
export async function assetVisionParts(
  db: AppDatabase,
  asset: AssetRow,
  label: string,
  maxFrames = GIF_VISION_MAX_FRAMES,
): Promise<AssetVisionView> {
  // 普通图片直接走缩略图，不为了探测格式去读整张原图
  const gifCandidate = asset.mimeType === "image/gif" || /\.gif$/i.test(asset.fileName);
  const original = gifCandidate ? await readFileOrNull(assetAbsolutePath(db, asset)) : null;
  if (original && detectImageMime(original) === "image/gif") {
    const gif = await readGifAnimation(original, maxFrames);
    if (gif) {
      if (gif.frameCount > 1) {
        const duration = gif.durationMs > 0 ? `，总时长约 ${formatSeconds(gif.durationMs)}` : "，帧延迟为 0，无法判断播放时长";
        const parts: BrainContentPart[] = [{
          type: "text",
          text: `${label}：动图 GIF，共 ${gif.frameCount} 帧${duration}。下面按时间顺序附 ${gif.frames.length} 个抽样帧；请以这些帧判断动作是否真的发生、画面是否在动，不要假设没附上的帧。`,
        }];
        for (const [position, frame] of gif.frames.entries()) {
          parts.push({
            type: "text",
            text: `第 ${position + 1}/${gif.frames.length} 个抽样帧（原第 ${frame.index + 1} 帧，约 ${(frame.timeMs / 1000).toFixed(1)} 秒）`,
          });
          parts.push({
            type: "image_url",
            image_url: { url: `data:image/jpeg;base64,${frame.jpeg.toString("base64")}` },
          });
        }
        return { parts, loaded: true, animated: true, frameCount: gif.frameCount };
      }
      const uri = await assetThumbDataUri(db, asset);
      if (uri) {
        return {
          parts: [
            { type: "text", text: `${label}：GIF 文件，但只有 1 帧，是静态图，不会动。` },
            { type: "image_url", image_url: { url: uri } },
          ],
          loaded: true,
          animated: false,
          frameCount: 1,
        };
      }
    }
  }

  const uri = await assetThumbDataUri(db, asset);
  if (!uri) return { parts: [{ type: "text", text: `${label}：读取失败，没有看到画面。` }], loaded: false, animated: false };
  return {
    parts: [
      { type: "text", text: label },
      { type: "image_url", image_url: { url: uri } },
    ],
    loaded: true,
    animated: false,
  };
}

/**
 * 把产物转成可以当参考图 / 视频首帧用的字节流。
 *
 * 体积够小就原样返回——重编码会掉画质，能不动就不动。
 * 超了就按 profile 重新编码，逐级降质量直到塞得进去。
 */
export async function prepareImageBytes(db: AppDatabase, asset: AssetRow, profile: EncodeProfile): Promise<EncodedImage | null> {
  const original = await readFileOrNull(assetAbsolutePath(db, asset));
  if (!original) return null;
  // 以字节为准：老资产可能声明 image/png、实际是 JPEG
  const actualMime = detectImageMime(original);
  // SVG 不是位图，不能当参考图 / 视觉输入；让下面的 Jimp 解码明确失败返回 null。
  if (actualMime && actualMime !== "image/gif" && actualMime !== "image/svg+xml" && original.length <= profile.maxBytes) {
    return { bytes: original, mimeType: actualMime, fileName: asset.fileName };
  }

  const image = await decodeRasterImage(original);
  if (!image) return null;
  const stem = asset.fileName.replace(/\.[^.]+$/, "").slice(0, 80) || "reference";
  // 先按 profile 定下画幅，再逐步降质量；一轮不行就缩画幅，最多试四次
  for (const [edge, quality] of [
    [profile.maxEdge, profile.quality],
    [profile.maxEdge, Math.round(profile.quality * 0.8)],
    [Math.round(profile.maxEdge * 0.7), Math.round(profile.quality * 0.85)],
    [Math.round(profile.maxEdge * 0.5), profile.quality],
  ] as Array<[number, number]>) {
    try {
      const attempt = image.clone();
      attempt.scaleToFit({ w: edge, h: edge });
      const bytes = await attempt.getBuffer(JimpMime.jpeg, { quality });
      if (bytes.length <= profile.maxBytes) {
        return { bytes, mimeType: "image/jpeg", fileName: `${stem}.${extensionFor("image/jpeg")}` };
      }
    } catch {
      // 换下一档参数再试
    }
  }
  // 全部档位都塞不下，返回最后一档——让 TaskRunner 的体积校验给出明确的错误，
  // 总比在这里返回 null、大脑看不出发生了什么要好
  try {
    const edge = Math.round(profile.maxEdge * 0.5);
    image.scaleToFit({ w: edge, h: edge });
    const bytes = await image.getBuffer(JimpMime.jpeg, { quality: 60 });
    return { bytes, mimeType: "image/jpeg", fileName: `${stem}.jpg` };
  } catch {
    return null;
  }
}

/** 首帧内联素材：data URI 形式，万相和 Seedance 的请求体都吃这个 */
export async function assetFrameDataUri(db: AppDatabase, asset: AssetRow): Promise<string | null> {
  const prepared = await prepareImageBytes(db, asset, VIDEO_FRAME_PROFILE);
  if (!prepared) return null;
  return `data:${prepared.mimeType};base64,${prepared.bytes.toString("base64")}`;
}
