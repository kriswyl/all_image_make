import { GEMINI_OMNI_VIDEO_ADAPTER, geminiOmniVideoParameters } from "../shared/gemini-omni-video.js";
import { resolveMinimaxMode, videoRatioIsAdaptive } from "../shared/video-modes.js";
import { normalizeAspectFields } from "../shared/channel-fields.js";
import { VIDEO_DEFAULTS } from "../shared/video-capabilities.js";
import { stat } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { DEFAULT_IMAGE_SIZE, MAX_INLINE_MEDIA_CHARS, normalizeImageSize, VIDEO_MEDIA_FIELDS } from "../shared/types.js";
import { isImageAdapter, isVideoAdapter } from "../shared/kinds.js";
import type { GenerationInput, RequestDiagnosticTrace, Task } from "../shared/types.js";
import { fetchTimedLyrics, lyricsAlignSpec } from "./lyrics-align.js";
import type { SunoTaskMeta } from "../shared/suno.js";
import { SEEDREAM_ADAPTER, SEEDREAM_DEFAULT_WATERMARK, seedreamSize } from "../shared/seedream.js";
import { seedreamResultMeta } from "./seedream-result.js";
import type { AppDatabase, DbChannel } from "./db.js";
import type { PendingOutput } from "./output-recovery.js";
import { archiveFailed, canRecoverVideoSubmission, type TaskPatch, type TaskRow } from "./db-tasks.js";
import {
  RemoteApiError,
  applyAuth,
  buildGenerationRequest,
  buildWanMedia,
  extractImageCandidates, requestForDiagnostic,
  sendPreparedRequest,
} from "./adapters.js";
import {
  asyncProviderSpec,
  extractAsyncTaskId,
  nextPollDelay,
  readRetryAfter,
  sunoRemoteIds,
  type AsyncProviderSpec,
  type AsyncResult,
} from "./async-providers.js";
import { joinEndpoint, redact, safeFetch } from "./security.js";
import type { KeyStore } from "./key-store.js";
import { AppError } from "./app-error.js";
import { uploadReferenceMedia, type ReferenceMediaUpload, type ReferenceVideoUpload } from "./reference-video.js";
import { TaskInputFiles, type MaskImageUpload, type ReferenceImageUpload, type StoredGenerationInput } from "./task-input-files.js";
import { TaskOutputFiles } from "./task-output-files.js";
import { archiveConversationAssets } from "./workspace-assets.js";
import { isVideoBodySizeRejection, prepareVideoReferenceImages } from "./video-reference-images.js";

export type { MaskImageUpload, ReferenceImageUpload } from "./task-input-files.js";
export { audioExtension, audioExtensionForMime, extensionForMime, matchesImageSignature, videoExtensionForMime, wavDurationSeconds } from "./task-media.js";

export { AppError } from "./app-error.js";

/**
 * 应用侧内联素材预算（40 MiB 字符，见 `shared/types.ts`）。
 *
 * base64 约放大 4/3，所以约等于 30 MiB 原始素材。网关实测能收 50 MiB，
 * 因此这不是上游硬限制，只是「超限时立刻说清原因」的自我阈值。
 */

/** 轮询节奏可被环境变量覆盖，测试里用短间隔跑完整个提交流程 */
const POLL_DELAY_OVERRIDE_MS = (() => {
  const raw = Number(process.env.VIDEO_POLL_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 0 ? Math.max(1, raw) : undefined;
})();

/**
 * gemini-content 要求 `generationConfig.imageConfig.imageSize` 必填，缺了上游直接 400
 * （`Unsupported resolution: check the imageSize parameter`）。这里补上默认值。
 *
 * **为什么补在这一层而不是适配器或 Agent 工具里**：适配器是无 db 的纯函数，拿不到设置；
 * 而 Agent 工具只是 `POST /api/generations` 的一个调用方——生图工作台走的是同一条路，
 * 有完全一样的毛病。补在 `create()` 里，Agent、工作台、重试、崩溃恢复一次全修好。
 *
 * 请求方明确写了的原样发出去（上游不认就让补救重试去兜），只有**我们自己补的**才洗干净：
 * 落库的是设置表里那个字符串，可能是手写的脏值。
 *
 * @param defaultSize 设置里的 `geminiImageSize`；空/非法就退回 DEFAULT_IMAGE_SIZE
 */
export function resolveImageSize(
  adapterType: string,
  requested: string | undefined,
  defaultSize?: string | null,
): string | undefined {
  if (requested) return requested;
  if (adapterType !== "gemini-content") return undefined;
  return normalizeImageSize(defaultSize) ?? DEFAULT_IMAGE_SIZE;
}


/** 任务的终态。Agent 的 `waitFor` 和续跑都盯着这一份 */
export const TERMINAL_TASK_STATUSES = ["succeeded", "failed", "cancelled", "expired"] as const;

export function isTerminalStatus(status: string): boolean {
  return (TERMINAL_TASK_STATUSES as readonly string[]).includes(status);
}

export interface TaskEvent {
  kind: "progress" | "finished";
  task: Task;
}

export type TaskListener = (event: TaskEvent) => void;

type TaskRunnerStore = Pick<AppDatabase,
  | "assetsDir" | "inputsDir" | "thumbsDir" | "getChannel" | "getSetting"
  | "createTask" | "getTaskRow" | "getTaskView" | "updateTask" | "listPendingTasks"
  | "taskHasConversationReferences" | "insertAsset" | "insertDiagnostic" | "updateDiagnostic"
  | "getConversation" | "localWorkspaces" | "appendMessage" | "listAssets"
> & Partial<Pick<AppDatabase, "markRecovery" | "hasRecovery" | "pruneOutputs" | "pendingOutputs" | "listDiagnostics" | "rememberOutput" | "forgetOutput">>;

export class TaskRunner {
  private readonly running = new Set<string>();
  /**
   * 任务事件订阅者。
   *
   * 只加这一个出口、不改动已有的写库流程：生成历史页照旧靠轮询，
   * Agent 用它等图片任务结束、把视频进度推给对话界面。
   */
  private readonly listeners = new Set<TaskListener>();

  private readonly inputFiles: TaskInputFiles;
  private readonly outputFiles: TaskOutputFiles;

  constructor(private readonly db: TaskRunnerStore, private readonly sessionKeys: KeyStore, prewarm?: (id: string, file: string) => Promise<void>) {
    this.inputFiles = new TaskInputFiles(db.inputsDir);
    this.outputFiles = new TaskOutputFiles(db, sessionKeys, prewarm);
  }

  private async archiveOutputs(taskId: string) {
    const conversationId = this.db.getTaskRow(taskId)?.ownerConversationId;
    if (conversationId) await archiveConversationAssets(this.db, conversationId, "生成", this.db.listAssets(taskId));
  }

  onTaskEvent(listener: TaskListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  announceMcpImport(id: string) {
    const task = this.db.getTaskView(id);
    if (task?.viaMcp && task.origin === "upload") this.emitEvent({kind:"finished",task});
  }

  private emitEvent(event: TaskEvent) {
    for (const listener of this.listeners) {
      // 订阅者自己的异常不能反过来把任务跑挂
      try {
        listener(event);
      } catch {
        // 忽略
      }
    }
  }

  /** 写库 + 广播，所有状态变更都从这里走，事件就不会漏 */
  private updateTask(taskId: string, patch: TaskPatch) {
    if (patch.status === "failed" && /^ASSET_/.test(patch.errorCode ?? "")) {
      const count = this.db.listAssets(taskId).length;
      if (count) patch = { ...patch, errorCode: "ASSET_PARTIAL", errorMessage: "已保存 " + count + " 份，仅需恢复缺失产物。" + patch.errorMessage };
    }
    this.db.updateTask(taskId, patch);
    const task = this.db.getTaskView(taskId);
    if (task) this.emitEvent({ kind: isTerminalStatus(task.status) ? "finished" : "progress", task });
  }

  /**
   * 等一个任务进入终态。
   *
   * 图片生成是同步请求，Agent 直接等完再回话最省事：拿到真实产物后大脑才能说
   * 「画好了」，画布指针也才能在同一轮内挪过去（§10.1）。视频不能这么等，
   * 那条路走 `create()` + `async: true`，靠完成事件续跑（§12.2）。
   */
  async waitFor(taskId: string, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Task> {
    const { timeoutMs = 15 * 60_000, signal } = options;
    const current = this.db.getTaskView(taskId);
    if (!current) throw new AppError("TASK_NOT_FOUND", "任务不存在", 404);
    if (isTerminalStatus(current.status)) return current;

    return new Promise<Task>((resolve, reject) => {
      const cleanup = () => {
        this.listeners.delete(onEvent);
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      const onEvent = (event: TaskEvent) => {
        if (event.task.id !== taskId || event.kind !== "finished") return;
        cleanup();
        resolve(event.task);
      };
      const onAbort = () => {
        cleanup();
        reject(new AppError("TASK_ABORTED", "已取消等待", 499));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new AppError("TASK_WAIT_TIMEOUT", "等待生成结果超时", 504));
      }, timeoutMs);
      this.listeners.add(onEvent);
      signal?.addEventListener("abort", onAbort, { once: true });
      // 订阅之前任务可能已经结束，事件早就发过了，必须再查一次
      const settled = this.db.getTaskView(taskId);
      if (settled && isTerminalStatus(settled.status)) {
        cleanup();
        resolve(settled);
      }
    });
  }

  async create({ referenceVideoUpload, referenceVideoUploads, referenceVideoUploadChannelVersion, referenceAudioUpload, referenceAudioUploads, ...input }: GenerationInput & {
    referenceVideoUpload?: ReferenceVideoUpload;
    /** 多段参考视频（Seedance）；单段入参仍然接受，画布与脚本还在用 */
    referenceVideoUploads?: ReferenceVideoUpload[];
    referenceVideoUploadChannelVersion?: string;
    /** Seedance 参考音频；与参考视频一样，提交前才上传换 URL。 */
    referenceAudioUpload?: ReferenceMediaUpload;
    referenceAudioUploads?: ReferenceMediaUpload[];
  }, uploads: ReferenceImageUpload[] = [], maskUpload?: MaskImageUpload, libraryScope: "public" | "conversation" = "public", ownerConversationId?: string, agentOperationId?: string, assignedId?: string): Promise<Task> {
    const channel = this.db.getChannel(input.channelId);
    if (!channel || !channel.enabled) throw new AppError("CHANNEL_NOT_FOUND", "渠道不存在或未启用", 404);
    if (referenceVideoUploadChannelVersion && channel.updatedAt !== referenceVideoUploadChannelVersion) {
      throw new AppError("CONFIRMATION_STALE", "参考视频的渠道配置已改变，请重新发起并确认", 409);
    }
    if (channel.adapterType !== "midjourney") delete input.midjourneyVersion;
    if (!channel.models.includes(input.model)) throw new AppError("MODEL_NOT_FOUND", "该模型不在渠道模型列表中", 400);
    const musicPromptOptional = channel.adapterType === "suno-music" && (input.musicMode === "sound" || input.musicMode === "mashup");
    if (!input.prompt.trim() && !musicPromptOptional) throw new AppError("INVALID_INPUT", "提示词不能为空", 400);
    if (input.prompt.length > 20000) throw new AppError("INVALID_INPUT", "提示词不能超过 20000 个字符", 400);
    const rawSize = JSON.stringify(input.rawParameters ?? {}).length;
    if (rawSize > 65536) throw new AppError("INVALID_INPUT", "高级参数不能超过 64 KB", 400);
    if (channel.adapterType === GEMINI_OMNI_VIDEO_ADAPTER) {
      try {
        const settings = geminiOmniVideoParameters({ ...input, aspectRatio: normalizeAspectFields(channel.adapterType, input).aspectRatio });
        input.duration = Number(settings.seconds);
        input.resolution = settings.resolution;
        input.aspectRatio = settings.aspect_ratio;
      } catch (error) { throw new AppError("INVALID_INPUT", error instanceof Error ? error.message : "Gemini Omni 视频参数无效", 400); }
    }
    if (channel.adapterType === "minimax-video") {
      const mode = input.minimaxVideoMode ?? resolveMinimaxMode(input.minimaxVideoMedia,
        (referenceVideoUpload ? 1 : 0) + (referenceVideoUploads?.length ?? 0));
      const defaults = VIDEO_DEFAULTS["minimax-video"]!;
      input.minimaxVideoMode = mode;
      input.resolution ??= defaults.resolution;
      input.duration ??= defaults.duration;
      input.ratio = normalizeAspectFields(channel.adapterType, input).ratio;
      if (videoRatioIsAdaptive(channel.adapterType, input.model, mode)) input.ratio = "adaptive";
      if (mode === "text-to-video" && (!input.ratio || input.ratio === "adaptive")) input.ratio = "16:9";
      input.audio = undefined;
    }
    const inlineMediaChars = inlineMediaSize(input);
    if (inlineMediaChars > MAX_INLINE_MEDIA_CHARS) {
      throw new AppError(
        "INVALID_INPUT",
        `内联素材合计约 ${(inlineMediaChars / 1024 / 1024).toFixed(1)} MB，超出 ${MAX_INLINE_MEDIA_CHARS / 1024 / 1024} MB 预算，请使用更小的素材或公网地址`,
        400,
      );
    }
    if (channel.adapterType === SEEDREAM_ADAPTER) {
      if ((input.count ?? 1) !== 1) throw new AppError("IMAGE_BATCH_REQUIRED", "豆包生图每次请求只生成一张，请使用单图拆单批量入口", 400);
      try { input.size = seedreamSize({ ...input, aspectRatio: normalizeAspectFields(channel.adapterType, input).aspectRatio }); }
      catch (error) { throw new AppError("INVALID_IMAGE_SIZE", error instanceof Error ? error.message : "豆包生图尺寸无效", 400); }
      input.aspectRatio = undefined;
      input.ratio = undefined;
      input.imageSize = undefined;
      input.watermark ??= SEEDREAM_DEFAULT_WATERMARK;
    }
    // 补默认值要早于落库：落进 tasks.input 的那份才是重试 / 崩溃恢复会重放的
    input.imageSize = resolveImageSize(channel.adapterType, input.imageSize,
      input.bananaOptions?.layers === "svg" ? "2K" : this.db.getSetting("geminiImageSize"));
    const id = assignedId ?? crypto.randomUUID();
    const stored = await this.inputFiles.persist(id, input, channel, {
      images: uploads, mask: maskUpload,
      videos: [...(referenceVideoUpload ? [referenceVideoUpload] : []), ...(referenceVideoUploads ?? [])],
      audios: [...(referenceAudioUpload ? [referenceAudioUpload] : []), ...(referenceAudioUploads ?? [])],
    });
    if (referenceVideoUploadChannelVersion) stored.input.referenceVideoUploadChannelVersion = referenceVideoUploadChannelVersion;
    try {
      this.db.createTask({ id, channelId: channel.id, model: input.model, prompt: input.prompt, input: stored.input, libraryScope, ownerConversationId, agentOperationId });
    } catch (error) {
      await stored.rollback();
      throw error;
    }
    queueMicrotask(() => void this.run(id));
    return this.db.getTaskView(id)!;
  }

  async run(taskId: string) {
    if (this.running.has(taskId)) return;
    this.running.add(taskId);
    let phase: "prepare" | "upstream" | "poll" | "result" = "prepare";
    let phaseStartedAt = Date.now();
    try {
      const task = this.requireTask(taskId);
      const channel = this.requireChannel(task.channelId);
      const stored = JSON.parse(task.inputJson) as StoredGenerationInput;
      if (stored.referenceVideoUploadChannelVersion && channel.updatedAt !== stored.referenceVideoUploadChannelVersion) {
        throw new AppError("CONFIRMATION_STALE", "参考视频的渠道配置已改变，请重新发起并确认", 409);
      }
      const { input, videos: storedVideos, audios: storedAudios } = await this.inputFiles.restore(stored);
      const current = this.db.getTaskRow(taskId);
      if (!current || current.status === "cancelled") return;
      const key = this.resolveKey(channel);
      this.updateTask(taskId, { status: "validating", startedAt: task.startedAt ?? new Date().toISOString(), errorCode: null, errorMessage: null });
      const preparing = () => this.db.getTaskRow(taskId)?.status === "validating";
      let imagePlan = await prepareVideoReferenceImages(channel, input, preparing);
      if (!preparing()) return;
      for (const stored of storedVideos) {
        const file = await this.inputFiles.readReferenceVideo(stored);
        const url = await uploadReferenceMedia(channel, this.sessionKeys, file, "video", input.model);
        if (this.db.getTaskRow(taskId)?.status !== "validating") return;
        if (channel.adapterType === "kling-video") {
          input.klingVideoMedia = [...(input.klingVideoMedia ?? []), { type: "video", url }];
        } else if (channel.adapterType === "wan-video") {
          input.wanVideoMedia = [...buildWanMedia(input), { type: "reference_video", url }];
        } else if (channel.adapterType === "minimax-video") {
          input.minimaxVideoMedia = [...(input.minimaxVideoMedia ?? []), { type: "video", url }];
        } else if (channel.adapterType === "seedance-video") {
          input.seedanceVideoMedia = [...(input.seedanceVideoMedia ?? []), { type: "video_url", url, role: "reference_video" }];
        } else {
          throw new AppError("REFERENCE_VIDEO_UNSUPPORTED", "当前渠道不支持此参考视频", 400);
        }
      }
      for (const stored of storedAudios) {
        const file = await this.inputFiles.readReferenceAudio(stored);
        const url = await uploadReferenceMedia(channel, this.sessionKeys, file, "audio");
        if (this.db.getTaskRow(taskId)?.status !== "validating") return;
        if (channel.adapterType !== "seedance-video") {
          throw new AppError("REFERENCE_AUDIO_UNSUPPORTED", "当前渠道不支持参考音频", 400);
        }
        input.seedanceVideoMedia = [...(input.seedanceVideoMedia ?? []), { type: "audio_url", url, role: "reference_audio" }];
      }
      const fitted = await imagePlan?.fit(key, this.sessionKeys, preparing);
      if (!preparing()) return;
      let attemptCount = task.attemptCount;
      const send = (prepared: ReturnType<typeof buildGenerationRequest>, imageTrace?: RequestDiagnosticTrace["referenceImages"]) => {
        const effectiveBody = requestForDiagnostic(prepared).body ?? {};
        this.updateTask(taskId, { status: "submitting", effectiveJson: JSON.stringify(effectiveBody), attemptCount: ++attemptCount,
          ...(channel.adapterType === SEEDREAM_ADAPTER ? { remoteMeta: "{}" } : {}),
        });
        phase = "upstream";
        return this.sendWithDiagnostic(taskId, prepared, isImageAdapter(channel.adapterType), imageTrace);
      };
      const submit = async () => {
        try {
          return await send(fitted?.request ?? buildGenerationRequest(channel, input, key), fitted?.trace);
        } catch (error) {
          if (!imagePlan || !isVideoBodySizeRejection(error) || this.db.getTaskRow(taskId)?.status !== "submitting") throw error;
          phase = "prepare";
          phaseStartedAt = Date.now();
          this.updateTask(taskId, { status: "validating" });
          const fallback = await imagePlan.fit(key, this.sessionKeys, preparing, true);
          if (!preparing()) return;
          if (!fallback) {
            phase = "upstream";
            throw new AppError("UPSTREAM_BODY_TOO_LARGE", "渠道拒绝了过大的请求，请减少参考素材体积后再提交", 413);
          }
          return send(fallback.request, fallback.trace);
        } finally {
          imagePlan = undefined;
        }
      };
      const result = await submit().catch(error => {
        if (isVideoAdapter(channel.adapterType) && isVideoBodySizeRejection(error)) {
          throw new AppError("UPSTREAM_BODY_TOO_LARGE", "渠道拒绝了过大的请求，请减少参考素材体积后再提交", 413);
        }
        const hasExternalVideo = !storedVideos.length && (input.wanVideoMedia?.some(item => item.type === "reference_video") || input.klingVideoMedia?.some(item => item.type === "video") || input.seedanceVideoMedia?.some(item => item.type === "video_url") || input.minimaxVideoMedia?.some(item => item.type === "video"));
        if (hasExternalVideo && error instanceof RemoteApiError && /expired|过期/i.test(error.message)) {
          throw new AppError("REFERENCE_VIDEO_URL_EXPIRED", "参考视频链接已过期，请在视频生成页重新选择原视频或填写新链接", 400);
        }
        const transportInterrupted = error instanceof AppError && ["REQUEST_TIMEOUT", "REQUEST_NETWORK_ERROR"].includes(error.code);
        const videoGatewayInterrupted = isVideoAdapter(channel.adapterType) && error instanceof RemoteApiError
          && (error.status === 502 || error.status === 504 || (error.status === 500 && /(?:502 Bad Gateway|504 Gateway Time-?out)/i.test(error.message)));
        if (videoGatewayInterrupted || ((task.agentOperationId || channel.adapterType === "suno-music" || isVideoAdapter(channel.adapterType)) && transportInterrupted)) {
          throw new AppError("SUBMISSION_UNKNOWN", "生成请求在返回结果前断开，上游可能已接收，请先到渠道核对任务", 409);
        }
        throw error;
      });

      // 用户在请求飞行中点了停止：结果不再落库，也不要把它改回 succeeded
      if (!result || this.db.getTaskRow(taskId)?.status !== "submitting") return;

      // 异步厂商（视频 / 音乐）：提交响应里拿远端 id，交给统一的轮询器
      const spec = asyncProviderSpec(channel.adapterType);
      const sunoIds = channel.adapterType === "suno-music" ? sunoRemoteIds(result.payload) : [];
      const asyncTaskId = sunoIds[0] ?? (spec ? (spec.extractTaskId?.(result.payload) ?? extractAsyncTaskId(result.payload)) : null);

      if (spec && asyncTaskId) {
        // 先记下上游 task id：进程重启后靠它接着轮询，而不是把任务判死
        this.updateTask(taskId, {
          remoteTaskId: asyncTaskId,
          ...(sunoIds.length ? { remoteMeta: JSON.stringify({ suno: { remoteIds: sunoIds } }) } : {}),
        });
        phase = "poll";
        await this.pollAsyncTask(taskId, asyncTaskId, channel, key, spec);
        return;
      }

      if (channel.adapterType === "suno-music") {
        throw new AppError("SUBMISSION_UNKNOWN", "渠道未返回可查询的任务 ID，请先核对渠道记录", 409);
      }
      phase = "result";
      phaseStartedAt = Date.now();
      if (channel.adapterType === SEEDREAM_ADAPTER) {
        const references = input.referenceImages?.length ?? (input.referenceImage ? 1 : 0);
        this.updateTask(taskId, { remoteMeta: JSON.stringify({ seedream: seedreamResultMeta(result.payload, references) }) });
      }
      await this.outputFiles.saveSynchronous(taskId, result.payload, channel, input.prompt,
        channel.adapterType === SEEDREAM_ADAPTER && input.seedreamOptions?.layerDecomposition === true,
        { model: input.model, imageSize: input.imageSize })
        .finally(() => this.archiveOutputs(taskId));
      if (this.db.getTaskRow(taskId)?.status !== "submitting") return;
      this.updateTask(taskId, { status: "succeeded", progress: 100, finishedAt: new Date().toISOString() });
    } catch (error) {
      /**
       * 收尾写库本身也可能失败：应用退出或测试清理会先关数据库，而任务还在飞。
       * 这时没有可写的任务记录，静默结束即可，不能让一个已经失败的任务再抛一次未捕获异常。
       */
      try {
        const current = this.db.getTaskRow(taskId);
        if (current && current.status !== "cancelled") {
          const normalized = normalizeError(error);
          if (phase === "prepare" || phase === "result") {
            const failedPhase = phase === "prepare" ? "prepare"
              : normalized.code === "RESPONSE_PARSE_FAILED" ? "parse_result"
              : normalized.code === "ASSET_DOWNLOAD_FAILED" ? "download_result" : "save_result";
            if (!normalized.code.startsWith("ASSET_")) this.recordDiagnosticFailure(taskId, failedPhase, phaseStartedAt, normalized, error);
          }
          this.updateTask(taskId, { status: "failed", errorCode: normalized.code, errorMessage: normalized.message, finishedAt: new Date().toISOString() });
        }
      } catch {
        // 数据库已关闭，任务记录不再可写
      }
    } finally {
      this.running.delete(taskId);
    }
  }

  cancel(taskId: string) {
    const task = this.requireTask(taskId);
    if (["succeeded", "failed", "cancelled", "expired"].includes(task.status)) return this.db.getTaskView(taskId)!;
    this.updateTask(taskId, { status: "cancelled", finishedAt: new Date().toISOString() });
    return this.db.getTaskView(taskId)!;
  }

  async retry(taskId: string, explicitRegeneration = false) {
    const task = this.requireTask(taskId);
    if (canRecoverVideoSubmission(task, this.db.getChannel(task.channelId)?.adapterType)) {
      throw new AppError("SUBMISSION_UNKNOWN", "上游可能已接收该任务，请先到渠道核对。已有任务 ID 可在请求诊断中找回视频", 409);
    }
    if (task.errorCode === "SUBMISSION_UNKNOWN") throw new AppError("SUBMISSION_UNKNOWN", "上游可能已接收该任务，请先到渠道核对提交结果", 409);
    if (!isTerminalStatus(task.status)) throw new AppError("TASK_IN_FLIGHT", "任务正在处理，请等待结果", 409);
    if (task.errorCode === "VIDEO_TIMEOUT" || this.canRestoreOutput(task)) return this.continuePolling(taskId);
    if (!explicitRegeneration && (this.db.hasRecovery?.(taskId) || (task.errorCode === "SERVICE_RESTARTED" && this.db.listAssets(taskId).length))) {
      if (task.status === "succeeded") return this.db.getTaskView(taskId)!;
      throw new AppError("TASK_NOT_RESUMABLE", "该任务已尝试恢复，未重新生成。请核对原任务后明确选择重新生成。", 409);
    }
    const stored = JSON.parse(task.inputJson) as StoredGenerationInput;
    const { input, videos: storedVideos, audios: storedAudios } = await this.inputFiles.restore(stored);
    const referenceVideoUploads = [];
    for (const file of storedVideos) referenceVideoUploads.push(await this.inputFiles.readReferenceVideo(file));
    const referenceAudioUploads = [];
    for (const file of storedAudios) referenceAudioUploads.push(await this.inputFiles.readReferenceAudio(file));
    const privateTask = task.libraryScope === "conversation" || (task.libraryScope === "legacy" && this.db.taskHasConversationReferences(task.id));
    return this.create({
      ...input, referenceVideoUploads, referenceAudioUploads, referenceVideoUploadChannelVersion: stored.referenceVideoUploadChannelVersion,
    }, [], undefined, privateTask ? "conversation" : "public", task.ownerConversationId ?? undefined);
  }

  private canRestoreOutput(task: TaskRow) {
    return archiveFailed(task, this.db.getChannel(task.channelId)?.adapterType);
  }

  // Only query the original remote IDs. Never fall back to the submit path.
  private async refreshOutput(task: TaskRow, channel: DbChannel, item: PendingOutput): Promise<PendingOutput | undefined> {
    const spec = asyncProviderSpec(channel.adapterType);
    if (!spec || !task.remoteTaskId) return;
    const key = this.resolveKey(channel);
    const suno = this.db.getTaskView(task.id)?.remoteMeta?.suno;
    const ids = suno?.remoteIds?.length ? suno.remoteIds : [task.remoteTaskId];
    for (const id of ids) {
      if (this.db.getTaskRow(task.id)?.status !== "running") return;
      const path = joinEndpoint(channel.baseUrl, spec.pollPath(id));
      const headers: Record<string, string> = suno ? { Accept: "application/json", "New-Api-User": "1" } : videoPollHeaders(channel, key);
      const url = suno ? applyAuth(path, headers, channel, key) : path;
      const { response, payload } = await readVideoPoll(url, headers, channel, 15_000);
      if (!response.ok) continue;
      const result = payload as { output?: { last_frame_url?: string }; last_frame_url?: string };
      const candidates = spec.extractResults(payload).filter(r => r.kind === (item.result?.kind ?? "image"));
      const clip = item.result?.remoteClipId;
      const fresh = item.optionalTail ? result?.output?.last_frame_url ?? result?.last_frame_url
        : (clip ? candidates.find(r => r.remoteClipId === clip) : candidates[item.index])?.url;
      if (!fresh || !/^https?:\/\//i.test(fresh) || fresh === (item.result?.url ?? item.image?.url)) continue;
      return item.result ? { ...item, result: { ...item.result, url: fresh } } : { ...item, image: { ...item.image, url: fresh } };
    }
  }

  private async restorePending(task: TaskRow, channel: DbChannel, pending: PendingOutput[]) {
    let failure: unknown;
    const running = () => this.db.getTaskRow(task.id)?.status === "running";
    for (const item of pending.slice().sort((a,b) => Number(!!a.optionalTail) - Number(!!b.optionalTail))) {
      if (!running() || (item.optionalTail && failure)) break;
      try {
        try {
          await this.outputFiles.restore(task.id, [item], channel);
        } catch (error) {
          if (!(error instanceof AppError) || !/HTTP (403|404|410)\b/.test(error.message) || !task.remoteTaskId) throw error;
          const fresh = await this.refreshOutput(task, channel, item).catch(() => undefined);
          if (!fresh || !running()) throw error;
          await this.outputFiles.restore(task.id, [fresh], channel);
        }
      } catch (error) {
        if (item.optionalTail && this.db.listAssets(task.id).some(a => a.mimeType.startsWith("video/"))) {
          const meta = this.db.getTaskView(task.id)?.remoteMeta;
          this.updateTask(task.id, { remoteMeta: JSON.stringify({ ...meta, happyWan: { warning: "视频已保存，尾帧下载失败。" } }) });
        } else failure = error;
      }
    }
    if (failure) throw failure;
  }

  private async restoreOutputs(task: TaskRow, channel: DbChannel, pending: PendingOutput[]) {
    const taskId = task.id;
    if (this.running.has(taskId)) return;
    this.db.markRecovery?.(taskId);
    this.running.add(taskId);
    try {
      this.updateTask(taskId, { status: "running", errorCode: null, errorMessage: null, finishedAt: null });
      await this.restorePending(task, channel, pending).finally(() => this.archiveOutputs(taskId));
      if (this.db.getTaskRow(taskId)?.status !== "running") return;
      const suno = this.db.getTaskView(taskId)?.remoteMeta?.suno;
      if (suno) {
        const tracks = [...(suno.tracks ?? [])];
        for (const { result } of pending) {
          if (result?.remoteClipId && result.suno && !tracks.some(t => t.clipId === result.remoteClipId)) {
            tracks.push({ ...result.suno, clipId: result.remoteClipId });
          }
        }
        this.updateTask(taskId, { remoteMeta: JSON.stringify({ suno: { ...suno, tracks, warning: undefined } }) });
      }
      this.updateTask(taskId, { status: "succeeded", progress: 100, finishedAt: new Date().toISOString() });
    } catch (error) {
      if (this.db.getTaskRow(taskId)?.status === "running") {
        this.markFailed(taskId, error instanceof AppError ? error.code : "ASSET_SAVE_FAILED",
          error instanceof AppError ? error.message : "恢复失败，请检查本地保存目录");
      }
    } finally { this.running.delete(taskId); }
  }

  continuePolling(taskId: string): Task {
    const task = this.requireTask(taskId);
    if (task.status === "running" || task.status === "succeeded") return this.db.getTaskView(taskId)!;
    const recovering = this.canRestoreOutput(task);
    if (recovering) {
      const channel = this.requireChannel(task.channelId);
      const pending = this.db.pendingOutputs?.(taskId) ?? [];
      if (!pending.length && !task.remoteTaskId) {
        // Legacy synchronous tasks have no journal. Only trust the original successful response.
        const response = this.db.listDiagnostics?.(taskId).find(d => d.httpStatus && d.httpStatus >= 200 && d.httpStatus < 300)?.response;
        const saved = this.db.listAssets(taskId);
        const numbered = saved.every(asset => asset.fileName.startsWith(taskId + "-"));
        for (const [index, image] of extractImageCandidates(response).entries()) {
          const exists = numbered ? saved.some(asset => asset.fileName.startsWith(taskId + "-" + (index + 1) + ".")) : index < saved.length;
          if (!exists && image.url && /^https?:\/\//i.test(image.url) && !image.url.includes("[REDACTED]")) {
            pending.push({ slot: "image:" + index, index, image });
          }
        }
        if (!pending.length) throw new AppError("TASK_NOT_RESUMABLE", "原产物地址缺失或已脱敏，无法恢复。请到渠道查看原任务。", 409);
      }
      if (pending.length) {
        void this.restoreOutputs(task, channel, pending);
        return this.db.getTaskView(taskId)!;
      }
    }
    if (!task.remoteTaskId || (task.errorCode !== "VIDEO_TIMEOUT" && !recovering)) {
      throw new AppError("TASK_NOT_RESUMABLE", "该任务无法继续查询", 409);
    }
    const channel = this.requireChannel(task.channelId);
    const spec = asyncProviderSpec(channel.adapterType);
    if (!spec) throw new AppError("CHANNEL_UNSUPPORTED", "当前渠道不能查询该任务", 400);
    const key = this.resolveKey(channel);
    this.db.markRecovery?.(taskId);
    void this.resumePolling(taskId, task.remoteTaskId, channel, spec, key);
    return this.db.getTaskView(taskId)!;
  }

  async recoverVideoSubmission(taskId: string, remoteTaskId: string): Promise<Task> {
    const task = this.requireTask(taskId);
    const channel = this.requireChannel(task.channelId);
    if (!canRecoverVideoSubmission(task, channel.adapterType) || this.running.has(taskId)) {
      throw new AppError("TASK_NOT_RESUMABLE", "当前任务无法绑定上游任务 ID", 409);
    }
    if (remoteTaskId.length > 200 || !/^[a-z0-9_-]+(?::[a-z0-9_-]+)*$/i.test(remoteTaskId)) {
      throw new AppError("REMOTE_TASK_ID_INVALID", "请输入渠道后台的完整任务 ID", 400);
    }
    const spec = asyncProviderSpec(channel.adapterType);
    if (!channel.enabled || !spec) {
      throw new AppError("CHANNEL_UNSUPPORTED", "原视频渠道不可用，请检查渠道配置", 400);
    }
    const key = this.resolveKey(channel);
    const url = joinEndpoint(channel.baseUrl, spec.pollPath(remoteTaskId));
    const headers = videoPollHeaders(channel, key);
    this.running.add(taskId);
    try {
      const initial = await readVideoPoll(url, headers, channel, 30_000);
      const status = spec.extractStatus(initial.payload);
      const hasResult = spec.extractResults(initial.payload).some((result) => result.strong);
      if (initial.response.status === 404 || status.status === "expired" || (status.status === "unknown" && !hasResult)) {
        throw new AppError("REMOTE_TASK_NOT_FOUND", "原渠道查不到此任务，请核对任务 ID，或在平台直接下载已生成的视频", 404);
      }
      if (!initial.response.ok) throw new AppError("VIDEO_POLL_FAILED", `查询上游任务失败（HTTP ${initial.response.status}）`, 502);
      if (!status.status && !hasResult) {
        throw new AppError("VIDEO_POLL_FAILED", "原渠道未返回可识别的任务状态，请核对任务 ID", 502);
      }
      if (this.db.getChannel(channel.id)?.updatedAt !== channel.updatedAt || !canRecoverVideoSubmission(this.requireTask(taskId), channel.adapterType)) {
        throw new AppError("TASK_NOT_RESUMABLE", "任务状态已变化，请刷新后查看", 409);
      }
      this.running.delete(taskId);
      void this.resumePolling(taskId, remoteTaskId, channel, spec, key, initial);
      return this.db.getTaskView(taskId)!;
    } catch (error) {
      this.running.delete(taskId);
      if (error instanceof AppError) throw error;
      throw normalizeSubmissionError(error, false);
    }
  }

  /**
   * 进程重启时收拾残留的进行中任务。
   *
   * 已经拿到上游 task id 的视频任务可以直接接着轮询——参考图、请求体都在库里，
   * 上游通常还在跑，没有理由让用户白等一场。其余情况（还没提交出去、同步请求、
   * 渠道被删）没法跨重启恢复，只能标记失败。
   */
  async resume() {
    this.db.pruneOutputs?.();
    for (const task of this.db.listPendingTasks()) {
      const channel = this.db.getChannel(task.channelId);
      const pending = this.db.pendingOutputs?.(task.id);
      if (channel && pending?.length && (!task.remoteTaskId || pending.some(item => item.result?.kind === "video"))) {
        void this.restoreOutputs(task, channel, pending);
        continue;
      }
      if (!task.remoteTaskId && !pending?.length) {
        const assets = this.db.listAssets(task.id);
        if (assets.length) {
          this.db.markRecovery?.(task.id);
          let input: Partial<StoredGenerationInput>;
          try { input = JSON.parse(task.inputJson || "{}") ?? {}; }
          catch {
            this.markFailed(task.id, "ASSET_PARTIAL", "历史参数不完整，已保留本地文件。请核对原任务。");
            continue;
          }
          const intact = await Promise.all(assets.map(asset =>
            stat(path.join(asset.baseDir || this.db.assetsDir, asset.relativePath))
              .then(file => file.isFile() && file.size === asset.byteSize && file.size > 0, () => false)));
          if (this.db.getTaskRow(task.id)?.status !== task.status) continue;
          if (assets.length >= (input.count ?? 1) && intact.every(Boolean)) {
            await this.archiveOutputs(task.id);
            if (this.db.getTaskRow(task.id)?.status !== task.status) continue;
            this.updateTask(task.id, { status: "succeeded", progress: 100, errorCode: null, errorMessage: null, finishedAt: new Date().toISOString() });
          } else this.markFailed(task.id, "ASSET_PARTIAL", "恢复时发现部分产物，请核对原任务");
          continue;
        }
      }
      const spec = channel && task.remoteTaskId ? asyncProviderSpec(channel.adapterType) : null;
      if (!channel || !spec) {
        if ((task.agentOperationId || channel?.adapterType === "suno-music" || isVideoAdapter(channel?.adapterType ?? "")) && task.status === "submitting") {
          this.recordDiagnosticFailure(task.id, "service_restart", Date.now(), new AppError("SUBMISSION_UNKNOWN", "服务重启时未能核实上游提交结果"), undefined);
          this.markFailed(task.id, "SUBMISSION_UNKNOWN", "服务重启时未能核实上游提交结果，请先到渠道核对任务");
        } else {
          this.recordDiagnosticFailure(task.id, "service_restart", Date.now(), new AppError("SERVICE_RESTARTED", "服务重启时该任务尚未结束"), undefined);
          this.markFailed(task.id, "SERVICE_RESTARTED", "服务已重启，请重新生成");
        }
        continue;
      }
      // 不 await：多个任务并行恢复，任一失败都不能拖住启动
      void this.resumePolling(task.id, task.remoteTaskId!, channel, spec);
    }
  }

  private async resumePolling(taskId: string, remoteTaskId: string, channel: DbChannel, spec: AsyncProviderSpec, key?: string, initial?: VideoPollResponse) {
    if (this.running.has(taskId)) return;
    this.running.add(taskId);
    try {
      await this.pollAsyncTask(taskId, remoteTaskId, channel, key ?? this.resolveKey(channel), spec, { immediate: true, initial });
    } catch (error) {
      const current = this.db.getTaskRow(taskId);
      if (current && !["succeeded", "failed", "cancelled", "expired"].includes(current.status)) {
        const normalized = normalizeError(error);
        this.markFailed(taskId, normalized.code, normalized.message);
      }
    } finally {
      this.running.delete(taskId);
    }
  }

  private markFailed(taskId: string, code: string, message: string) {
    this.updateTask(taskId, { status: "failed", errorCode: code, errorMessage: message, finishedAt: new Date().toISOString() });
  }

  private recordDiagnosticFailure(taskId: string, phase: RequestDiagnosticTrace["phase"], startedAt: number, error: AppError, original?: unknown) {
    const endedAt = Date.now();
    try {
      this.db.insertDiagnostic({ taskId, request: null, response: null, durationMs: endedAt - startedAt, trace: {
        phase, outcome: "failed", startedAt: new Date(startedAt).toISOString(), finishedAt: new Date(endedAt).toISOString(),
        error: diagnosticError(error, original),
      } });
    } catch {
      // A diagnostic write must not prevent the task's terminal state from being recorded.
    }
  }

  private async sendWithDiagnostic(taskId: string, prepared: ReturnType<typeof buildGenerationRequest>, checkErrorEnvelope = false,
    imageTrace?: RequestDiagnosticTrace["referenceImages"]) {
    const started = Date.now();
    const trace: RequestDiagnosticTrace = {
      phase: "upstream", outcome: "pending", startedAt: new Date(started).toISOString(), timeoutMs: prepared.timeoutMs,
      ...(imageTrace ? { referenceImages: imageTrace } : {}),
    };
    let diagnosticId: string | undefined;
    let httpStatus: number | undefined;
    const request = redact(scrubDiagnostic(requestForDiagnostic(prepared)));
    const record = (entry: Parameters<TaskRunnerStore["updateDiagnostic"]>[1]) => {
      try {
        if (diagnosticId) this.db.updateDiagnostic(diagnosticId, entry);
        else diagnosticId = this.db.insertDiagnostic({ taskId, request, ...entry });
      } catch {
        // Diagnostics are best-effort and cannot change the result of a generation.
      }
    };
    record({ response: null, trace });
    try {
      const result = await sendPreparedRequest(prepared, {
        checkErrorEnvelope,
        onResponse: ({ status, requestId }) => {
          httpStatus = status;
          trace.responseAt = new Date().toISOString();
          trace.upstreamRequestId = requestId;
          trace.phase = "response_body";
          record({ response: null, httpStatus, trace });
        },
      });
      record({ response: redact(truncatePayload(result.payload)), httpStatus: result.status, durationMs: result.durationMs,
        trace: { ...trace, phase: "upstream", outcome: "succeeded", finishedAt: new Date().toISOString() } });
      return result;
    } catch (error) {
      const upstreamError = error instanceof RemoteApiError;
      const normalized = normalizeSubmissionError(error, httpStatus !== undefined);
      const finished = Date.now();
      record({
        response: upstreamError ? redact(truncatePayload(error.payload)) : null,
        httpStatus, durationMs: finished - started,
        trace: { ...trace, phase: upstreamError ? "upstream" : trace.phase, outcome: "failed",
          finishedAt: new Date(finished).toISOString(), error: diagnosticError(normalized, error) },
      });
      throw upstreamError ? error : normalized;
    }
  }

  private extractAsyncTaskId(payload: unknown): string | null {
    if (!payload || typeof payload !== "object") return null;
    const record = payload as Record<string, unknown>;
    // Wan3.0: { task_id } 或 { output: { task_id } }
    if (typeof record.task_id === "string") return record.task_id;
    // Grok: { request_id }
    if (typeof record.request_id === "string") return record.request_id;
    // Seedance: { id }
    if (typeof record.id === "string") return record.id;
    if (record.output && typeof record.output === "object") {
      const output = record.output as Record<string, unknown>;
      if (typeof output.task_id === "string") return output.task_id;
      if (typeof output.id === "string") return output.id;
    }
    return null;
  }

  private async pollAsyncTask(
    localTaskId: string,
    remoteTaskId: string,
    channel: DbChannel,
    key: string,
    spec: AsyncProviderSpec,
    options: { immediate?: boolean; initial?: VideoPollResponse } = {},
  ) {
    this.updateTask(localTaskId, { status: "running", remoteTaskId, errorCode: null, errorMessage: null, finishedAt: null });
    if (channel.adapterType === "suno-music") {
      await this.pollSunoBatch(localTaskId, remoteTaskId, channel, key, spec, options.immediate);
      return;
    }
    // 提交路径走 joinEndpoint（会吃掉 Base URL 的尾斜杠），轮询这里必须一致，
    // 否则 Base URL 填成 https://api.x.com/ 时会「提交成功、轮询 404」
    const url = joinEndpoint(channel.baseUrl, spec.pollPath(remoteTaskId));

    const headers = videoPollHeaders(channel, key);

    // 只为最近一次查询保留完整响应，较早的查询写状态摘要。
    let pending: { index: number; payload: unknown; httpStatus: number; durationMs: number } | null = null;
    const flushPending = () => {
      if (!pending) return;
      this.db.insertDiagnostic({
        taskId: localTaskId,
        request: { url, method: "GET", polls: pending.index },
        response: redact(truncatePayload(pending.payload)),
        httpStatus: pending.httpStatus,
        durationMs: pending.durationMs,
      });
      pending = null;
    };

    const deadline = Date.now() + spec.polling.windowMs;
    const initialDelay = POLL_DELAY_OVERRIDE_MS ?? spec.polling.initialMs;
    const resumeDelay = (this.db.getTaskRow(localTaskId)?.remotePollAfter ?? 0) - Date.now();
    let delayMs = options.initial ? 0 : Math.max(resumeDelay, options.immediate ? 0 : initialDelay);
    let temporaryFailures = 0;

    try {
      for (let poll = 0; Date.now() < deadline; poll += 1) {
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, deadline - Date.now())));
        if (this.db.getTaskRow(localTaskId)?.status !== "running") return;
        if (Date.now() >= deadline) break;

        let entry: VideoPollResponse;
        try {
          entry = poll === 0 && options.initial ? options.initial
            : await readVideoPoll(url, headers, channel, Math.max(1, Math.min(30_000, deadline - Date.now())));
        } catch (error) {
          if (error instanceof TypeError || error instanceof Error && /^(TimeoutError|AbortError)$/.test(error.name)) {
            temporaryFailures += 1;
            delayMs = Math.min(60_000, initialDelay * 2 ** Math.min(temporaryFailures, 5));
            continue;
          }
          throw new AppError("VIDEO_POLL_FAILED", error instanceof Error ? error.message : "轮询任务状态失败", 502);
        }
        if (this.db.getTaskRow(localTaskId)?.status !== "running") return;
        const { response, payload, durationMs } = entry;

        // 上一次轮询既然不是终点，就降级成一条状态摘要
        if (pending) {
          const summary = spec.extractStatus(pending.payload);
          this.db.insertDiagnostic({
            taskId: localTaskId,
            request: null,
            response: {
              poll: pending.index,
              status: summary.status,
              progress: summary.progress,
            },
            httpStatus: pending.httpStatus,
            durationMs: pending.durationMs,
          });
        }
        pending = { index: poll + 1, payload, httpStatus: response.status, durationMs };

        if (response.status === 404) {
          throw new AppError("REMOTE_TASK_NOT_FOUND", "上游已找不到该任务，可能已过期或被清理", 502);
        }
        if (response.status === 429 || response.status === 408 || response.status >= 500) {
          temporaryFailures += 1;
          const retryAfter = readRetryAfter(response.headers.get("retry-after"));
          if (retryAfter > 0) this.db.updateTask(localTaskId, { remotePollAfter: Date.now() + retryAfter });
          delayMs = Math.max(retryAfter, Math.min(60_000, initialDelay * 2 ** Math.min(temporaryFailures, 5)));
          continue;
        }
        if (!response.ok) throw new AppError("VIDEO_POLL_FAILED", `查询任务失败（HTTP ${response.status}）`, 502);
        temporaryFailures = 0;

        const status = spec.extractStatus(payload);
        if (status.progress !== null) this.updateTask(localTaskId, { progress: status.progress });
        if (status.meta) this.updateTask(localTaskId, { remoteMeta: JSON.stringify(status.meta) });

        // 先判失败：只有明确的失败状态才算失败，unknown / pending / running 都继续轮询
        if (status.status && spec.failureStatuses.includes(status.status)) {
          throw new AppError(
            "REMOTE_TASK_FAILED",
            status.error || `生成失败（状态 ${status.status}）：${JSON.stringify(payload).slice(0, 300)}`,
            502,
          );
        }

        const succeeded = Boolean(status.status && spec.successStatuses.includes(status.status));
        const results = spec.extractResults(payload);
        // 状态说完成时收下全部候选；状态还停在 unknown / running 时，只认强候选
        // ——中转生成完经常不更新 status，只把结果字段填上
        const ready = succeeded ? results : results.filter((item) => item.strong);
        if (succeeded || ready.length) {
          const chosen = ready.length ? ready : results;
          if (chosen.length === 0) {
            throw new AppError(
              "RESPONSE_PARSE_FAILED",
              `生成完成但响应中没有找到可保存的产物。请核对渠道记录。`,
              502,
            );
          }
          // 下载失败时会把产物链接带进报错，方便手动打开核对
          const taskInput = JSON.parse(this.db.getTaskRow(localTaskId)?.inputJson ?? "{}") as StoredGenerationInput;
          const result = payload as { output?: { last_frame_url?: unknown }; last_frame_url?: unknown };
          const tail = result?.output?.last_frame_url ?? result?.last_frame_url;
          const happy = channel.adapterType === "wan-video" && taskInput.model === "happywan";
          const save = (items: typeof chosen) => this.outputFiles.saveResults(localTaskId, items, channel, 0,
            { model: taskInput.model, imageSize: taskInput.imageSize });
          const wantTail = happy && chosen.some(item => item.kind === "video")
            && (taskInput.wanReturnLastFrame ?? taskInput.rawParameters?.return_last_frame) === true
            && typeof tail === "string" && /^https?:\/\//i.test(tail);
          if (wantTail) this.db.rememberOutput?.(localTaskId, "image:0", {
            slot: "image:0", index: 0, optionalTail: true, image: { url: tail, mimeType: "image/jpeg" },
          });
          try {
            await save(chosen);
            if (wantTail && this.db.getTaskRow(localTaskId)?.status === "running") {
              try {
                await save([{ kind: "image", url: tail, mimeType: "image/jpeg", strong: true }]);
              } catch (error) {
                if (!(error instanceof AppError) ||
                  !["ASSET_DOWNLOAD_FAILED", "ASSET_INVALID", "ASSET_TOO_LARGE", "ASSET_SAVE_FAILED"].includes(error.code)) throw error;
                const meta = this.db.getTaskView(localTaskId)?.remoteMeta;
                this.updateTask(localTaskId, { remoteMeta: JSON.stringify({ ...meta, happyWan: { warning: "视频已保存，尾帧下载失败。" } }) });
              }
            }
          } finally { await this.archiveOutputs(localTaskId); }
          if (this.db.getTaskRow(localTaskId)?.status !== "running") return;
          this.updateTask(localTaskId, { status: "succeeded", progress: 100, finishedAt: new Date().toISOString() });
          return;
        }

        delayMs = POLL_DELAY_OVERRIDE_MS ?? nextPollDelay(spec.polling, status);
      }

      throw new AppError("VIDEO_TIMEOUT", "已暂停查询，上游任务可能仍在运行。可继续查询原任务。", 504);
    } finally {
      // 最后一条轮询（成功、失败、超时都一样）保留完整响应：排查时最有用的是它
      flushPending();
    }
  }

  private async pollSunoBatch(taskId: string, primaryId: string, channel: DbChannel, key: string, spec: AsyncProviderSpec, immediate = false) {
    const meta: SunoTaskMeta = this.db.getTaskView(taskId)?.remoteMeta?.suno ?? {};
    const ids = meta.remoteIds?.length ? meta.remoteIds : [primaryId];
    const expected = 2;
    const headers = { Accept: "application/json", "New-Api-User": "1" };
    const deadline = Date.now() + spec.polling.windowMs;
    const interval = POLL_DELAY_OVERRIDE_MS ?? spec.polling.runningMs;
    const finished = new Set<string>();
    const failures = new Map<string, string>();
    const candidates = new Map<string, AsyncResult>();
    const running = () => this.db.getTaskRow(taskId)?.status === "running";
    let delay = Math.max(immediate ? 0 : (POLL_DELAY_OVERRIDE_MS ?? spec.polling.initialMs), (this.db.getTaskRow(taskId)?.remotePollAfter ?? 0) - Date.now());
    let legacyPartial = false;

    while (Date.now() < deadline) {
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, Math.min(delay, deadline - Date.now())));
      if (!running() || Date.now() >= deadline) break;
      delay = interval;
      for (const id of ids) {
        if (finished.has(id) || !running() || Date.now() >= deadline) continue;
        const requestHeaders: Record<string, string> = { ...headers };
        const url = applyAuth(joinEndpoint(channel.baseUrl, spec.pollPath(id)), requestHeaders, channel, key);
        const startedAt = Date.now();
        try {
          const response = await safeFetch(url, {
            method: "GET", headers: requestHeaders,
            signal: AbortSignal.timeout(Math.max(1, Math.min(15_000, deadline - startedAt))),
          }, { allowPrivateNetwork: channel.allowPrivateNetwork });
          if (!running()) return;
          if (response.status === 429 || response.status === 408 || response.status >= 500) {
            const retryAfter = readRetryAfter(response.headers.get("retry-after"));
            delay = Math.max(delay, retryAfter);
            if (retryAfter) {
              this.db.updateTask(taskId, { remotePollAfter: Date.now() + retryAfter });
              break;
            }
            continue;
          }
          const payload = await response.json().catch(() => null);
          if (!running()) return;
          const status = spec.extractStatus(payload);
          if (!response.ok || (status.status && spec.failureStatuses.includes(status.status))) {
            failures.set(id, status.error || `歌曲任务查询失败（HTTP ${response.status}）`);
            finished.add(id);
          } else {
            for (const item of spec.extractResults(payload)) {
              const duplicate = [...candidates].find(([, existing]) => existing.url === item.url && (!existing.remoteClipId || !item.remoteClipId));
              if (!duplicate || item.remoteClipId && !duplicate[1].remoteClipId) {
                if (duplicate) candidates.delete(duplicate[0]);
                candidates.set(item.remoteClipId ?? item.url, item);
              }
            }
            if (status.progress !== null) {
              const current = this.db.getTaskRow(taskId)?.progress ?? 0;
              if (status.progress > current) this.updateTask(taskId, { progress: status.progress });
            }
            if (status.status && spec.successStatuses.includes(status.status)) {
              // 批次可能先返回主歌曲；另一首还在 streaming 时继续查。
              if (ids.length > 1 || candidates.size >= expected) finished.add(id);
            }
          }
          if (finished.has(id) || candidates.size >= expected) {
            this.db.insertDiagnostic({
              taskId, request: { remoteTaskId: id, method: "GET" },
              response: redact(truncatePayload(payload)), httpStatus: response.status, durationMs: Date.now() - startedAt,
            });
          }
        } catch (error) {
          if (!(error instanceof TypeError) && !(error instanceof Error && /^(TimeoutError|AbortError)$/.test(error.name))) throw error;
        }
        if (candidates.size >= expected) break;
      }
      if (candidates.size >= expected || finished.size === ids.length) break;
      // 历史单 ID 任务只能查询原结果，给第二首一次补齐机会。
      if (ids.length === 1 && candidates.size === 1) {
        if (legacyPartial) break;
        legacyPartial = true;
      }
    }

    if (!running()) return;
    const existingAssets = this.db.getTaskView(taskId)?.assets ?? [];
    const existing = new Set(existingAssets.map(asset => asset.remoteClipId).filter(Boolean));
    const tracks = new Map((meta.tracks ?? []).map(item => [item.clipId, item]));
    let saved = existingAssets.length;
    let downloadError: unknown;
    const occupied = new Set(existingAssets.map(asset => asset.fileName.split(".")[0]));
    let nextIndex = 0;
    for (const item of candidates.values()) {
      if (!running()) return;
      if (saved >= expected) break;
      if (item.remoteClipId && existing.has(item.remoteClipId)) continue;
      try {
        if (!item.timedLyrics && item.remoteClipId && lyricsAlignSpec(channel.adapterType)) {
          const timed = await fetchTimedLyrics(channel, key, primaryId, item.remoteClipId);
          if (!running()) return;
          if (timed) item.timedLyrics = timed;
        }
        while (occupied.has(taskId + "-" + (nextIndex + 1))) nextIndex++;
        await this.outputFiles.saveResults(taskId, [item], channel, nextIndex++);
        if (item.remoteClipId && item.suno) tracks.set(item.remoteClipId, { ...item.suno, clipId: item.remoteClipId });
        if (item.remoteClipId) existing.add(item.remoteClipId);
        saved += 1;
      } catch (error) { downloadError = error; }
    }
    if (saved) await this.archiveOutputs(taskId);
    if (!running()) return;
    const timedOut = Date.now() >= deadline && finished.size < ids.length && candidates.size < expected;
    const warning = saved > 0 && saved < expected
      ? `本批已保存 ${saved} 首。另一首${timedOut ? "尚未完成" : downloadError ? "下载失败" : "未返回成品"}。`
      : undefined;
    this.updateTask(taskId, { remoteMeta: JSON.stringify({ suno: { remoteIds: ids, tracks: [...tracks.values()], warning } }) });
    if (timedOut) throw new AppError("VIDEO_TIMEOUT", "已暂停查询，可继续查询原任务。", 504);
    if (downloadError && saved < expected) throw downloadError;
    if (!saved) {
      throw new AppError("REMOTE_TASK_FAILED", failures.values().next().value || "没有返回已完成的音频", 502);
    }
    this.updateTask(taskId, { status: "succeeded", progress: 100, finishedAt: new Date().toISOString() });
  }

  private resolveKey(channel: DbChannel) {
    if (channel.authType === "none") return "";
    const key = this.sessionKeys.get(channel.id) || (channel.secretEnv ? process.env[channel.secretEnv] : "");
    if (!key) throw new AppError("CHANNEL_AUTH_FAILED", "该渠道没有可用的 API Key", 400);
    return key;
  }

  private requireTask(id: string): TaskRow {
    const task = this.db.getTaskRow(id);
    if (!task) throw new AppError("TASK_NOT_FOUND", "任务不存在", 404);
    return task;
  }

  private requireChannel(id: string): DbChannel {
    const channel = this.db.getChannel(id);
    if (!channel) throw new AppError("CHANNEL_NOT_FOUND", "渠道不存在", 404);
    return channel;
  }
}

function scrubText(text: string) {
  return text.replace(/(https?:\/\/)[^/\s@]+@/gi, "$1[REDACTED]@")
    .replace(/(https?:\/\/[^\s?"']+)\?[^\s"']+/gi, "$1?[REDACTED]")
    .replace(/Bearer\s+[\w.+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/\bsk-[\w-]{12,}/g, "[REDACTED]");
}

function scrubDiagnostic(value: unknown): unknown {
  if (typeof value === "string") return scrubText(value);
  if (Array.isArray(value)) return value.map(scrubDiagnostic);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrubDiagnostic(item)]));
  return value;
}

function truncatePayload(payload: unknown) {
  let compacted = false;
  const json = JSON.stringify(payload, (_key, value: unknown) => {
    if (/authorization|api[-_]?key|token|secret|cookie|password/i.test(_key)) { compacted = true; return "[REDACTED]"; }
    if (typeof value !== "string") return value;
    if (value.length <= 50_000) {
      const safe = scrubText(value);
      if (safe !== value) compacted = true;
      return safe;
    }
    compacted = true;
    return `[large value omitted: ${value.length} characters]`;
  });
  if (json === undefined) return null;
  if (json.length <= 50000) return compacted ? JSON.parse(json) as unknown : payload;
  return { truncated: true, preview: json.slice(0, 50000) };
}

interface VideoPollResponse { response: Response; payload: unknown; durationMs: number }

function videoPollHeaders(channel: DbChannel, key: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (channel.authType === "bearer") headers.Authorization = `Bearer ${key}`;
  else if (channel.authType === "x-api-key") headers[channel.authHeaderName || "x-api-key"] = key;
  return headers;
}

async function readVideoPoll(url: string, headers: Record<string, string>, channel: DbChannel, timeoutMs: number): Promise<VideoPollResponse> {
  const startedAt = Date.now();
  const response = await safeFetch(url, { method: "GET", headers, signal: AbortSignal.timeout(timeoutMs) }, { allowPrivateNetwork: channel.allowPrivateNetwork });
  // 保留网关 HTML 错误的 HTTP 状态，不把它误判成 JSON 解析错误。
  const payload: unknown = await response.json().catch(() => null);
  return { response, payload, durationMs: Date.now() - startedAt };
}

/** 统计走内联 data URI 的视频素材字符数：公网/oss 地址不计入请求体，忽略 */
function inlineMediaSize(input: GenerationInput) {
  return VIDEO_MEDIA_FIELDS.flatMap<{ url: string }>((field) => input[field] ?? [])
    .reduce((total, item) => (/^data:/i.test(item.url) ? total + item.url.length : total), 0);
}

export function normalizeError(error: unknown) {
  if (error instanceof AppError) return error;
  if (error instanceof RemoteApiError) return new AppError("REMOTE_REQUEST_FAILED", scrubText(error.message), error.status, redact(truncatePayload(error.payload)));
  const message = error instanceof Error ? error.message : "未知错误";
  if (/timeout|aborted/i.test(message)) return new AppError("REQUEST_TIMEOUT", "请求超时", 504);
  return new AppError("INTERNAL_ERROR", message, 500);
}

function normalizeSubmissionError(error: unknown, receivedHeaders: boolean) {
  const causeCode = requestCauseCode(error);
  if ((error instanceof Error && /^(TimeoutError|AbortError)$/.test(error.name))
    || causeCode === "UND_ERR_HEADERS_TIMEOUT" || causeCode === "UND_ERR_BODY_TIMEOUT") {
    return new AppError("REQUEST_TIMEOUT", receivedHeaders ? "已收到上游 HTTP 响应头，读取响应内容超时"
      : "本地等待超时，未收到上游 HTTP 响应。上游可能仍在处理，请先核对渠道记录", 504);
  }
  if (error instanceof TypeError) {
    return new AppError("REQUEST_NETWORK_ERROR", receivedHeaders ? "已收到上游 HTTP 响应头，读取响应时连接中断"
      : "连接或传输失败，未收到上游 HTTP 响应。请核对渠道记录", 502);
  }
  return normalizeError(error);
}

function requestCauseCode(original: unknown) {
  const cause = original instanceof Error && original.cause && typeof original.cause === "object" && "code" in original.cause
    ? original.cause.code : undefined;
  return typeof cause === "string" && /^[A-Z][A-Z0-9_]{1,60}$/.test(cause) ? cause : undefined;
}

function diagnosticError(error: AppError, original: unknown): NonNullable<RequestDiagnosticTrace["error"]> {
  const causeCode = requestCauseCode(original);
  return { code: error.code, message: scrubText(error.message), ...(causeCode ? { causeCode } : {}) };
}
