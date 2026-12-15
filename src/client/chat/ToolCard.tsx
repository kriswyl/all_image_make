import "./tool-card.css";
/**
 * 工具调用卡片（AGENT_PLAN.md §14 的 `plan` / `progress` / `message` 三个事件都落在这张卡上）。
 *
 * 一次工具调用在库里是**两行**：assistant 那行存大脑的计划和 `say`，
 * tool 那行存结果。渲染时把后面那行折进前面的卡片里，
 * 用户看到的就是「他说要做什么 → 做成了什么」一件事，而不是两条消息。
 */
import { LoadingIndicator } from "../ui/LoadingIndicator";
import { AlertCircle, CheckCircle2, ChevronDown, Clapperboard, Download, Eye, FileDown, FileText, Film, History as HistoryIcon, Image as ImageIcon, Layers, LayoutGrid, Maximize2, Mic, Music, Search, SlidersHorizontal, Sparkles, Wand2 } from "lucide-react";
import { useState } from "react";
import { api, isTauriRuntime } from "../api";
import { ChatThumbnail } from "./ChatThumbnail";
import { StoryboardReview } from "./StoryboardReview";
import { WpsPreview } from "./WpsPreview";
import { PresentationFileReport } from "./PresentationFileReport";
import { WorkflowProgress } from "./WorkflowProgress";
import { MediaReviewCard, VideoOverviewCard } from "./MediaReviewCard";
import { WorkspaceSkillDraftCard } from "./WorkspaceSkillDraftCard";
import type { WorkspaceImageReview, WorkspaceSkillDraft } from "../../shared/local-workspace";
import { mediaReviewSchema, videoOverviewSchema } from "../../shared/media-review";
import { chatWebToolResultSchema, isChatWebTool } from "../../shared/chat-web";
import { WebSources } from "./WebSources";
import { presentationReportSchema } from "../../shared/presentation-report";
import { confirmGeneration } from "../generation-confirm";
import { ASSET_DRAG_TYPE } from "../useFileDrop";
import { LazyVideoThumb } from "../LazyVideoThumb";
import { ParamChips } from "../ParamChips";
import {
  agentToolLabels, assetRef, readCanvasAssetIds, readParamNotes,
  type AgentToolName, type CanvasAsset, type ChatMessage, type ToolResult,
} from "../../shared/agent-types";
import type { Asset, TaskStatus } from "../../shared/types";
import { statusLabels } from "../task-ui";
import { MUSIC_MODE_LABELS } from "../../shared/suno";
import {
  midjourneyButtonLabel, midjourneyUsableButtons, type MidjourneyButton,
} from "../../shared/midjourney";
import { MidjourneyActions } from "../ui/MidjourneyActions";

/** 已下线的旧工具：只用于把历史消息里的工具卡显示成人话，不再出现在工具清单里 */
const LEGACY_TOOL_LABELS: Record<string, string> = {
  create_storyboard: "拆分镜（旧）",
  tag_storyboard_characters: "标注角色 / 场景（旧）",
};

const TOOL_ICONS: Record<AgentToolName, typeof ImageIcon> = {
  generate_image: ImageIcon,
  edit_image: Sparkles,
  view_images: Eye,
  media_review: Film,
  web_search: Search,
  read_web_page: FileText,
  set_canvas: Layers,
  optimize_prompt: Wand2,
  generate_video: Film,
  generate_music: Music,
  generate_speech: Mic,
  create_storyboard_template: Clapperboard,
  create_canvas_template: LayoutGrid,
  document_read: FileText,
  document_make_pptx: FileDown,
  capability_search: Search,
  model_search: Search,
  model_inspect: Search,
  doc_list: FileText,
  doc_delete: FileText,
  doc_read: FileText,
  workspace_list: Search,
  workspace_read: FileText,
  workspace_use_image: ImageIcon,
  workspace_review_images: Eye,
  workspace_load_skill: FileText,
  workspace_draft_skill: FileText,
  doc_search: FileText,
  doc_create: FileDown,
  doc_edit: FileDown,
  doc_convert: FileDown,
  presentation_spec_update: FileText,
  plan_update: CheckCircle2,
  board_read: Eye,
  board_apply: SlidersHorizontal,
  board_generate: Sparkles,
  board_generate_batch: Sparkles,
  board_check: CheckCircle2,
  board_storyboard: Clapperboard,
  board_storyboard_update: Clapperboard,
  board_assets: Layers,
  board_versions: HistoryIcon,
  board_view_images: Eye,
  board_extract_frame: Film,
  ask: Sparkles,
  reply: Sparkles,
};

export interface TaskProgress {
  status: string;
  progress: number | null;
}

/** 工具结果里给用户看的那几个字段，各工具不一样 */
function resultDetail(tool: AgentToolName, result: ToolResult | null) {
  const data = result?.data;
  if (!data) return [];
  const rows: Array<[string, string]> = [];
  if (typeof data.model === "string") rows.push(["模型", data.model]);
  if (tool === "optimize_prompt" && typeof data.prompt === "string") rows.push(["优化后", data.prompt]);
  if (tool === "generate_image" || tool === "edit_image") {
    if (typeof data.count === "number" && data.count > 1) rows.push(["张数", String(data.count)]);
  }
  if (tool === "generate_music") {
    const mode = typeof data.musicMode === "string" && Object.hasOwn(MUSIC_MODE_LABELS, data.musicMode)
      ? data.musicMode as keyof typeof MUSIC_MODE_LABELS : "inspiration";
    rows.push(["方式", MUSIC_MODE_LABELS[mode]]);
    if (typeof data.musicResultModels === "string" && data.musicResultModels) rows.push(["成品模型", data.musicResultModels]);
    if (typeof data.musicWarning === "string" && data.musicWarning) rows.push(["成品状态", data.musicWarning]);
    if (typeof data.musicTitle === "string") rows.push(["标题", data.musicTitle]);
    if (typeof data.musicTags === "string") rows.push(["曲风", data.musicTags]);
    if (mode !== "sound" && data.musicInstrumental === true) rows.push(["纯音乐", "是"]);
  }
  if (typeof data.round === "number") rows.push(["轮次", `第 ${data.round} 轮`]);
  if (typeof data.templateId === "string") {
    if (typeof data.templateName === "string") rows.push(["模板", data.templateName]);
    if (typeof data.templateNodeCount === "number") rows.push(["节点数", `${data.templateNodeCount} 个`]);
    if (typeof data.templateGroupCount === "number" && data.templateGroupCount > 0) {
      rows.push(["分组", `${data.templateGroupCount} 个`]);
    }
  }
  // set_canvas 一次设了多张时把整组列出来：ToolResult.assetId 只装得下主图，
  // 卡片上不写，用户就只能看见「切到 #a3f1」，看不到另外两张也被设进去了
  const canvasIds = readCanvasAssetIds(data);
  if (canvasIds.length > 1) rows.push(["画布", canvasIds.map((id) => assetRef(id)).join("、")]);
  // 模型是怎么选中的：优先用工具给的原话（可能是「按你设的默认模型用了 X」，
  // 也可能是「你设的默认模型 Y 已经不可用了」），老记录没有这句话时才退回原来的笼统说法
  if (typeof data.aliasNote === "string") rows.push(["模型来源", data.aliasNote]);
  else if (data.usedFallback === true) rows.push(["提示", "没认出模型名，用了默认渠道"]);
  return rows;
}

export function ToolCard({
  message,
  result: pairedResult,
  progress,
  stale = false,
  assets = [],
  onPreview,
  onPreviewMedia,
  onDiagnostics,
  onToast,
  onImportTemplate,
  onResumePresentation,
  onWorkspaceSkillSaved,
  presentationActionsEnabled = false,
}: {
  message: ChatMessage;
  result: ChatMessage | null;
  progress?: TaskProgress;
  /** 会话已经不在跑了、这一行又没等到结果——那就是这一轮被中断了（进度条也不该再转） */
  stale?: boolean;
  /** 本会话的全部素材（图 + 视频），用来把 assetId 还原成 mimeType 和缩略图 */
  assets?: CanvasAsset[];
  onPreview?: (assetId: string) => void;
  onPreviewMedia?: (assetId: string, startMs: number) => void;
  /** 打开应用内诊断弹窗；Tauri webview 会拦掉 window.open，所以不能再走新窗口 */
  onDiagnostics?: (taskId: string) => void;
  onToast?: (kind: "ok" | "error", text: string) => void;
  onResumePresentation?: () => void;
  onWorkspaceSkillSaved?: () => void;
  presentationActionsEnabled?: boolean;
  onImportTemplate?: (templateId: string, name: string, description?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [wpsOpen, setWpsOpen] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [mjBusy, setMjBusy] = useState(false);
  const result = pairedResult ?? (message.role === "tool" ? message : null);
  const tool = message.toolName ?? "reply";
  const webTool = isChatWebTool(tool);
  const capabilitySearch = tool === "capability_search";
  const Icon = TOOL_ICONS[tool] ?? Sparkles;
  const payload = result?.toolResult ?? (tool === "media_review" || webTool || capabilitySearch ? message.toolResult : null);
  const [resumingQuery, setResumingQuery] = useState(false);
  const pausedTaskId = payload?.error === "VIDEO_TIMEOUT" ? result?.taskId : null;
  const querying = resumingQuery || Boolean(pausedTaskId && progress?.status === "running");
  async function continueQuery(taskId: string) {
    setResumingQuery(true);
    try { await api.continueTaskQuery(taskId); }
    catch (error) { onToast?.("error", error instanceof Error ? error.message : "继续查询失败"); }
    finally { setResumingQuery(false); }
  }
  /*
   * 「等结果」和「等一个永远不会来的结果」是两件事。
   *
   * 进程重启会把正在跑的那一轮带走，库里只剩一条没有结果的计划行——继续转圈
   * 会让用户一直等一件不会发生的事（实际反馈就是「任务失败了还在转圈」）。
   * 会话已经不在跑、结果又缺，就按「没跑完」如实显示。
   */
  const orphaned = !result && (stale || message.status === "error");
  const isPending = !orphaned && (!result || result.status === "pending");
  const paused = payload?.data?.presentationPaused === true;
  const workflow = payload?.data?.workflow;
  const workflowRunId = workflow && typeof workflow === "object" && typeof (workflow as Record<string,unknown>).runId === "string" ? String((workflow as Record<string,unknown>).runId) : null;
  const presentation = presentationReportSchema.safeParse(payload?.data?.presentation).data;
  const mediaReview = tool === "media_review" ? mediaReviewSchema.safeParse(payload?.data?.mediaReview).data : undefined;
  const videoOverview = tool === "media_review" ? videoOverviewSchema.safeParse(payload?.data?.videoOverview).data : undefined;
  const webEvidence = webTool ? chatWebToolResultSchema.safeParse(payload?.data?.web).data : undefined;
  const failed = !paused && ((result && result.status === "error") || payload?.ok === false);
  const detail = resultDetail(tool, payload);
  const paramNotes = readParamNotes(payload?.data);
  const args = message.toolArgs ?? {};
  const nativeTool = webTool || tool.startsWith("workspace_") || ["doc_list", "doc_delete", "doc_read", "doc_search", "doc_create", "doc_edit", "doc_convert", "presentation_spec_update", "plan_update", "media_review"].includes(tool);
  const workspaceSkillDraft = result?.toolResult?.data?.workspaceSkillDraft as WorkspaceSkillDraft | undefined;
  const workspaceImageId = result?.toolResult?.data?.workspaceImageId;
  const workspaceImageReview = result?.toolResult?.data?.workspaceImageReview as WorkspaceImageReview | undefined;
  const nativeArgLabels: Record<string, string> = { fileId: "文件 ID", to: "目标格式", kind: "文件类型", name: "文件名", offset: "起始位置", limit: "读取行数", steps: "步骤数", page: "页码" };
  const nativeArgs = nativeTool ? Object.entries(args).filter(([key, value]) => key in nativeArgLabels && (typeof value === "string" || typeof value === "number")) : [];
  const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
  // set_canvas 的 assetId 是「切到哪张」，一样值得点开看一眼
  const assetId = result?.assetId ?? null;
  /**
   * 素材表里的 mimeType 才是权威：它是**现在**从库里算出来的，
   * 所以这条改动之前落库的老记录也照样判得对（`toolResult.mimeType` 只写在
   * 之后落库的消息上，光靠它的话，用户截图里那条视频记录还是会被当图片渲染）。
   */
  const produced = assetId ? assets.find((item) => item.asset.id === assetId)?.asset ?? null : null;
  const isVideoResult = produced
    ? produced.mimeType.startsWith("video/")
    // 这一轮刚落的库、还没走过那次全量刷新：退回 ToolResult 里带的那份
    : payload?.mimeType?.startsWith("video/") ?? false;
  const isAudioResult = produced
    ? produced.mimeType.startsWith("audio/")
    : payload?.mimeType?.startsWith("audio/") ?? false;
  const resultAssetIds = payload?.assetIds?.length ? payload.assetIds : assetId ? [assetId] : [];
  const imageTask = tool === "generate_image" || tool === "edit_image";
  const resultTaskId = result?.taskId ?? payload?.taskId ?? produced?.taskId;
  const imageResultIds = imageTask && resultTaskId ? [...new Set([
    ...resultAssetIds,
    ...assets.filter(({ asset }) => asset.taskId === resultTaskId && asset.mimeType.startsWith("image/")).map(({ asset }) => asset.id),
  ])] : resultAssetIds;
  const mjButtons = midjourneyUsableButtons(
    Array.isArray(payload?.data?.midjourneyButtons)
      ? payload.data.midjourneyButtons as MidjourneyButton[]
      : [],
  );
  const mjTaskId = typeof payload?.data?.midjourneyTaskId === "string"
    ? payload.data.midjourneyTaskId : result?.taskId;
  const [deletedWorkspaceFile, setDeletedWorkspaceFile] = useState(false);
  const pendingWorkspaceDeletion = payload?.data?.pendingDelete === true;
  const workspaceFileId = typeof payload?.data?.workspaceFileId === "string" ? payload.data.workspaceFileId : null;
  const workspaceFileName = typeof payload?.data?.workspaceFileName === "string" ? payload.data.workspaceFileName : "文档";
  async function downloadWorkspaceFile() {
    if (!workspaceFileId) return;
    setDownloadingId(workspaceFileId);
    try { if (await api.downloadWorkspaceFile(message.conversationId, workspaceFileId, workspaceFileName)) onToast?.("ok", "文件已保存"); }
    catch (error) { onToast?.("error", error instanceof Error ? error.message : "下载失败"); }
    finally { setDownloadingId(null); }
  }
  async function deleteWorkspaceFile() {
    if (!workspaceFileId || !window.confirm(`确定删除「${workspaceFileName}」？此操作无法撤销。`)) return;
    setDownloadingId(workspaceFileId);
    try { await api.deleteWorkspaceFile(message.conversationId, workspaceFileId); setDeletedWorkspaceFile(true); onToast?.("ok", "文件已删除"); }
    catch (error) { onToast?.("error", error instanceof Error ? error.message : "删除失败"); }
    finally { setDownloadingId(null); }
  }
  const documentOutputId = typeof payload?.data?.documentOutputId === "string" ? payload.data.documentOutputId : null;
  const documentFileName = typeof payload?.data?.documentFileName === "string" ? payload.data.documentFileName : "演示文稿.pptx";
  async function downloadDocument() {
    if (!documentOutputId) return;
    setDownloadingId(documentOutputId);
    try { if (await api.downloadDocumentOutput(message.conversationId, documentOutputId, documentFileName)) onToast?.("ok", "PPT 已保存"); }
    catch (error) { onToast?.("error", error instanceof Error ? error.message : "下载失败"); }
    finally { setDownloadingId(null); }
  }
  const storyboardProjectId = typeof payload?.data?.storyboardProjectId === "string" ? payload.data.storyboardProjectId : null;
  const templateId = typeof payload?.data?.templateId === "string" ? payload.data.templateId : null;
  const templateName = typeof payload?.data?.templateName === "string" ? payload.data.templateName : "画布模板";
  const templateDescription = typeof payload?.data?.templateDescription === "string"
    ? payload.data.templateDescription : undefined;

  async function downloadFile(asset: Asset) {
    if (downloadingId) return;
    setDownloadingId(asset.id);
    try {
      if (await api.downloadAsset(asset)) onToast?.("ok", "已保存");
    } catch (error) {
      onToast?.("error", error instanceof Error ? error.message : "下载失败");
    } finally {
      setDownloadingId(null);
    }
  }

  async function midjourneyAct(button: MidjourneyButton) {
    if (!mjTaskId || mjBusy) return;
    if (!confirmGeneration({ kind: `Midjourney ${midjourneyButtonLabel(button)}`, model: "Midjourney" })) return;
    setMjBusy(true);
    try {
      await api.midjourneyAction(mjTaskId, button.customId, midjourneyButtonLabel(button));
      onToast?.("ok", `已提交「${midjourneyButtonLabel(button)}」，任务在后台继续`);
    } catch (error) {
      onToast?.("error", error instanceof Error ? error.message : "Midjourney 操作提交失败");
    } finally {
      setMjBusy(false);
    }
  }

  /**
   * 胶囊上那一小串参数：优先写提示词，没有提示词就写这次动了哪张画布。
   * 压成单行——胶囊是一行高的东西，多行会把「他说了什么」挤没。
   */
  const interruption = tool === "media_review" ? "视频概述已中断。"
    : message.errorMessage?.trim() || "这一轮被中断了，没有拿到结果；请先检查已生成的文件，再决定是否重试。";
  const resultText = orphaned ? interruption
    : result?.content?.trim() || payload?.summary?.trim() || (failed ? result?.errorMessage?.trim() : undefined);
  const assistantText = message.role === "assistant" ? message.content?.trim() : undefined;
  const hasWebDetails = Boolean(webEvidence && (!failed || webEvidence.attempts.length || webEvidence.sources.length));
  const hasDetailActions = Boolean((assetId && onPreview) || produced || result?.taskId);
  const hasDetailBody = hasWebDetails || Boolean(prompt) || nativeArgs.length > 0 || detail.length > 0 || hasDetailActions;
  const capabilityData = capabilitySearch ? payload?.data?.capabilitySearch : undefined;
  const activated = capabilityData && typeof capabilityData === "object" && "activated" in capabilityData ? capabilityData.activated : undefined;
  const capabilityStatus = failed ? "查找失败" : Array.isArray(activated) ? `已开启 ${activated.length} 个能力` : "查找完成";
  const canExpand = Boolean(resultText) || hasDetailBody;
  const pillArg = (capabilitySearch
    ? isPending || orphaned ? "" : capabilityStatus
    : (open ? "" : prompt)
      || (webTool && typeof args.query === "string" ? args.query : "")
      || (typeof args.assetId === "string" ? assetRef(args.assetId) : "")
      || (!open && !isPending && !tool.startsWith("board_") ? resultText ?? "" : "")
  ).replace(/\s+/g, " ").trim();

  return (
    <div className="chat-row chat-row-assistant">
      {/* 助手说的那句话单独成一段正文，不再塞进卡片里——Codex 里正文和工具调用是两件事 */}
      {assistantText && assistantText !== resultText && !(nativeTool && isPending)
        ? <div className="tool-card-say">{assistantText}</div> : null}

      <div className={`tool-card ${failed ? "is-error" : ""} ${isPending ? "is-pending" : ""}`}>
        {/*
          一行胶囊：图标 + 工具名 + 参数摘要 + 状态，点一下才展开细节。
          原来那张卡片一上来就把提示词、参数、诊断链接全摊开，一条消息占掉半个屏。
        */}
        <button type="button" className="tool-pill" aria-expanded={canExpand ? open : undefined} disabled={!canExpand} onClick={() => setOpen((value) => !value)}>
          <span className="tool-pill-icon"><Icon size={13} /></span>
          <span className="tool-pill-name">{agentToolLabels[tool] ?? LEGACY_TOOL_LABELS[tool] ?? tool}</span>
          {pillArg ? <span className="tool-pill-arg">{pillArg}</span> : null}
          <span className="tool-pill-status">
            {isPending ? (progress ? <ProgressLabel progress={progress} /> : <LoadingIndicator variant="dots" size={24} />)
              : orphaned || paused ? <AlertCircle size={13} /> : failed ? <AlertCircle size={13} /> : <CheckCircle2 size={13} />}
            {nativeTool || orphaned || failed ? <span>{isPending ? "执行中" : orphaned ? "已中断" : paused ? "已暂停" : failed ? workspaceImageReview ? "未看完" : "失败" : "已完成"}</span> : null}
          </span>
          {canExpand ? <ChevronDown size={13} className={`tool-pill-chevron ${open ? "flip" : ""}`} /> : null}
        </button>

        {isPending && progress?.progress != null ? (
          <div className="tool-card-bar"><span style={{ width: `${Math.max(0, Math.min(100, progress.progress))}%` }} /></div>
        ) : null}

        {nativeTool && isPending && assistantText && (assistantText !== resultText || !open)
          ? <div className="tool-card-result" aria-live="polite">{assistantText}</div> : null}
        {open && resultText ? <div className="tool-card-result">{resultText}</div> : null}
        {videoOverview ? <VideoOverviewCard overview={videoOverview} onSeek={onPreviewMedia} /> : null}
        {mediaReview ? <MediaReviewCard review={mediaReview} onSeek={onPreviewMedia} /> : null}
        {workspaceSkillDraft && typeof workspaceSkillDraft.id === "string" ? <WorkspaceSkillDraftCard
          key={workspaceSkillDraft.id} conversationId={message.conversationId} draft={workspaceSkillDraft} onSaved={onWorkspaceSkillSaved} /> : null}
        {typeof workspaceImageId === "string" ? <div className="tool-card-template-action">
          <button type="button" className="secondary-button compact" onClick={() => onPreview?.(workspaceImageId)}><Eye size={13} />查看图片</button>
        </div> : null}
        {Array.isArray(workspaceImageReview?.items) ? <details className="workspace-image-review">
          <summary>逐张记录 · {workspaceImageReview.items.length} 张</summary>
          <ul>{workspaceImageReview.items.map(({ path, observation, error }) => <li key={path}>
            <strong>{path}</strong>
            <span>{observation ?? error ?? "待处理"}</span>
          </li>)}</ul>
        </details> : null}
        {pausedTaskId ? <div className="tool-card-template-action"><button type="button" className="secondary-button compact" disabled={querying} onClick={() => void continueQuery(pausedTaskId)}>{querying ? "正在查询…" : "继续查询原任务"}</button></div> : null}
        {presentation && !deletedWorkspaceFile ? <PresentationFileReport key={workspaceFileId ?? result?.id} conversationId={message.conversationId} fileId={workspaceFileId}
          initial={presentation} canUseModel={presentationActionsEnabled} onToast={onToast} /> : null}
        {workflowRunId ? <WorkflowProgress conversationId={message.conversationId} runId={workflowRunId} enabled={presentationActionsEnabled} onToast={onToast} /> : null}
        {paused && !workflowRunId && onResumePresentation ? <div className="tool-card-template-action"><button type="button" className="secondary-button compact" onClick={onResumePresentation}>继续 PPT</button></div> : null}

        {workspaceFileId && pendingWorkspaceDeletion ? <div className="tool-card-template-action"><button type="button" className="secondary-button compact" disabled={Boolean(downloadingId) || deletedWorkspaceFile} onClick={() => void deleteWorkspaceFile()}>{deletedWorkspaceFile ? "已删除" : "确认删除"}</button><span>{workspaceFileName}</span></div> : null}
        {workspaceFileId && !pendingWorkspaceDeletion ? <div className="tool-card-template-action">
          <button type="button" className="secondary-button compact" disabled={Boolean(downloadingId)} onClick={() => void downloadWorkspaceFile()}>
            {downloadingId ? <LoadingIndicator variant="dots" size={24} /> : <Download size={12} />}下载文件
          </button>
          {isTauriRuntime() ? <button type="button" className="secondary-button compact" onClick={() => {
            void api.revealWorkspaceFile(message.conversationId, workspaceFileId).catch((error) => onToast?.("error", error instanceof Error ? error.message : "无法打开目录"));
          }}>打开所在文件夹</button> : null}
          {/\.pptx$/i.test(workspaceFileName) ? <button type="button" className="secondary-button compact" onClick={() => setWpsOpen(true)}><Eye size={12} />WPS 预览</button> : null}
          <span>{workspaceFileName}</span>
        </div> : null}
        {wpsOpen && workspaceFileId ? <WpsPreview conversationId={message.conversationId} fileId={workspaceFileId} name={workspaceFileName} onClose={() => setWpsOpen(false)} /> : null}

        {documentOutputId ? <div className="tool-card-template-action"><button type="button" className="secondary-button compact" disabled={Boolean(downloadingId)} onClick={() => void downloadDocument()}>{downloadingId ? <LoadingIndicator variant="dots" size={24} /> : <Download size={12} />}下载 PPT</button><span>{documentFileName}</span></div> : null}

        {templateId ? (
          <div className="tool-card-template-action">
            <button
              type="button"
              className="secondary-button compact"
              disabled={!onImportTemplate}
              onClick={() => storyboardProjectId ? setReviewOpen(true) : onImportTemplate?.(templateId, templateName, templateDescription)}
            >
              <LayoutGrid size={12} />{storyboardProjectId ? "审阅分镜" : "导入无限画布"}
            </button>
            <span>{storyboardProjectId ? "核对并选择镜头后导入，不会自动生成" : "只创建节点和提示词，不会自动生成"}</span>
          </div>
        ) : null}

        {/* 请求参数核对留在正面（问题 1）：它本来就是「发出去没有」这件事的证据，不该藏进折叠里 */}
        {paramNotes.length ? <ParamChips notes={paramNotes} /> : null}

        {open && hasDetailBody ? (
          <div className="tool-card-body">
            {hasWebDetails && webEvidence ? <WebSources evidence={webEvidence} failed={Boolean(failed)} onError={() => onToast?.("error", "无法打开来源链接")} /> : null}
            {prompt ? <div className="tool-card-prompt">{prompt}</div> : null}
            {nativeArgs.length ? <dl className="tool-card-detail">{nativeArgs.map(([key, value]) => <div key={key}><dt>{nativeArgLabels[key]}</dt><dd>{String(value)}</dd></div>)}</dl> : null}
            {detail.length ? (
              <dl className="tool-card-detail">
                {detail.map(([key, value]) => (
                  <div key={key}><dt>{key}</dt><dd>{value}</dd></div>
                ))}
              </dl>
            ) : null}
            {hasDetailActions ? <div className="tool-card-foot">
              {assetId && onPreview ? (
                <button type="button" className="link-btn" onClick={() => onPreview(assetId)}>
                  <ImageIcon size={12} />查看结果
                </button>
              ) : null}
              {produced ? (
                <button type="button" className="link-btn" onClick={() => void downloadFile(produced)} disabled={Boolean(downloadingId)}>
                  {downloadingId === produced.id ? <LoadingIndicator variant="dots" size={24} /> : <Download size={12} />}下载
                </button>
              ) : null}
              {result?.taskId ? (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    if (onDiagnostics) onDiagnostics(result.taskId!);
                    else window.open(api.assetUrl(`/api/generations/${result.taskId}/diagnostics`), "_blank");
                  }}
                >
                  诊断
                </button>
              ) : null}
            </div> : null}
          </div>
        ) : null}

        {/*
          结果图放在卡片最底部：先读完「做了什么、参数是什么」，最后才看图。
          缩略图仍然属于这张卡片，所以拖进输入框当参考图的行为不变。
        */}
        {isAudioResult && resultAssetIds.length ? (
          <div className="tool-card-audio-list">
            {resultAssetIds.slice(0, 4).map((id) => {
              const item = assets.find((entry) => entry.asset.id === id)?.asset;
              return (
                <div className="tool-card-audio" key={id}>
                  <div className="tool-card-audio-head">
                    <span className="tool-card-audio-cover">
                      {item?.thumbUrl ? <img src={api.assetUrl(item.thumbUrl)} alt="" loading="lazy" /> : <Music size={18} />}
                    </span>
                    <span className="tool-card-audio-title">
                      <strong>{item?.title || "歌曲"}</strong>
                      {item?.duration ? <small>{Math.floor(item.duration / 60)}:{Math.floor(item.duration % 60).toString().padStart(2, "0")}</small> : null}
                    </span>
                    {item ? (
                      <button type="button" className="link-btn" onClick={() => void downloadFile(item)} disabled={Boolean(downloadingId)}>
                        {downloadingId === item.id ? <LoadingIndicator variant="dots" size={24} /> : <Download size={12} />}下载
                      </button>
                    ) : null}
                  </div>
                  <audio controls controlsList="nodownload" preload="metadata" src={api.assetUrl(item?.url ?? `/api/assets/${id}/file`)} onContextMenu={(event) => event.preventDefault()} />
                  {item?.lyrics ? (
                    <details className="music-lyrics">
                      <summary>歌词</summary>
                      <pre>{item.lyrics}</pre>
                    </details>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : !isVideoResult && imageResultIds.length > 1 && onPreview ? (
          <div className="tool-card-image-grid" role="group" aria-label={`${imageResultIds.length} 张生成图片`}>
            {imageResultIds.map((id, index) => <button type="button" key={id} className="tool-card-thumb"
              aria-label={`查看第 ${index + 1} 张图片`} onClick={() => onPreview(id)} draggable
              onDragStart={event => event.dataTransfer.setData(ASSET_DRAG_TYPE, id)}>
              <ResultThumb assetId={id} asset={assets.find(({ asset }) => asset.id === id)?.asset ?? null} isVideo={false} />
              <span className="chat-image-hint" aria-hidden="true"><Maximize2 size={11} /></span>
            </button>)}
          </div>
        ) : assetId && onPreview ? (
          <button
            type="button"
            className="tool-card-thumb"
            onClick={() => onPreview(assetId)}
            aria-label={isVideoResult ? "点开查看视频" : "点开查看大图，也可以拖到下面的输入框"}
            // 图片能拖进输入框当参考，视频不行——画布只收图片
            {...(isVideoResult ? {} : {
              draggable: true,
              onDragStart: (event: React.DragEvent) => event.dataTransfer.setData(ASSET_DRAG_TYPE, assetId),
            })}
          >
            <ResultThumb assetId={assetId} asset={produced} isVideo={isVideoResult} />
            <span className="chat-image-hint">
              <Maximize2 size={11} />
              <span>{isVideoResult ? "查看视频" : "查看大图"}</span>
            </span>
          </button>
        ) : null}

        {mjButtons.length ? (
          <MidjourneyActions
            buttons={mjButtons}
            busy={mjBusy}
            onAct={(button) => void midjourneyAct(button)}
            className="tool-card-mj"
          />
        ) : null}
      </div>
      {reviewOpen && storyboardProjectId && onImportTemplate ? <StoryboardReview id={storyboardProjectId} onClose={() => setReviewOpen(false)} onToast={onToast} onImport={onImportTemplate} /> : null}
    </div>
  );
}

/**
 * 结果缩略图（需求.md 问题 3）。
 *
 * 视频也必须能看：服务端做不出视频缩略图（缩略图走 jimp，对视频直接 404
 * `ASSET_NOT_IMAGE`），所以视频这一支交给客户端的 `<video preload="metadata">` 解码，
 * 而且**绝不能**去请求 `/thumb`——那会拿到一个 404，回退到原图后 `<img>` 也还是裂的。
 */
function ResultThumb({ assetId, asset, isVideo }: { assetId: string; asset: Asset | null; isVideo: boolean }) {
  if (isVideo) {
    const src = asset?.url ?? `/api/assets/${assetId}/file`;
    return <LazyVideoThumb src={api.assetUrl(src)} />;
  }
  return <ChatThumbnail asset={asset ?? { id: assetId }} />;
}

function ProgressLabel({ progress }: { progress: TaskProgress }) {
  const status = Object.hasOwn(statusLabels, progress.status) ? statusLabels[progress.status as TaskStatus] : "处理中";
  return <span className="tool-card-progress-label">
    <LoadingIndicator variant="dots" size={24} />{status}{progress.progress != null ? ` ${progress.progress}%` : ""}
  </span>;
}
