import { BRAND } from "../shared/brand.generated";
import { open, save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import type { ApiResponse, Asset, BootstrapData, Channel, ChannelInput, ClearScope, Diagnostic, GenerationInput, ImageBatchResult, ImageSizeValue, Settings, Task, TaskKind } from "../shared/types";
import type {
  AgentStreamEvent, ChatVideoFrames, ConversationInput, ConversationPatch, ConversationSummary, ConversationView,
} from "../shared/agent-types";
import type {
  BoardAudioKind, BoardDoc, BoardSummary, BoardTaskSummary, BoardUiState, BoardView, BoardViewport, BoardVideoMode,
} from "../shared/board";
import type { CanvasTemplate, CanvasTemplateSummary } from "../shared/canvas-template";
import type { StoryboardMediaRole, StoryboardPreviewBoard, StoryboardProduction, StoryboardProject, StoryboardProjectData } from "../shared/storyboard-project";
import type { StylePreset, StylePresetInput } from "../shared/style-presets";
import type { PresentationVersionReport } from "../shared/presentation-report";
import type { VideoOverviewFrames } from "../shared/media-review";
import type { VideoTaskReuse } from "../shared/video-reuse";
import type { ChatWebSettings, ChatWebSettingsPatch } from "../shared/chat-web";
import type { ImageSkillChat, ImageSkillChatInput, ImageSkillRun, SampleField, SavedImageSkill } from "../shared/skills";
import type { ProjectItemKind, LocalProject, LocalProjectWithBoards } from "../shared/projects";
import type { LocalWorkspace, WorkspaceSkillInfo } from "../shared/local-workspace";
import { withReferenceMediaType } from "./media-files";

const apiBase = import.meta.env.VITE_API_BASE_URL
  || (typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || window.location.protocol === "tauri:" || window.location.hostname === "tauri.localhost")
    ? `http://127.0.0.1:${BRAND.backendPort}`
    : "");

function imageGenerationBody(input: GenerationInput, references: File[], mask?: File | null) {
  if (!references.length && !mask) return JSON.stringify(input);
  const body = new FormData();
  body.append("payload", JSON.stringify({ ...input, referenceImages: undefined, referenceImage: undefined, maskImage: undefined }));
  references.forEach(file => body.append("referenceImages", file, file.name));
  if (mask) body.append("mask", mask, mask.name);
  return body;
}

function apiUrl(url: string) {
  return `${apiBase}${url}`;
}

/** 桌面版才有原生对话框、原生保存等能力，Web 开发模式要单独降级处理 */
export function isTauriRuntime() {
  return typeof window !== "undefined"
    && ("__TAURI_INTERNALS__" in window
      || window.location.protocol === "tauri:"
      || window.location.hostname === "tauri.localhost");
}

function assetExtension(asset: Asset) {
  const fileExtension = asset.fileName.split(".").pop()?.toLowerCase();
  /*
   * 文件名只有和 mimeType 对得上才能信。
   * 旧版本把 Gemini 的图片 inlineData 当音频存过，磁盘上真的会出现
   * `xxx.m4a` + `image/png` 的组合；照着文件名下载会得到一个打不开的图片。
   */
  const compatible = asset.mimeType.startsWith("image/")
    ? ["png", "jpg", "jpeg", "webp", "gif"]
    : asset.mimeType.startsWith("video/")
      ? ["mp4", "webm", "mov", "m4v", "mkv"]
      : asset.mimeType.startsWith("audio/")
        ? ["wav", "mp3", "m4a", "aac", "ogg", "flac", "webm"]
        : [];
  if (fileExtension && compatible.includes(fileExtension)) return fileExtension;
  if (asset.mimeType === "image/jpeg") return "jpg";
  if (asset.mimeType === "image/webp") return "webp";
  if (asset.mimeType.startsWith("video/")) {
    if (asset.mimeType === "video/mp4") return "mp4";
    if (asset.mimeType === "video/webm") return "webm";
    if (asset.mimeType === "video/quicktime") return "mov";
    return "mp4";
  }
  if (asset.mimeType.startsWith("audio/")) {
    if (asset.mimeType.includes("mpeg")) return "mp3";
    if (asset.mimeType.includes("wav")) return "wav";
    if (asset.mimeType.includes("ogg")) return "ogg";
    if (asset.mimeType.includes("flac")) return "flac";
    return "m4a";
  }
  return "png";
}

/**
 * 带状态码和错误码的接口错误。
 *
 * 调用方有时候必须区分「这条数据没了」和「这次请求失败了」——比如会话在别处被删掉时，
 * 继续拿着那个 id 刷新只会一直报「会话不存在」，正确的反应是把指针放掉。
 * 只保留 message 的话这个判断就做不了。
 */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    /** 服务端附带的上下文，例如版本冲突时的当前无限画布 */
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const response = await fetch(apiUrl(url), {
    ...init,
    headers: isFormData ? { ...(init?.headers ?? {}) } : { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const payload = await response.json() as ApiResponse<T>;
  if (!response.ok || !payload.ok || payload.data === undefined) {
    throw new ApiError(
      payload.error?.message ?? `请求失败：HTTP ${response.status}`,
      response.status,
      payload.error?.code ?? "",
      payload.error?.details,
    );
  }
  return payload.data;
}

function skillPath(conversationId: string) {
  return `/api/conversations/${encodeURIComponent(conversationId)}/skills/sample-image-batch`;
}

type TaskListener = { onTask: (task: Task) => void; onOpen: () => void; onError: () => void };
const taskStreams = new Map<string, { listeners: Set<TaskListener>; close: () => void; ready: boolean }>();

// A library feed includes conversation assets. Never mix it with public subscribers.
function subscribeTaskEvents(url: string, handlers: TaskListener) {
  let stream = taskStreams.get(url);
  if (!stream) {
    let source: EventSource;
    let timer: number | undefined;
    let delay = 1000;
    const listeners = new Set<TaskListener>();
    const entry = { listeners, ready: false, close() { window.clearTimeout(timer); source.close(); } };
    function connect() {
      const current = source = new EventSource(url);
      current.onmessage = event => {
        if (current !== source) return;
        let task: Task;
        try { task = JSON.parse(event.data) as Task; } catch { return; }
        listeners.forEach(listener => listener.onTask(task));
      };
      current.onopen = () => {
        if (current !== source) return;
        entry.ready = true;
        delay = 1000;
        listeners.forEach(listener => listener.onOpen());
      };
      current.onerror = () => {
        if (current !== source || !listeners.size) return;
        entry.ready = false;
        // CONNECTING already has a native retry. CLOSED needs a new source.
        if (current.readyState === EventSource.CLOSED && timer === undefined) {
          timer = window.setTimeout(() => {
            timer = undefined;
            if (listeners.size) connect();
          }, delay);
          delay = Math.min(delay * 2, 30000);
        }
        listeners.forEach(listener => listener.onError());
      };
    }
    connect();
    stream = entry;
    taskStreams.set(url, entry);
  }
  const listener = { ...handlers };
  stream.listeners.add(listener);
  if (stream.ready) queueMicrotask(() => {
    if (stream.ready && stream.listeners.has(listener)) listener.onOpen();
  });
  return () => {
    if (!stream.listeners.delete(listener) || stream.listeners.size) return;
    stream.close();
    taskStreams.delete(url);
  };
}

const actionRetries = new Map<string, string>();
const pendingActions = new Map<string, Promise<Task>>();

export const api = {
  async localMcp(update?: import("../shared/local-mcp").McpPolicy, rotate = false, agent = false) {
    const { invoke } = await import("@tauri-apps/api/core");
    const admin = await invoke<string>("mcp_admin");
    return request<import("../shared/local-mcp").McpSettings>("/api/local-mcp/settings", {
      method: "POST", headers: { Authorization: "Bearer " + admin }, body: JSON.stringify({ update, rotate, agent }),
    });
  },
  projects: () => request<LocalProjectWithBoards[]>("/api/projects"),
  createProject: (name: string) => request<LocalProject>("/api/projects", { method: "POST", body: JSON.stringify({ name }) }),
  updateProject: (id: string, patch: { name?: string; archived?: boolean }) => request<LocalProject>(`/api/projects/${encodeURIComponent(id)}`, {
    method: "PATCH", body: JSON.stringify(patch),
  }),
  moveProjectItem: (kind: ProjectItemKind, id: string, projectId: string | null) => request<{ projectId: string | null }>(
    `/api/projects/assignments/${kind}/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ projectId }) },
  ),
  localWorkspaces: () => request<LocalWorkspace[]>("/api/local-workspaces"),
  addLocalWorkspace: (directory: string) => request<LocalWorkspace>("/api/local-workspaces", { method: "POST", body: JSON.stringify({ directory }) }),
  removeLocalWorkspace: (id: string) => request<{ detached: boolean }>(`/api/local-workspaces/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" }),
  revealLocalWorkspace: (id: string) => request<{ opened: string }>(`/api/local-workspaces/${encodeURIComponent(id)}/reveal`, { method: "POST", body: "{}" }),
  workspaceSkills: (id: string) => request<WorkspaceSkillInfo[]>(`/api/local-workspaces/${encodeURIComponent(id)}/skills`),
  workspaceSkillDraftStatus: (id: string, draftId: string) =>
    request<{ path: string | null }>(`/api/conversations/${encodeURIComponent(id)}/workspace-skills/${encodeURIComponent(draftId)}`),
  saveWorkspaceSkillDraft: (id: string, draftId: string) =>
    request<{ path: string }>(`/api/conversations/${encodeURIComponent(id)}/workspace-skills/${encodeURIComponent(draftId)}/save`, { method: "POST", body: "{}" }),
  savedSkills: () => request<SavedImageSkill[]>("/api/skills/saved"),
  imageSkillChat: (id: string) => request<ImageSkillChat | null>(`${skillPath(id)}/chat`),
  exitImageSkillChat: (id: string) => request<null>(`${skillPath(id)}/chat`, { method: "DELETE" }),
  sendImageSkillChat: (id: string, input: ImageSkillChatInput) => request<ImageSkillChat>(`${skillPath(id)}/chat`, {
    method: "POST", body: JSON.stringify(input),
  }),
  saveImageSkill: (id: string, runId: string, name: string, rules: string) => request<SavedImageSkill>(
    `${skillPath(id)}/runs/${encodeURIComponent(runId)}/save-skill`, { method: "POST", body: JSON.stringify({ name, rules }) },
  ),
  async downloadImageSkill(id: string) {
    const url = apiUrl(`/api/skills/saved/${encodeURIComponent(id)}/SKILL.md`);
    if (isTauriRuntime()) {
      const target = await save({ defaultPath: "SKILL.md", filters: [{ name: "Markdown", extensions: ["md"] }] });
      if (!target) return false;
      const response = await fetch(url);
      if (!response.ok) throw new Error("无法下载 Skill");
      await writeFile(target, new Uint8Array(await response.arrayBuffer()));
    } else {
      const link = document.createElement("a");
      link.href = url;
      link.download = "SKILL.md";
      link.click();
    }
    return true;
  },
  skillRun: (id: string, runId: string) => request<ImageSkillRun>(`${skillPath(id)}/runs/${encodeURIComponent(runId)}`),
  confirmImageSkill: (id: string, runId: string, fields: SampleField[][]) => request<ImageSkillRun>(`${skillPath(id)}/runs/${encodeURIComponent(runId)}/confirm`, {
    method: "POST", body: JSON.stringify({ fields }),
  }),
  retryImageSkill: (id: string, runId: string, index: number) => request<ImageSkillRun>(`${skillPath(id)}/runs/${encodeURIComponent(runId)}/items/${index}/retry`, { method: "POST" }),
  videoTaskReuse: (id: string, signal?: AbortSignal) => request<VideoTaskReuse>(`/api/generations/${encodeURIComponent(id)}/video-reuse`, { signal }),
  async videoTaskReuseFile(id: string, index: number, signal: AbortSignal) {
    const response = await fetch(apiUrl(`/api/generations/${encodeURIComponent(id)}/video-reuse/${index}`), { signal });
    if (!response.ok) throw new Error("原素材无法读取，请选择文件");
    return response.blob();
  },
  generateWithReferenceVideo: (input: GenerationInput, file: File) => {
    const form = new FormData();
    form.append("payload", JSON.stringify(input));
    // 类型按扩展名补一次：空 MIME 的 `.m4a`/`.mp4` 会被服务端的类型白名单拒掉
    form.append("file", withReferenceMediaType(file), file.name);
    return request<Task>("/api/generations/reference-video", { method: "POST", body: form });
  },
  /**
   * Seedance 参考生视频：视频与音频都走渠道图床上传，本地文件不直接进请求体。
   * 与万相/可灵用的是同一套上传实现，只是这里能一次送多段（2.0 三段、2.5 十段）。
   */
  generateWithReferenceMedia: (input: GenerationInput, media: { videos?: File[]; audios?: File[] }) => {
    const form = new FormData();
    form.append("payload", JSON.stringify(input));
    for (const file of media.videos ?? []) form.append("video", withReferenceMediaType(file), file.name);
    for (const file of media.audios ?? []) form.append("audio", withReferenceMediaType(file), file.name);
    return request<Task>("/api/generations/reference-media", { method: "POST", body: form });
  },
  bootstrap: (signal?: AbortSignal) => request<BootstrapData>("/api/bootstrap", { signal }),
  health: (signal: AbortSignal) => request("/api/health", { signal }),
  workflow: (id: string, runId: string) => request<import("../shared/workflow").WorkflowRun & { steps: import("../shared/workflow").WorkflowStep[] }>(`/api/conversations/${id}/workflows/${runId}`),
  workflowAction: (id: string, runId: string, action: "resume" | "cancel") => request<import("../shared/workflow").WorkflowRun>(`/api/conversations/${id}/workflows/${runId}`, { method:"POST", body:JSON.stringify({ action }) }),
  saveChannel: (input: ChannelInput, id?: string) => request<Channel>(id ? `/api/channels/${id}` : "/api/channels", {
    method: id ? "PATCH" : "POST",
    body: JSON.stringify(input),
  }),
  deleteChannel: (id: string) => request<{ deleted: true }>(`/api/channels/${id}`, { method: "DELETE" }),
  testChannel: (id: string) => request<{ reachable: boolean; httpStatus: number; durationMs?: number; message?: string }>(`/api/channels/${id}/test`, { method: "POST" }),
  toolProtocol: (id: string, model: string) => request<import("../shared/tool-protocol").ToolProtocol>(`/api/channels/${id}/tool-protocol?model=${encodeURIComponent(model)}`),
  probeToolProtocol: (id: string, model: string) => request<{ protocol: import("../shared/tool-protocol").ToolProtocol; results: Array<{ scenario: string; status: string; tokens: number|null; durationMs: number }> }>(`/api/channels/${id}/tool-protocol`, { method: "POST", body: JSON.stringify({ model }) }),
  /**
   * `maskFile` 是局部重绘蒙版（PNG）。有蒙版时必须走 multipart，哪怕参考图数组为空——
   * 服务端会明确拒绝「只有蒙版没有底图」，但不该在这之前把蒙版悄悄丢掉。
   */
  generate: (input: GenerationInput, referenceFiles: File[] = [], maskFile?: File | null) => {
    return request<Task>("/api/generations", { method: "POST", body: imageGenerationBody(input, referenceFiles, maskFile) });
  },
  generateImageBatch: (input: GenerationInput, referenceFiles: File[] = []) =>
    request<ImageBatchResult>("/api/generations/image-batch", { method: "POST", body: imageGenerationBody(input, referenceFiles) }),
  task: (id: string) => request<Task>(`/api/generations/${id}`),
  tasks: () => request<Task[]>("/api/generations"),
  library: () => request<Task[]>("/api/library"),
  libraryPage: (options: { offset?: number; query?: string; kind?: string; mode?: string; includeChat?: boolean }, signal?: AbortSignal) => {
    const params = new URLSearchParams({ limit: "60", offset: String(options.offset ?? 0), q: options.query ?? "", kind: options.kind ?? "all", mode: options.mode ?? "all" });
    if (options.includeChat) params.set("includeChat", "1");
    return request<{ items: Task[]; hasMore: boolean }>(`/api/library?${params}`, { signal });
  },
  cancel: (id: string) => request<Task>(`/api/generations/${id}/cancel`, { method: "POST" }),
  retry: (id: string) => request<Task>(`/api/generations/${id}/retry`, { method: "POST", body: JSON.stringify({ intent: "regenerate" }) }),
  continueTaskQuery: (id: string) => request<Task>(`/api/generations/${id}/continue-query`, { method: "POST" }),
  recoverVideo: (id: string, remoteTaskId: string) => request<Task>(`/api/generations/${id}/recover-video`, {
    method: "POST", body: JSON.stringify({ remoteTaskId }),
  }),
  midjourneyAction: (id: string, customId: string, label?: string) => {
    const key = JSON.stringify([id, customId]);
    const pending = pendingActions.get(key);
    if (pending) return pending;
    const operationKey = actionRetries.get(key) ?? crypto.randomUUID();
    actionRetries.set(key, operationKey);
    const result = request<Task>("/api/generations/" + id + "/action", {
      method: "POST", body: JSON.stringify({ customId, label, operationKey }),
    }).then(task => {
      actionRetries.delete(key);
      return task;
    }).finally(() => pendingActions.delete(key));
    pendingActions.set(key, result);
    return result;
  },
  /** keepFiles：只删记录，磁盘上的图片视频留着；detach：聊天记录连带摘掉对话引用 */
  deleteLibraryAsset: (id: string) => request<{ deleted: boolean }>(`/api/assets/${id}`, { method: "DELETE" }),
  deleteTask: (id: string, keepFiles = false, detach = false) => request<{ deleted: true }>(
    `/api/generations/${id}?keepFiles=${keepFiles ? "1" : "0"}${detach ? "&detach=1" : ""}`,
    { method: "DELETE" },
  ),
  /** 一次请求清空一批记录，避免前端逐条 DELETE 排队 */
  clearTasks: (scope: ClearScope, keepFiles = false) => request<{ deleted: number; keepFiles: boolean }>(
    `/api/generations?scope=${scope}&keepFiles=${keepFiles ? "1" : "0"}`,
    { method: "DELETE" },
  ),
  /** 只删勾选的那些记录：和清空历史同一个接口，用 ids 指定范围 */
  deleteTasks: (ids: string[], keepFiles = false, detach = false) => request<{
    deleted: number; skipped: number; skippedConversation: number; skippedShared: number; keepFiles: boolean;
  }>(
    "/api/generations/batch-delete",
    { method: "POST", body: JSON.stringify({ ids, keepFiles, detachConversation: detach }) },
  ),
  /** 渠道已删 + 产物文件已丢失的孤儿记录条数 */
  staleTasks: () => request<{ count: number }>("/api/generations/stale"),
  /** 清掉这些孤儿记录（连悬空的对话引用一起摘） */
  cleanStaleTasks: () => request<{ deleted: number; kept: number }>("/api/generations/stale", { method: "DELETE" }),
  diagnostics: (id: string) => request<Diagnostic[]>(`/api/generations/${id}/diagnostics`),
  settings: () => request<Settings>("/api/settings"),
  chatWebSettings: () => request<ChatWebSettings>("/api/settings/web"),
  updateChatWebSettings: (settings: ChatWebSettingsPatch) => request<ChatWebSettings>("/api/settings/web", { method: "PATCH", body: JSON.stringify(settings) }),
  /** assetsDir 传空串表示恢复默认目录；默认模型 alias 传空串表示「不指定，用类目第一个」 */
  updateSettings: (input: {
    assetsDir?: string;
    documentsDir?: string;
    agentImageConfirmPolicy?: "batch_only" | "always";
    geminiImageSize?: ImageSizeValue;
    agentDefaultImageAlias?: string;
    agentDefaultVideoAlias?: string;
    agentDefaultMusicAlias?: string;
    agentDefaultSpeechAlias?: string;
    /** @deprecated 旧版合并的音频默认值，新代码用上面两个 */
    agentDefaultAudioAlias?: string;
  }) => request<Settings>("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(input),
  }),
  cleanupDocuments: () => request<{ deleted: number }>("/api/settings/cleanup-documents", { method: "POST" }),
  revealMedia: (kind: "assets" | "inputs" | "data" | "documents" = "assets") => request<{ opened: string }>("/api/system/reveal-media", {
    method: "POST",
    body: JSON.stringify({ kind }),
  }),
  /**
   * 原生文件夹选择器。桌面版之外返回 null，调用方据此提示用户
   * （Web 开发模式没有原生对话框，也不该让后端去弹一个）。
   */
  pickDirectory: async (title = "选择素材目录"): Promise<string | null> => {
    if (!isTauriRuntime()) return null;
    const picked = await open({ directory: true, multiple: false, title });
    return typeof picked === "string" ? picked : null;
  },
  // ── 对话式 Agent ──────────────────────────────────────────────────────────

  /** 能当大脑的渠道（只有对话适配器） */
  brains: () => request<Array<{ id: string; name: string; models: string[] }>>("/api/agent/brains"),
  /** §6 能力清单原文：和喂给大脑的是同一份，展示给用户看不会「说的和做的不一样」 */
  capabilities: () => request<{
    manifest: string;
    aliases: Array<{
      alias: string;
      kind: TaskKind;
      model: string;
      channelName: string;
      channelId: string;
      /** 音乐（suno-music）和语音（gemini-tts）同属 audio，靠它区分 */
      adapterType: string;
      localVideoUploadConfigured?: boolean;
    }>;
  }>("/api/agent/capabilities"),
  /** 工作台的提示词润色：调用对话模型，只返回改写后的文本 */
  optimizePrompt: (prompt: string, target: "image" | "video" | "dialogue" | "sound") => request<{
    prompt: string;
    channelName: string;
    model: string;
  }>("/api/prompt/optimize", {
    method: "POST",
    body: JSON.stringify({ prompt, target }),
  }),
  conversations: () => request<Array<ConversationSummary & { running: boolean }>>("/api/conversations"),
  conversation: (id: string, before?: number) => request<ConversationView & { running: boolean }>(`/api/conversations/${id}${before ? "?before=" + before : ""}`),
  createConversation: (input: ConversationInput = {}) => request<ConversationView>("/api/conversations", {
    method: "POST",
    body: JSON.stringify(input),
  }),
  deleteConversationAsset: (id: string, assetId: string) =>
    request<ConversationView>(`/api/conversations/${id}/assets/${assetId}`, { method: "DELETE" }),
  compressConversation: (id: string) => request<{ compressed: boolean; message: string }>(`/api/conversations/${id}/compress`, { method: "POST" }),
  updateConversation: (id: string, patch: ConversationPatch) => request<ConversationView>(`/api/conversations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  }),
  deleteConversation: (id: string) => request<{ deleted: true }>(`/api/conversations/${id}`, { method: "DELETE" }),
  trashedConversations: () => request<import("../shared/agent-types").TrashedConversation[]>("/api/conversations/trash"),
  restoreConversation: (id: string) => request<{ restored: true }>(`/api/conversations/trash/${id}/restore`, { method: "POST" }),
  purgeConversation: (id: string) => request<{ deleted: true }>(`/api/conversations/trash/${id}`, { method: "DELETE" }),
  /**
   * 发一条消息。**立即返回**，模型输出走 `openConversationStream`。
   * 卡在这里等会撞上前端自己的超时——一趟生图几十秒，连接等不起。
   */
  sendMessage: (id: string, text: string, assetRefs: string[] = [], videoFrames?: ChatVideoFrames, libraryAssetIds: string[] = []) => request<{ accepted: true }>(`/api/conversations/${id}/messages`, {
    method: "POST",
    body: JSON.stringify({ text, ...(assetRefs.length ? { assetRefs } : {}), videoFrames, ...(libraryAssetIds.length ? { libraryAssetIds } : {}) }),
  }),
  supplement: (id: string, text: string) => request<{ accepted: true }>(`/api/conversations/${id}/supplement`, { method: "POST", body: JSON.stringify({ text }) }),
  interruptConversation: (id: string) => request<{ interrupted: boolean }>(`/api/conversations/${id}/interrupt`, { method: "POST" }),
  /**
   * 往对话里传图（需求.md 问题 4）。
   *
   * 走 multipart：图片本来就该按字节传，base64 塞进 JSON 只会让请求体再膨大三分之一。
   * 返回会话视图和这次上传的图片 ID。创作附件可以只属于本轮消息。
   */
  uploadConversationImages: (id: string, files: File[], keepCanvas = false) => {
    const form = new FormData();
    for (const file of files) form.append("images", file, file.name);
    return request<ConversationView & { uploadedAssetIds?: string[] }>(`/api/conversations/${id}/uploads${keepCanvas ? "?keepCanvas=1" : ""}`, { method: "POST", body: form });
  },
  stageImageSkillFile: (id: string, file: File) => {
    const form = new FormData();
    form.append("images", file, file.name);
    return request<{ uploadedAssetIds: string[] }>(`/api/conversations/${encodeURIComponent(id)}/uploads?staged=1`, { method: "POST", body: form });
  },
  uploadConversationMedia: (id: string, files: File[]) => {
    const form = new FormData();
    for (const file of files) form.append("files", file, file.name);
    return request<ConversationView>(`/api/conversations/${id}/media`, { method: "POST", body: form });
  },
  /** 脚本文档：内容本来就已经在内存里，直接走 JSON，不必再编一次 multipart */
  uploadMindDocument: (id: string, file: File) => {
    const form = new FormData(); form.append("file", file, file.name);
    return request<ConversationView>(`/api/conversations/${id}/mind-documents`, { method: "POST", body: form });
  },
  uploadOfficeDocument: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request<ConversationView>(`/api/conversations/${id}/documents/upload`, { method: "POST", body: form });
  },
  mindDocumentPlan: (id: string, documentId: string) => request<{ slides: Array<{ title: string; lines: string[]; notes: string }>; warnings: string[]; sourceAvailable: boolean }>(`/api/conversations/${id}/mind-documents/${documentId}/plan`),
  saveMindDocumentPlan: (id: string, documentId: string, slides: Array<{ title: string; lines: string[]; notes: string }>) => request<{ slides: typeof slides }>(`/api/conversations/${id}/mind-documents/${documentId}/plan`, { method: "PUT", body: JSON.stringify({ slides }) }),
  downloadMindSource: async (id: string, documentId: string, filename: string) => {
    const response = await fetch(apiUrl(`/api/conversations/${id}/mind-documents/${documentId}/source`));
    if (!response.ok) { const payload = await response.json(); throw new Error(payload.error?.message || "原文件下载失败"); }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (isTauriRuntime()) {
      const target = await save({ defaultPath: filename, filters: [{ name: "XMind", extensions: ["xmind"] }] });
      if (!target) return false;
      await writeFile(target, bytes); return true;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); return true;
  },
  workspaceFiles: (id: string) => request<Array<{ id: string; name: string; byteSize: number; createdAt: string }>>(`/api/conversations/${id}/documents/files`),
  deleteWorkspaceFile: (id: string, fileId: string) => request<{ deleted: boolean }>(`/api/conversations/${id}/documents/files/${fileId}`, { method: "DELETE" }),
  revealWorkspaceFile: (id: string, fileId: string) => request<{ opened: boolean }>(`/api/conversations/${id}/documents/files/${fileId}/reveal`, { method: "POST" }),
  presentationStatus: (id: string, fileId: string, signal?: AbortSignal) => request<PresentationVersionReport>(`/api/conversations/${id}/documents/files/${fileId}/presentation-status`, { signal }),
  updatePresentation: (id: string, fileId: string, action: { sha256: string } & ({ kind: "audit" | "visual" | "review" } | { kind: "page"; page: number })) =>
    request<{ fileId: string }>(`/api/conversations/${id}/documents/files/${fileId}/presentation-status`, { method: "POST", body: JSON.stringify(action) }),
  createWpsPreview: (id: string, fileId: string, first = 1) => request<{ id: string; secret: string; first: number; last: number; total: number }>(`/api/conversations/${id}/documents/files/${fileId}/wps-preview`, { method: "POST", body: JSON.stringify({ first }) }),
  wpsPreviewStatus: () => request<{ serviceAvailable: boolean }>("/api/wps-preview/status"),
  wpsPreviewPage: async (id: string, secret: string, page: number) => {
    const response = await fetch(apiUrl(`/api/wps-preview/${id}/pages/${page}`), { headers: { Authorization: `Bearer ${secret}` } });
    if (!response.ok) throw new Error(`第 ${page} 页预览尚未生成或读取失败`);
    return response.blob();
  },
  closeWpsPreview: (id: string, secret: string) => request<{ closed: boolean }>(`/api/wps-preview/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${secret}` } }),
  wpsPreviewDiagnostics: (id: string, secret: string) => request<{ files: string[]; ready: number; total: number; first: number; last: number }>(`/api/wps-preview/${id}/diagnostics`, { headers: { Authorization: `Bearer ${secret}` } }),
  downloadWorkspaceFile: async (id: string, fileId: string, filename: string) => {
    const response = await fetch(apiUrl(`/api/conversations/${id}/documents/files/${fileId}`));
    if (!response.ok) throw new Error("文件不存在或不可访问");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (isTauriRuntime()) {
      const target = await save({ defaultPath: filename }); if (!target) return false;
      await writeFile(target, bytes); return true;
    }
    const url = URL.createObjectURL(new Blob([bytes])); const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); return true;
  },
  downloadDocumentOutput: async (id: string, outputId: string, filename: string) => {
    const response = await fetch(apiUrl(`/api/conversations/${id}/document-outputs/${outputId}`));
    if (!response.ok) { const payload = await response.json(); throw new Error(payload.error?.message || "文件下载失败"); }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (isTauriRuntime()) {
      const target = await save({ defaultPath: filename, filters: [{ name: "PowerPoint", extensions: ["pptx"] }] });
      if (!target) return false;
      await writeFile(target, bytes); return true;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }));
    const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); return true;
  },
  downloadMindPptx: async (id: string, documentId: string, filename: string) => {
    const response = await fetch(apiUrl(`/api/conversations/${id}/mind-documents/${documentId}/pptx`), { method: "POST" });
    if (!response.ok) { const payload = await response.json(); throw new Error(payload.error?.message || "PPT 生成失败"); }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (isTauriRuntime()) {
      const target = await save({ defaultPath: filename, filters: [{ name: "PowerPoint", extensions: ["pptx"] }] });
      if (!target) return false;
      await writeFile(target, bytes); return true;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }));
    const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); return true;
  },
  conversationDocumentAsFile: async (id: string, documentId: string, fileName: string, signal?: AbortSignal) => {
    const response = await fetch(apiUrl(`/api/conversations/${id}/documents/items/${documentId}/file`), signal ? { signal } : undefined);
    if (!response.ok) throw new Error(`读取文档失败：HTTP ${response.status}`);
    const blob = await response.blob();
    return new File([blob], fileName, { type: "application/octet-stream" });
  },
  uploadConversationDocuments: (id: string, documents: Array<{ name: string; content: string }>) =>
    request<ConversationView>(`/api/conversations/${id}/documents`, {
      method: "POST",
      body: JSON.stringify({ documents }),
    }),
  // ── 无限画布（FREE_CANVAS_PLAN.md） ───────────────────────────────────────
  boards: () => request<BoardSummary[]>("/api/boards"),
  board: (id: string) => request<BoardView>(`/api/boards/${id}`),
  createBoard: (input: { title?: string; projectId?: string } = {}) => request<BoardView>("/api/boards", {
    method: "POST",
    body: JSON.stringify(input),
  }),
  importBoard: (file: unknown) => request<{ board: BoardView; missingAssets: string[] }>("/api/boards/import", {
    method: "POST",
    body: JSON.stringify({ file }),
  }),
  importBoardPackage: (file: File) => {
    const body = new FormData();
    body.set("file", file);
    return request<{ board: BoardView; boards: number; media: number }>("/api/boards/import-package", { method: "POST", body });
  },
  exportBoardPackage: async (id: string) => {
    const response = await fetch(apiUrl(`/api/boards/${encodeURIComponent(id)}/package`));
    if (response.ok) return response.blob();
    const result = await response.json().catch(() => null) as ApiResponse<unknown> | null;
    throw new ApiError(result?.error?.message ?? "工程包导出失败", response.status, result?.error?.code ?? "");
  },
  templates: () => request<CanvasTemplateSummary[]>("/api/templates"),
  storyboardProject: (id: string) => request<StoryboardProject>(`/api/storyboard-projects/${id}`),
  storyboardProduction: (id: string, boardId: string) => request<StoryboardProduction>(`/api/storyboard-projects/${id}/boards/${boardId}/production`),
  pinStoryboardDelivery: (id: string, boardId: string, input: { revision: number; shotId: string; role: StoryboardMediaRole; nodeId: string | null }) =>
    request<StoryboardProduction>(`/api/storyboard-projects/${id}/boards/${boardId}/delivery`, { method: "PUT", body: JSON.stringify(input) }),
  syncStoryboardReferences: (id: string, boardId: string, input: { revision: number; boardVersion: number; shotIds: string[] }) =>
    request<{ updated: number; board: BoardView }>(`/api/storyboard-projects/${id}/boards/${boardId}/references`, { method: "POST", body: JSON.stringify(input) }),
  splitStoryboardShot: (id: string, revision: number, shotId: string) => request<{ shots: Array<{ prompt: string; videoPrompt: string; dialogue: string; sourceText: string; shotSize: string; cameraMove: string }> }>(`/api/storyboard-projects/${id}/split`, { method: "POST", body: JSON.stringify({ revision, shotId }) }),
  storyboardPreview: (id: string) => request<StoryboardPreviewBoard[]>(`/api/storyboard-projects/${id}/preview`),
  /** 把分镜改动同步到已导入的画布节点 */
  syncStoryboardCanvas: (id: string) =>
    request<{ boards: number; nodes: number; conflicts: string[] }>(`/api/storyboard-projects/${id}/sync-canvas`, { method: "POST" }),

  stylePresets: () => request<StylePreset[]>("/api/style-presets"),
  createStylePreset: (input: StylePresetInput) => request<StylePreset>("/api/style-presets", { method: "POST", body: JSON.stringify(input) }),
  updateStylePreset: (id: string, input: StylePresetInput) => request<StylePreset>(`/api/style-presets/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteStylePreset: (id: string) => request<{ deleted: true }>(`/api/style-presets/${id}`, { method: "DELETE" }),

  /** 导出剪映草稿：素材复制进目标目录下的同名草稿文件夹 */
  exportStoryboardDraft: (id: string, input: { boardId: string; targetDir: string; name?: string }) =>
    request<{ path: string; clips: number; skipped: number; durationSeconds: number; subtitlesPath?: string }>(`/api/storyboard-projects/${id}/draft`, { method: "POST", body: JSON.stringify(input) }),
  saveStoryboardProject: (id: string, revision: number, data: StoryboardProjectData) => request<StoryboardProject>(`/api/storyboard-projects/${id}`, { method: "PUT", body: JSON.stringify({ revision, data }) }),
  storyboardSelectionTemplate: (id: string, revision: number, shotIds: string[]) => request<CanvasTemplate>(`/api/storyboard-projects/${id}/templates`, { method: "POST", body: JSON.stringify({ revision, shotIds }) }),
  template: (id: string) => request<CanvasTemplate>(`/api/templates/${id}`),
  saveBoardSelectionTemplate: (boardId: string, input: { name: string; nodeIds: string[]; inputIds: string[]; outputIds: string[] }) =>
    request<CanvasTemplate>(`/api/boards/${boardId}/save-template`, { method: "POST", body: JSON.stringify(input) }),
  updateTemplate: (id: string, patch: { name?: string; description?: string }) =>
    request<CanvasTemplate>(`/api/templates/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteTemplate: (id: string) =>
    request<{ deleted: true }>(`/api/templates/${id}`, { method: "DELETE" }),
  migrateStoryboards: (input: { replaceExisting?: boolean } = {}) => request<{
    migrated: Array<{
      conversationId: string; title: string; boardId: string; templateId: string; nodeCount: number; version: number;
    }>;
    skipped: number;
    failed: Array<{ conversationId: string; message: string }>;
  }>("/api/templates/migrate-storyboards", {
    method: "POST",
    body: JSON.stringify(input),
  }),
  cleanupStoryboards: () => request<{ cleaned: string[]; skipped: number }>(
    "/api/templates/cleanup-storyboards",
    { method: "POST" },
  ),
  createBoardFromTemplate: (templateId: string, title?: string) =>
    request<BoardView>("/api/boards/from-template", {
      method: "POST",
      body: JSON.stringify({ templateId, ...(title ? { title } : {}) }),
    }),
  importTemplateToBoard: (boardId: string, templateId: string, values?: Record<string, { text?: string; assetId?: string }>) =>
    request<{ board: BoardView; addedNodes: number }>(`/api/boards/${boardId}/templates`, {
      method: "POST",
      body: JSON.stringify({ templateId, values }),
    }),
  renameBoard: (id: string, title: string) => request<BoardView>(`/api/boards/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ title }),
  }),
  saveBoard: (id: string, input: {
    doc: BoardDoc;
    viewport?: BoardViewport;
    baseVersion: number;
    reason?: string;
  }) => request<BoardView>(`/api/boards/${id}`, {
    method: "PUT",
    body: JSON.stringify(input),
  }),
  saveBoardSelection: (id: string, selection: string[]) => request<{ saved: true }>(`/api/boards/${id}/selection`, {
    method: "PUT",
    body: JSON.stringify({ selection }),
  }),
  saveBoardUiState: (id: string, uiState: BoardUiState) => request<{ saved: true }>(`/api/boards/${id}/ui-state`, {
    method: "PUT",
    body: JSON.stringify({ uiState }),
  }),
  saveBoardViewport: (id: string, viewport: BoardViewport) => request<BoardView>(`/api/boards/${id}/viewport`, {
    method: "PUT",
    body: JSON.stringify({ viewport }),
  }),
  undoBoard: (id: string, baseVersion: number) => request<BoardView>(`/api/boards/${id}/undo`, {
    method: "POST",
    body: JSON.stringify({ baseVersion }),
  }),
  redoBoard: (id: string, baseVersion: number) => request<BoardView>(`/api/boards/${id}/redo`, {
    method: "POST",
    body: JSON.stringify({ baseVersion }),
  }),
  claimBoardFrame: (boardId: string, requestId: string) => request<{ claimed: boolean }>(`/api/boards/${boardId}/frame-requests/${requestId}/claim`, { method: "POST" }),
  completeBoardFrame: (boardId: string, requestId: string, result: { assetId?: string; error?: string }) => request<{ accepted: boolean }>(`/api/boards/${boardId}/frame-requests/${requestId}/complete`, { method: "POST", body: JSON.stringify(result) }),
  boardNodeVersions: (boardId: string, nodeId: string) => request<Task[]>(`/api/boards/${boardId}/nodes/${nodeId}/versions`),
  boardTasks: (boardId: string) => request<BoardTaskSummary[]>(`/api/boards/${boardId}/tasks`),
  boardHistory: (id: string) => request<{
    currentVersion: number;
    entries: Array<{ version: number; reason: string; createdAt: string; current: boolean }>;
  }>(`/api/boards/${id}/history`),
  restoreBoardVersion: (id: string, version: number, baseVersion: number) =>
    request<BoardView>(`/api/boards/${id}/history/${version}/restore`, {
      method: "POST",
      body: JSON.stringify({ baseVersion }),
    }),
  generateBoardNode: (id: string, input: {
    nodeId: string;
    expectedChannelId?: string;
    overrides?: {
      prompt?: string;
      model?: string;
      size?: string;
      imageSize?: string;
      quality?: string;
      complexity?: GenerationInput["complexity"];
      seedreamOptions?: GenerationInput["seedreamOptions"];
      count?: number;
      videoMode?: BoardVideoMode;
      durationSeconds?: number;
      resolution?: string;
      audio?: boolean;
      audioKind?: BoardAudioKind;
      voice?: string;
      ttsStyle?: string;
      instrumental?: boolean;
      timeoutSeconds?: number;
    };
  }) => request<{
    board: BoardView;
    task: Task | null;
    taskIds?: string[];
    kind: "image" | "video" | "text" | "audio";
    resultNodeIds: string[];
    configNodeId: string;
    prompt: string;
    referenceCount: number;
    modelAlias: string;
  }>(`/api/boards/${id}/generate`, {
    method: "POST",
    body: JSON.stringify(input),
  }),
  cancelBoardTask: (id: string, taskId: string) =>
    request<Task>(`/api/boards/${id}/tasks/${taskId}/cancel`, { method: "POST" }),
  retryBoardTask: (id: string, taskId: string, restore = false) =>
    request<{ task: Task; resultNodeIds: string[]; configNodeId: string }>(
      `/api/boards/${id}/tasks/${taskId}/retry`,
      { method: "POST", body: JSON.stringify({ intent: restore ? "restore" : "regenerate" }) },
    ),
  boardAssets: (id: string) => request<Asset[]>(`/api/boards/${id}/assets`),
  boardProjectAssets: (id: string, options: { kind: string; query: string; offset: number }) => {
    const query = new URLSearchParams({ kind: options.kind, q: options.query, offset: String(options.offset) });
    return request<{ items: Asset[]; hasMore: boolean }>(`/api/boards/${encodeURIComponent(id)}/project-assets?${query}`);
  },
  linkBoardAsset: (id: string, assetId: string) => request<Asset>(`/api/boards/${id}/assets/${assetId}/link`, { method: "POST" }),
  addAssetsToBoard: (id: string, items: Array<{ assetId: string; title?: string; prompt?: string }>, source?: "project") =>
    request<{
      board: BoardView;
      added: Array<{ assetId: string; nodeRef: string }>;
      skipped: number;
    }>(`/api/boards/${id}/${source === "project" ? "project-assets/insert" : "bridge/assets"}`, {
      method: "POST",
      body: JSON.stringify({ items }),
    }),
  appendConversationCanvas: (id: string, assetIds: string[]) =>
    request<{
      conversationId: string;
      canvasAssetIds: string[];
      added: string[];
      skipped: number;
    }>(`/api/conversations/${id}/canvas/append`, {
      method: "POST",
      body: JSON.stringify({ assetIds }),
    }),
  uploadBoardAsset: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request<Asset>(`/api/boards/${id}/assets`, { method: "POST", body: form });
  },
  deleteBoardAsset: (id: string, assetId: string) =>
    request<BoardView>(`/api/boards/${id}/assets/${assetId}`, { method: "DELETE" }),
  deleteBoard: (id: string) => request<{ threadId: string }>(`/api/boards/${id}`, { method: "DELETE" }),
  /**
   * §13.5 视频确认卡片 / 会话额度提醒的两个出口。
   *
   * `args` 是卡片上改过的视频参数。服务端执行的是落库的那份 `tool_args_json`，
   * 所以改动必须跟着这次确认一起提交——单独开个保存接口的话，
   * 用户改完直接点确认就会用上旧值。
   */
  confirmMessage: (id: string, messageId: string, decision: "approve" | "reject", args?: Record<string, unknown>) =>
    request<{ decision: string }>(`/api/conversations/${id}/confirm`, {
      method: "POST",
      body: JSON.stringify({ messageId, decision, args }),
    }),

  /**
   * 会话事件流（§14）。
   *
   * 用 EventSource 而不是 fetch + ReadableStream：它是 GET、自带断线重连，
   * 而「发消息」和「收事件」分成两个请求之后，重连时不需要重放任何东西——
   * 重连成功会触发一次 `open`，调用方在那里重新拉一遍会话即可补齐错过的消息。
   */
  openTaskStream(handlers: { onTask: (task: Task) => void; onOpen: () => void; onError: () => void }, scope?: "library"): () => void {
    const url = apiUrl(scope ? `/api/generations/events?scope=${scope}` : "/api/generations/events");
    return subscribeTaskEvents(url, handlers);
  },

  openConversationStream(
    id: string,
    handlers: {
      onEvent: (event: AgentStreamEvent) => void;
      onOpen?: () => void;
      onError?: () => void;
    },
  ): () => void {
    const source = new EventSource(apiUrl(`/api/conversations/${id}/events`));
    source.onmessage = (event: MessageEvent<string>) => {
      try {
        handlers.onEvent(JSON.parse(event.data) as AgentStreamEvent);
      } catch {
        // 单个坏掉的事件不该掐断整条流
      }
    };
    source.onopen = () => handlers.onOpen?.();
    source.onerror = () => handlers.onError?.();
    return () => source.close();
  },

  submitVideoOverview: (id: string, requestId: string, frames: VideoOverviewFrames, signal: AbortSignal) =>
    request<{ accepted: boolean }>(`/api/conversations/${id}/video-overview/${requestId}`, {
      method: "POST", body: JSON.stringify(frames), signal,
    }),

  assetUrl: (url: string) => apiUrl(url),
  assetThumbnail: (asset: Asset) => {
    const url = asset.mimeType === "image/svg+xml" ? asset.url : asset.thumbUrl;
    return url ? apiUrl(url) : null;
  },
  assetDimensions: (id: string, signal?: AbortSignal) =>
    request<{ width: number; height: number }>(`/api/assets/${encodeURIComponent(id)}/dimensions`, { signal }),
  assetAsFile: async (asset: Pick<Asset, "url" | "mimeType" | "fileName">, signal?: AbortSignal) => {
    const response = await fetch(apiUrl(asset.url), signal ? { signal } : undefined);
    if (!response.ok) throw new Error(`读取素材失败：HTTP ${response.status}`);
    const blob = await response.blob();
    const type = blob.type || asset.mimeType || "image/png";
    return new File([blob], asset.fileName, { type });
  },
  downloadAsset: async (asset: Asset) => {
    const separator = asset.url.includes("?") ? "&" : "?";
    const isVideo = asset.mimeType.startsWith("video/");
    const isAudio = asset.mimeType.startsWith("audio/");
    const fileType = isVideo ? "视频" : isAudio ? "音频" : "图片";

    if (isTauriRuntime()) {
      const extension = assetExtension(asset);
      // 用修正后的扩展名拼默认文件名；旧记录里的 .m4a 图片也能存成 .png
      const stem = asset.fileName.replace(/\.[^.]+$/, "") || "asset";
      const defaultPath = `${stem}.${extension}`;
      const destination = await save({
        title: `保存${fileType}`,
        defaultPath,
        filters: [{ name: fileType, extensions: [extension] }],
      });
      if (!destination) return false;

      const response = await fetch(apiUrl(`${asset.url}${separator}download=1`));
      if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`);
      await writeFile(destination, new Uint8Array(await response.arrayBuffer()));
      return true;
    }

    const response = await fetch(apiUrl(`${asset.url}${separator}download=1`));
    if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`);
    const objectUrl = URL.createObjectURL(await response.blob());
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `${asset.fileName.replace(/\.[^.]+$/, "") || "asset"}.${assetExtension(asset)}`;
    anchor.style.display = "none";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    return true;
  },
};
