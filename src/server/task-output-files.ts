import { loadSharp } from "./image-derivatives.js";
import { archiveAttempt, type PendingOutput } from "./output-recovery.js";
import { isImageAdapter } from "../shared/kinds.js";
import { seedreamLayerImages } from "./seedream-result.js";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import type { AppDatabase, DbChannel } from "./db.js";
import type { KeyStore } from "./key-store.js";
import type { AsyncResult } from "./async-providers.js";
import { applyAuth, extractAudioCandidates, extractImageCandidates, type ImageCandidate } from "./adapters.js";
import { AppError } from "./app-error.js";
import { safeFetch, safeFileName } from "./security.js";
import { audioExtensionForMime, extensionForMime, videoExtensionForMime, wavDurationSeconds } from "./task-media.js";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { detectImageMime, writeThumbnail } from "./vision.js";

const MAX_IMAGE_BYTES = 100 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const MAX_AUDIO_BYTES = 100 * 1024 * 1024;

export function imageOutputLimit(_channel: Pick<DbChannel, "adapterType">, _model: string, _imageSize?: string) {
  return MAX_IMAGE_BYTES;
}

export class TaskOutputFiles {
  constructor(
    private readonly db: Pick<AppDatabase, "assetsDir" | "thumbsDir" | "insertAsset">
      & Partial<Pick<AppDatabase, "getTaskRow" | "listAssets" | "insertDiagnostic" | "rememberOutput" | "forgetOutput">>,
    private readonly sessionKeys: Pick<KeyStore, "get">,
    private readonly prewarm?: (id: string, file: string) => Promise<void>,
  ) {}

  private attempt<T>(taskId: string, save: () => Promise<T>) {
    return archiveAttempt(save, (failure, started) => {
      const end = Date.now();
      try {
        this.db.insertDiagnostic?.({ taskId, request: null, response: null, durationMs: end - started, trace: {
          phase: failure.code === "ASSET_SAVE_FAILED" ? "save_result" : "download_result", outcome: "failed",
          startedAt: new Date(started).toISOString(), finishedAt: new Date(end).toISOString(),
          error: { code: failure.code, message: failure.message },
        } });
      } catch { /* preserve the original error */ }
    }, () => this.db.getTaskRow?.(taskId)?.status === "cancelled");
  }

  private counts(taskId: string, channel: DbChannel, returned: number, candidates: number, saved: number, duplicates: number, layers: boolean) {
    if (!isImageAdapter(channel.adapterType)) return;
    try {
      const task = this.db.getTaskRow?.(taskId);
      const requested = JSON.parse(task?.inputJson || "{}").count ?? 1;
      const body = JSON.parse(task?.effectiveJson || "{}");
      const sent = Number(body.n ?? body.generationConfig?.candidateCount ?? body.count ?? 1);
      const notes: string[] = [];
      if (layers) notes.push("按拆层结果逐层保存");
      else if (channel.adapterType === "midjourney") notes.push("拼图按单个文件归档");
      else {
        if (sent !== requested) notes.push("渠道请求张数与设置不同");
        if (returned < sent && candidates < sent) notes.push("上游返回不足");
        if (returned > candidates) notes.push("部分条目来源重复或无可用图片");
        if (candidates > returned) notes.push("单个条目中解析到多张图片");
        if (duplicates) notes.push("已合并相同图片内容");
        if (saved + duplicates < candidates) notes.push(saved >= 8 ? "达到单次归档上限" : "部分图片归档失败");
        if (saved !== requested && !notes.length) notes.push("实际归档张数与设置不同");
      }
      if (!notes.length && saved === 1) return;
      this.db.insertDiagnostic?.({ taskId, request: { 检查项: "图片数量", 任务设置张数: requested, 实际请求张数: sent },
        response: { 上游条目数: returned, 解析候选数: candidates, 内容重复数: duplicates, 本次确认归档数: saved,
          ...(notes.length ? { 提示: notes.join("，") + "。未自动重新生成。" } : {}) } });
    } catch { /* diagnostics must not affect task status */ }
  }

  async restore(taskId: string, outputs: PendingOutput[], channel: DbChannel) {
    const images = outputs.filter(item => item.image);
    if (images.length) await this.saveImages(taskId, images.map(item => item.image!), channel, images[0]!.layers, undefined, images.length, images);
    let failure: unknown;
    for (const item of outputs) {
      if (!item.result) continue;
      try { await this.saveResults(taskId, [item.result], channel, item.index); }
      catch (error) { failure = error; }
    }
    if (failure) throw failure;
    if (outputs.some(item => !item.image && !item.result && !this.db.listAssets?.(taskId).some(asset =>
      asset.fileName.startsWith(taskId + "-" + (item.index + 1) + ".") && asset.mimeType.startsWith("image/")))) {
      throw new AppError("ASSET_SAVE_FAILED", "部分内联产物没有可重新下载的地址，请到渠道找回原文件", 409);
    }
  }

  async saveSynchronous(taskId: string, payload: unknown, channel: DbChannel, prompt: string, seedreamLayers = false, outputLimit?: { model: string; imageSize?: string }) {
    // 同步音频：Gemini TTS 把 WAV 以 base64 内联在 generateContent 响应里
    const audioCandidates = extractAudioCandidates(payload);
    if (audioCandidates.length) {
      await this.attempt(taskId, () => this.saveAudios(taskId, audioCandidates.map((audio, index) => ({
        ...audio,
        kind: "audio" as const,
        title: audio.title ?? speechTitle(prompt, index),
      })), channel));
      return;
    }

    // Sync response: extract images immediately
    const images = seedreamLayers ? seedreamLayerImages(payload) : extractImageCandidates(payload);
    const envelope = payload as { data?: unknown; candidates?: unknown; output?: unknown } | null;
    const entries = [envelope?.data, envelope?.candidates, envelope?.output, payload].find(Array.isArray);
    const returned = entries?.length ?? images.length;
    if (images.length) {
      await this.saveImages(taskId, images, channel, seedreamLayers, outputLimit, returned);
      return;
    }

    this.counts(taskId, channel, returned, 0, 0, 0, seedreamLayers);
    throw new AppError("RESPONSE_PARSE_FAILED", "响应中没有找到可保存的产物", 502);
  }

  /**
   * 按产物类型落盘。
   *
   * 视频走 `saveVideos`，音乐/配音走 `saveAudios`。把分派放在这里，
   * 轮询器不用知道「视频怎么下载、音频怎么下载」。
   */
  async saveResults(taskId: string, results: AsyncResult[], channel: DbChannel, audioOffset = 0, outputLimit?: { model: string; imageSize?: string }) {
    const videos = results.filter((item) => item.kind === "video");
    const audios = results.filter((item) => item.kind === "audio");
    const images = results.filter((item) => item.kind === "image");
    for (const group of [videos, audios]) {
      const items = group.slice(0, 8).map((result, i) => {
        const index = audioOffset + i;
        const slot = result.kind + ":" + (result.remoteClipId || index);
        const item = { result, index, slot };
        if (/^https?:/i.test(result.url)) this.db.rememberOutput?.(taskId, slot, item);
        return item;
      });
      let failure: unknown;
      for (const { result, index, slot } of items) {
        const present = this.db.listAssets?.(taskId).some(asset => result.remoteClipId
          ? asset.remoteClipId === result.remoteClipId
          : asset.mimeType.startsWith(result.kind + "/") && asset.fileName.startsWith(taskId + "-" + (index + 1) + "."));
        try {
          if (!present) await this.attempt(taskId, () => result.kind === "video"
            ? this.saveVideos(taskId, [result], channel, index) : this.saveAudios(taskId, [result], channel, index));
          this.db.forgetOutput?.(taskId, slot);
        } catch (error) { failure = error; }
      }
      if (failure) throw failure;
    }
    if (images.length) await this.saveImages(taskId, images.map((item) => ({ url: item.url, mimeType: item.mimeType })), channel, false, outputLimit);
    if (!videos.length && !audios.length && !images.length) {
      throw new AppError("RESPONSE_PARSE_FAILED", "暂不支持保存这种产物", 502);
    }
  }

  private async saveVideos(taskId: string, videos: AsyncResult[], channel: DbChannel, offset: number) {
    // 目录在写盘和入库之间必须保持一致，取一次而不是每次读 getter
    const baseDir = this.db.assetsDir;
    let saved = 0;
    // 一次可能返回多个结果（n>1，或上游把同一段视频放在多个字段里）；全部保存，
    // 由展示层决定主产物，别再像以前那样只看第一个。
    for (const video of videos.slice(0, 8)) {
      const { bytes, contentType } = await this.fetchAssetBytes(video.url, channel, "视频");
      if (bytes.length > MAX_VIDEO_BYTES) throw new AppError("ASSET_TOO_LARGE", "视频超过 200 MB 限制", 502);
      const mimeType = video.mimeType ?? (contentType.startsWith("video/") ? contentType : undefined)
        ?? (video.url.toLowerCase().includes(".mov") ? "video/quicktime" : video.url.toLowerCase().includes(".webm") ? "video/webm" : "video/mp4");
      const extension = videoExtensionForMime(mimeType);
      const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
      const id = crypto.randomUUID();
      const fileName = safeFileName(`${taskId}-${offset + saved + 1}.${extension}`);
      const absolutePath = path.join(baseDir, fileName);
      await fs.writeFile(absolutePath, bytes);
      this.db.insertAsset({
        id, taskId, fileName, mimeType, byteSize: bytes.length,
        relativePath: fileName, baseDir, sha256, duration: video.duration,
      });
      saved += 1;
    }
    if (!saved) throw new AppError("RESPONSE_PARSE_FAILED", "没有可保存的视频", 502);
  }

  /**
   * 音乐一次返回多首（Suno 通常是 2 首），每首带一张封面。
   * 封面写进现有的 `thumb_path`，不再单独建一条图片 asset——否则历史里会多出
   * 一张「不是用户要的图」，删除/清空时也不好解释。
   */
  private async saveAudios(taskId: string, audios: AsyncResult[], channel: DbChannel, offset = 0) {
    const baseDir = this.db.assetsDir;
    let saved = 0;
    for (const audio of audios.slice(0, 8)) {
      const { bytes, contentType } = await this.fetchAssetBytes(audio.url, channel, "音频");
      if (bytes.length > MAX_AUDIO_BYTES) throw new AppError("ASSET_TOO_LARGE", "音频超过 100 MB 限制", 502);
      const mimeType = audio.mimeType ?? (contentType.startsWith("audio/") ? contentType : undefined)
        ?? (audio.url.toLowerCase().includes(".wav") ? "audio/wav"
          : audio.url.toLowerCase().includes(".mp3") ? "audio/mpeg"
            : "audio/mp4");
      // 第二道闸：图片 inlineData 被误判成音频时，宁可跳过也不写一条 .m4a 的图片
      if (!mimeType.startsWith("audio/")) continue;
      const extension = audioExtensionForMime(mimeType);
      const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
      const id = crypto.randomUUID();
      const fileName = safeFileName(`${taskId}-${offset + saved + 1}.${extension}`);
      const absolutePath = path.join(baseDir, fileName);
      await fs.writeFile(absolutePath, bytes);

      // 封面失败不影响音频本身：缩略图接口会 404，前端回落到通用音乐图标
      let thumbPath: string | null = null;
      if (audio.coverUrl) {
        try {
          const cover = await this.fetchAssetBytes(audio.coverUrl, channel, "音频封面", "image/*");
          if (cover.contentType.startsWith("image/") || !cover.contentType) {
            thumbPath = await writeThumbnail(this.db, id, cover.bytes);
          }
        } catch {
          // 封面是装饰，丢了不影响听歌
        }
      }

      const duration = audio.duration ?? (mimeType.includes("wav") ? wavDurationSeconds(bytes) : undefined);
      this.db.insertAsset({
        id, taskId, fileName, mimeType, byteSize: bytes.length,
        relativePath: fileName, baseDir, sha256, duration, thumbPath,
        title: audio.title,
        lyrics: audio.lyrics,
        timedLyrics: audio.timedLyrics,
        tags: audio.tags,
        remoteClipId: audio.remoteClipId,
      });
      saved += 1;
    }
    if (!saved) throw new AppError("RESPONSE_PARSE_FAILED", "没有可保存的音频", 502);
  }

  private async fetchAssetBytes(
    url: string,
    channel: DbChannel,
    label: string,
    accept = "*/*",
  ): Promise<{ bytes: Buffer; contentType: string }> {
    try {
      // Gemini TTS 把音频内联成 data URI；不把它当网络地址去 fetch
      if (url.startsWith("data:")) {
        const match = url.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
        if (!match) throw new AppError("ASSET_DOWNLOAD_FAILED", `${label}的 data URI 格式不合法`, 502);
        const contentType = match[1] ?? "";
        const bytes = match[2]
          ? Buffer.from(match[3] ?? "", "base64")
          : Buffer.from(decodeURIComponent(match[3] ?? ""), "utf8");
        return { bytes, contentType };
      }
      const headers = this.assetDownloadHeaders(url, channel, accept);
      const response = await safeFetch(url, { method: "GET", headers, signal: AbortSignal.timeout(300_000) }, { allowPrivateNetwork: channel.allowPrivateNetwork, publicRedirectHeaders: { Accept: headers.Accept, "User-Agent": headers["User-Agent"] } });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new AppError(
          "ASSET_DOWNLOAD_FAILED",
          `下载${label}失败：HTTP ${response.status}`,
          502,
        );
      }
      const contentType = response.headers.get("content-type") ?? "";
      const maximum = label === "视频" ? MAX_VIDEO_BYTES : MAX_AUDIO_BYTES;
      const chunks: Uint8Array[] = [];
      for await (const chunk of assetChunks(response, maximum, label)) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      if (!bytes.length || /^(text\/|application\/json)/i.test(contentType) || /^\s*(<html|<!doctype|\{)/i.test(bytes.toString("utf8", 0, 64))) {
        throw new AppError("ASSET_DOWNLOAD_FAILED", label + "响应内容异常", 502);
      }
      return { bytes, contentType };
    } catch (error) {
      if (error instanceof AppError) throw error;
      const failure = new AppError("ASSET_DOWNLOAD_FAILED", label + "下载失败", 502);
      failure.cause = error instanceof Error ? error.cause ?? error : undefined;
      throw failure;
    }
  }


  private async saveImages(taskId: string, images: ImageCandidate[], channel: DbChannel, seedreamLayers = false, outputLimit?: { model: string; imageSize?: string }, returned = images.length, restoring?: PendingOutput[]) {
    const baseDir = this.db.assetsDir;
    const maxImageBytes = imageOutputLimit(channel, outputLimit?.model ?? "", outputLimit?.imageSize);
    const existing = this.db.listAssets?.(taskId).filter(a => a.mimeType.startsWith("image/")) ?? [];
    const seenHashes = new Set(existing.map(a => a.sha256));
    let saved = existing.length;
    let duplicates = 0;
    let failure: unknown;
    const items = restoring ?? images.map((image, index) => ({ image, index, slot: "image:" + index, layers: seedreamLayers }));
    for (const item of items) {
      // No second copy of Base64 in memory or SQLite. Keep a marker for an interrupted inline write.
      this.db.rememberOutput?.(taskId, item.slot, item.image?.url && !item.image.base64
        ? item : { slot: item.slot, index: item.index });
    }
    for (const { image, index, slot } of items) {
      if (!seedreamLayers && saved >= 8) break;
      if (!image || this.db.getTaskRow?.(taskId)?.status === "cancelled") break;
      if (existing.some(a => a.fileName.startsWith(taskId + "-" + (index + 1) + "."))) {
        this.db.forgetOutput?.(taskId, slot);
        continue;
      }
      try {
        await this.attempt(taskId, async () => {
          const id = crypto.randomUUID();
          const temp = path.join(baseDir, "." + id + ".part");
          try {
            const { size, sha256, mimeType } = await this.resolveImage(image, channel, temp, maxImageBytes);
            if (!seedreamLayers && seenHashes.has(sha256)) { duplicates++; return; }
            const fileName = safeFileName(taskId + "-" + (index + 1) + "." + extensionForMime(mimeType));
            const file = path.join(baseDir, fileName);
            await fs.rename(temp, file);
            this.db.insertAsset({ id, taskId, fileName, mimeType, byteSize: size, relativePath: fileName, baseDir, sha256 });
            saved++;
            seenHashes.add(sha256);
            if (["image/png", "image/jpeg", "image/webp"].includes(mimeType)) {
              void this.prewarm?.(id, file).catch(() => undefined);
            }
          } finally { await fs.rm(temp, { force: true }).catch(() => undefined); }
        });
        this.db.forgetOutput?.(taskId, slot);
      } catch (error) { failure = error; }
    }
    if (restoring) {
      try {
        this.db.insertDiagnostic?.({ taskId, request: { 检查项: "图片恢复", 本次待恢复数: items.length },
          response: { 本次新增数: saved - existing.length, 累计归档数: saved, 内容重复数: duplicates } });
      } catch { /* diagnostics must not affect recovery */ }
    } else this.counts(taskId, channel, returned, images.length, saved, duplicates, seedreamLayers);
    if (failure && (seedreamLayers || saved < 8)) throw failure;
    if (!saved) throw new AppError("RESPONSE_PARSE_FAILED", "没有可保存的图片", 502);
  }

  /**
   * 下载产物用的请求头。
   *
   * 中转站自带的资产地址（形如 `https://gateway.example/v1/images/assets/<uuid>`）通常要带 key
   * 才肯给图，不带就是 403——用户看到的现象正是「响应体里明明有 url，却一直拿不到图片」。
   * 但 key **只能发给渠道自己那台主机**：产物地址也可能是公开的 OSS / CDN，
   * 往那儿带 Authorization 等于把密钥送给第三方。
   *
   * `query` 鉴权不在这里重放：那个类型要把 key 拼进 URL，而我们只是去取一个别人给的地址，
   * 拼错了反而会把地址弄坏。这类网关的资产地址一般本来就是公开的。
   */
  private assetDownloadHeaders(url: string, channel: DbChannel, accept: string): Record<string, string> {
    // 部分 CDN（Suno 的封面就是）对无 UA 的请求回 403，浏览器却能打开
    const headers: Record<string, string> = { Accept: accept, "User-Agent": "Mozilla/5.0" };
    if (channel.authType === "none" || channel.authType === "query") return headers;
    let host = "";
    let channelHost = "";
    try {
      host = new URL(url).host;
      channelHost = new URL(channel.baseUrl).host;
    } catch {
      return headers;
    }
    if (!host || host !== channelHost || new URL(url).protocol !== new URL(channel.baseUrl).protocol) return headers;
    const key = this.sessionKeys.get(channel.id) || (channel.secretEnv ? process.env[channel.secretEnv] : "");
    if (!key) return headers;
    applyAuth(url, headers, channel, key);
    return headers;
  }

  private async resolveImage(image: ImageCandidate, channel: DbChannel, source: string, maximum: number) {
    let mime = image.mimeType ?? "image/png";
    let chunks: AsyncIterable<Uint8Array>;
    try {
      if (image.base64) {
        chunks = decodeImage(image.base64, maximum);
      } else {
        if (!image.url) throw new AppError("ASSET_INVALID", "图片响应缺少 URL 或 Base64", 502);
        const headers = this.assetDownloadHeaders(image.url, channel, "image/*");
        const response = await safeFetch(image.url, { method: "GET", headers, signal: AbortSignal.timeout(120_000) },
          { allowPrivateNetwork: channel.allowPrivateNetwork, publicRedirectHeaders: { Accept: headers.Accept, "User-Agent": headers["User-Agent"] } });
        mime = (response.headers.get("content-type") ?? "application/octet-stream").split(";")[0];
        chunks = assetChunks(response, maximum, "图片");
      }
      const hash = crypto.createHash("sha256");
      let size = 0;
      await pipeline(async function* () {
        for await (const chunk of chunks) {
          size += chunk.length;
          if (size > maximum) throw tooLarge("图片", maximum);
          hash.update(chunk);
          yield chunk;
        }
      }, createWriteStream(source, { flags: "wx" }));
      if (!size) throw new AppError("ASSET_INVALID", "上游返回了空图片", 502);
      const file = await fs.open(source, "r");
      try {
        const { buffer, bytesRead } = await file.read(Buffer.alloc(4096), 0, 4096, 0);
        const detected = detectImageMime(buffer.subarray(0, bytesRead));
        const mimeType = detected ?? mime;
        const invalid = () => new AppError("ASSET_INVALID", "图片格式异常或文件不完整，请重新下载原产物", 502);
        if (detected === "image/png" || detected === "image/jpeg") {
          const trailer = Buffer.from(detected === "image/png" ? "0000000049454e44ae426082" : "ffd9", "hex");
          const tail = Buffer.alloc(Math.min(size, 65536));
          await file.read(tail, 0, tail.length, size - tail.length);
          if (!tail.includes(trailer)) throw invalid();
        }
        if (detected === "image/webp" && buffer.readUInt32LE(4) + 8 > size) throw invalid();
        const sharp = await loadSharp();
        if (sharp && detected !== "image/svg+xml") {
          const info = await sharp(source, { limitInputPixels: false }).metadata().catch(() => null);
          if (!info?.width || !info.height || !info.format || info.format === "pdf") throw invalid();
        } else if (!detected) throw invalid();
        if (/^\s*(<html|<!doctype|\{)/i.test(buffer.toString("utf8", 0, 64)) || !mimeType.startsWith("image/")) throw new AppError("ASSET_INVALID", "响应内容不是图片", 502);
        return { size, sha256: hash.digest("hex"), mimeType };
      } finally { await file.close(); }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.syscall && ["open", "write", "read", "close"].includes((error as NodeJS.ErrnoException).syscall!)) throw error;
      if (error instanceof AppError) throw error;
      const timedOut = error instanceof Error && /^(TimeoutError|AbortError)$/.test(error.name);
      const failure = new AppError("ASSET_DOWNLOAD_FAILED", timedOut ? "图片下载超时" : "图片下载失败：无法读取产物地址或响应内容", 502);
      failure.cause = error instanceof Error ? error.cause ?? error : undefined;
      throw failure;
    }
  }
}

// 对齐四字符编码组，避免创建完整的清洗字符串和解码 Buffer。
async function* decodeImage(input: string, maximum: number) {
  const start = /^data:image\/[^;]+;base64,/i.exec(input)?.[0].length ?? 0;
  const step = 256 * 1024;
  let carry = "";
  if (input.length - start > Math.ceil(maximum / 3) * 4 && !/\s/.test(input)) throw tooLarge("图片", maximum);
  for (let offset = start; offset < input.length; offset += step) {
    const text = carry + input.slice(offset, offset + step).replace(/\s/g, "");
    const end = offset + step >= input.length ? text.length : text.length - text.length % 4;
    carry = text.slice(end);
    if (!end) continue;
    const chunk = text.slice(0, end);
    if (end % 4 === 1 || /[^A-Za-z0-9+/_=-]/.test(chunk) || (chunk.includes("=") &&
      (offset + step < input.length || end % 4 !== 0 || !/^[^=]+={1,2}$/.test(chunk)))) {
      throw new AppError("ASSET_INVALID", "图片 Base64 编码不完整", 502);
    }
    const bytes = Buffer.from(chunk, "base64");
    yield bytes;
  }
}

function tooLarge(label: string, maximum: number) {
  return new AppError("ASSET_TOO_LARGE", `${label}超过 ${maximum / 1024 / 1024} MB 限制`, 502);
}

async function* assetChunks(response: Response, maximum: number, label: string) {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new AppError("ASSET_DOWNLOAD_FAILED", "下载" + label + "失败：HTTP " + response.status, 502);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new AppError("ASSET_DOWNLOAD_FAILED", `下载${label}失败：没有响应内容`, 502);
  try {
    if (Number(response.headers.get("content-length") ?? 0) > maximum) throw tooLarge(label, maximum);
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      size += value.length;
      if (size > maximum) throw tooLarge(label, maximum);
      yield value;
    }
  } finally { await reader.cancel().catch(() => undefined); }
}

/** TTS 没有歌名，用正文第一行的前几十个字当标题，历史里才分得清 */
function speechTitle(prompt: string, index: number) {
  const line = prompt.replace(/\s+/g, " ").trim();
  if (!line) return `语音 ${index + 1}`;
  return line.length > 40 ? `${line.slice(0, 40)}…` : line;
}
