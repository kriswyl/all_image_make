import { useTurnQueue } from "./chat/TurnQueue";
import { HomeHeading } from "./chat/CreationHome";
import { groupSteps } from "./chat/rows";
/**
 * 对话式 Agent 工作区（AGENT_PLAN.md §17）。
 *
 * 这里是**唯一**一个「用户说的话直接变成生成任务」的界面，所以两件事必须一直可见：
 * 现在说的是哪张图（画布徽章 + 缩略条），以及助手到底调了什么（工具卡片）。
 * 少了前者，多轮改图就是盲改；少了后者，用户会以为它在自己瞎画。
 *
 * 消息流靠 SSE 增量更新，但每个 `done` 之后仍然重新拉一次会话——
 * 重连、丢事件、画布指针变化这三种情况，一次全量拉取比补逻辑便宜得多。
 *
 * 行的折叠规则在 `chat/rows.ts`：那个模块被单独拆出去，一是它有单测，
 * 二是这个文件还要 export 组件，混着 export 纯函数会让 Fast Refresh 整个失效。
 */
import { LoadingIndicator } from "./ui/LoadingIndicator";
import {
  Brain, Copy, Film, FolderInput, FolderMinus, FolderOpen, Globe, Images, ListTree, MessageSquarePlus, PenLine, Plus, Sparkles, SquarePen, Trash2, X,
} from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConversationSidebar } from "./chat/ConversationSidebar";
import { ProjectDialog } from "./chat/ProjectDialog";
import type { LocalProjectWithBoards } from "../shared/projects";
import { useWorkspaceActive } from "./WorkspaceSurface";
import { clearCompletionBadge, notifyCompletion } from "./notifications";
import { AssetLightbox } from "./chat/AssetLightbox";
import { MAX_CANVAS_IMAGES, MAX_REFERENCE_IMAGE_BYTES, isChatAdapter } from "../shared/types";
import type { Asset, Channel, DefaultModelGroup, TaskKind } from "../shared/types";
import {
  assetRef, conversationImageAttachmentLimit, usesPlainChat, videoConfirmPolicyLabels, VIDEO_CONFIRM_POLICIES, DEFAULT_CONVERSATION_TITLE, type ChatToolScope,
  type ChatMessage, type ChatVideoFrames, type ConversationStatus, type ConversationSummary,
  type ConversationView, type GenerateVideoArgs, type VideoConfirmPolicy,
} from "../shared/agent-types";
import { api, ApiError, isTauriRuntime } from "./api";
import { Composer, isImageFile, isScriptDocument } from "./chat/Composer";
import { ImageSkillCard } from "./chat/ImageSkillCard";
import type { LocalWorkspace, WorkspaceSkillInfo } from "../shared/local-workspace";
import { chatMediaMime, MAX_CHAT_MEDIA_BYTES, MAX_CHAT_MEDIA_FILES, MAX_CHAT_MEDIA_MB } from "../shared/chat-media";
import { MAX_SCRIPT_CHARS, MAX_SCRIPT_TOTAL_CHARS } from "../shared/storyboard";
import { ConfirmCard } from "./chat/ConfirmCard";
import { DeleteConversationDialog } from "./chat/DeleteConversationDialog";
import { ConversationTrashDialog } from "./chat/ConversationTrashDialog";
import type { Toast } from "./app-shared";
import { AssistantBubble as AssistantContent, StreamingBubble, SystemNote, UserBubble as UserContent } from "./chat/MessageBubble";
import { ThinkingPanel } from "./chat/ThinkingPanel";
import { ModelPanel } from "./chat/ModelPanel";
import { ModelPicker, type ModelOption } from "./chat/ModelPicker";
import { buildRows, type Row } from "./chat/rows";
import { ConversationTurnNavigation, type ConversationTurn } from "./chat/ConversationTurnNavigation";
import { formatChatForClipboard, formatMessageForClipboard } from "./chat/copy-chat";
import { copyTextToClipboard } from "./clipboard";
import { ToolCard } from "./chat/ToolCard";
import { useConversationStream } from "./chat/useConversationStream";
import { AssetLibrary } from "./chat/AssetLibrary";
import { ContextSummaryControl } from "./chat/ContextSummaryControl";
import { BINARY_DOCUMENT_ATTACHMENT, OFFICE_ATTACHMENT } from "../shared/document-formats";
import { SelectMenu } from "./ui/SelectMenu";
import { TemplateImportDialog } from "./board/TemplateImportDialog";
import { CrossModeBridgeDialog, type BridgeAssetItem } from "./board/CrossModeBridgeDialog";

const STORAGE_KEY = "yida.agent.lastConversation";

/**
 * 从 `ask` 的消息里取出可点的选项。
 *
 * 选项一直存在库里（`plan.args.options`），以前只是落库时被丢掉了，
 * 于是模型问「你要 A 还是 B」，用户面前只有一句话。这里把它们捞回来渲染成按钮。
 */
function readAskOptions(message: ChatMessage): string[] {
  if (message.plan?.tool !== "ask") return [];
  const options = message.plan.args?.options;
  if (!Array.isArray(options)) return [];
  return options.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 8);
}

/** token 数太长了，状态行只放得下 k / M 两种缩写；完整数值挂在 tooltip 上 */
function formatTokenCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(value);
}

/**
 * 画布改动的合并窗口。定 250ms 是因为它要盖住的**只有一个原生双击**——
 * 双击的两次 click 间隔在系统设置的上限附近也就 200ms 上下，比这更长的延迟
 * 会让单击「加入画布」也变得粘手。连点两张图仍然各自成一次请求，那是对的。
 */
const CANVAS_PATCH_DEBOUNCE_MS = 250;

const UserBubble = memo(UserContent);
const AssistantBubble = memo(AssistantContent);
const noOptions: string[] = [];

export function ChatView({
  channels,
  sidebarHost,
  sidebarVisible = true,
  sidebarFilter = "",
  sidebarSearchOpen,
  onToggleSidebarSearch,
  onSidebarSelect,
  onOpenBoard,
  onConfigureChannel,
  onDiagnostics,
  onToast,
}: {
  channels: Channel[];
  /** 全局侧栏里挂会话列表的节点（还没挂载完时为 null，此时不渲染列表） */
  sidebarHost: HTMLElement | null;
  sidebarVisible?: boolean;
  /** 侧栏搜索框里的词：按标题和最后一条消息过滤会话列表，空串表示不过滤 */
  sidebarFilter?: string;
  sidebarSearchOpen?: boolean;
  onToggleSidebarSearch?: () => void;
  onSidebarSelect?: () => void;
  onOpenBoard?: (id: string) => void;
  /** 模型面板里的「调整」：直接把那个渠道的编辑弹窗打开 */
  onConfigureChannel?: (channel: Channel) => void;
  /** 工具卡片里的「诊断」：打开应用内诊断弹窗（Tauri 里 window.open 会被拦掉） */
  onDiagnostics?: (taskId: string) => void;
  onToast: (kind: "ok" | "error", text: string, action?: Toast["action"]) => void;
}) {
  const active = useWorkspaceActive();
  const brains = useMemo(() => channels.filter((channel) => isChatAdapter(channel.adapterType) && channel.enabled), [channels]);

  const [list, setList] = useState<Array<ConversationSummary & { running: boolean }>>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<ConversationView | null>(null);
  const plainChat = usesPlainChat(view);
  const attachmentLimit = conversationImageAttachmentLimit(view);
  const unified = view?.toolScope != null;
  const [changingScope, setChangingScope] = useState(false);
  const [changingWeb, setChangingWeb] = useState(false);
  // 发送时要在同一次事件里读到「刚上传 / 刚并入」的画布，不等 React 下一次渲染
  const viewRef = useRef(view);
  viewRef.current = view;
  const [status, setStatus] = useState<ConversationStatus>("idle");
  const [capabilities, setCapabilities] = useState<Array<{
    alias: string; kind: TaskKind; model: string; channelName: string; channelId: string; adapterType: string;
  }>>([]);
  /** 默认生图 / 生视频 / 音乐 / 语音模型，空串表示不指定、用该类里第一个 */
  const [defaults, setDefaults] = useState<Record<DefaultModelGroup, string>>({
    image: "", video: "", music: "", speech: "",
  });
  const [preview, setPreviewId] = useState<string | null>(null);
  const [previewStartMs, setPreviewStartMs] = useState<number | null>(null);
  const setPreview = useCallback((next: React.SetStateAction<string | null>) => {
    setPreviewStartMs(null);
    setPreviewId(next);
  }, []);
  const [libraryPreview, setLibraryPreview] = useState<Asset | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [workspaces, setWorkspaces] = useState<LocalWorkspace[]>([]);
  const [addingWorkspace, setAddingWorkspace] = useState(false);
  const [projects, setProjects] = useState<LocalProjectWithBoards[]>([]);
  const [editProject, setEditProject] = useState<LocalProjectWithBoards | "create" | null>(null);
  const [moveConversation, setMoveConversation] = useState<{ id: string; projectId?: string } | null>(null);
  const projectRequest = useRef(0);
  const refreshProjects = useCallback(async () => {
    const requestId = ++projectRequest.current;
    const next = await api.projects();
    if (requestId === projectRequest.current) setProjects(next);
  }, []);
  useEffect(() => {
    if (!active || !sidebarHost) return;
    void refreshProjects().catch(() => undefined);
    return () => { projectRequest.current += 1; };
  }, [active, refreshProjects, sidebarHost]);
  const [loadedSkills, setLoadedSkills] = useState<{ id: string; items: WorkspaceSkillInfo[] } | null>(null);
  const [workspaceSkillsVersion, setWorkspaceSkillsVersion] = useState(0);
  const [boardAsset, setBoardAsset] = useState<BridgeAssetItem | null>(null);
  const [chatAssetIds, setChatAssetIds] = useState<string[]>([]);
  const [libraryAttachments, setLibraryAttachments] = useState<Asset[] | null>(null);
  const [chatVideoFrames, setChatVideoFrames] = useState<ChatVideoFrames | null>(null);
  useEffect(() => {
    let current = true;
    void api.localWorkspaces().then((list) => { if (current) setWorkspaces(list); }).catch(() => {});
    return () => { current = false; };
  }, []);
  useEffect(() => {
    setChatAssetIds([]); setLibraryAttachments(null); setChatVideoFrames(null); setLibraryOpen(false); setBoardAsset(null); setLibraryPreview(null); setPreview(null);
  }, [activeId]);
  const currentWorkspaceId = view?.id === activeId ? view?.workspaceId : undefined;
  const activeWorkspace = workspaces.find(({ id }) => id === currentWorkspaceId);
  const workspaceSkills = view?.toolScope !== "conversation" && loadedSkills?.id === currentWorkspaceId ? loadedSkills?.items : undefined;
  useEffect(() => {
    if (!currentWorkspaceId) return;
    let current = true;
    void api.workspaceSkills(currentWorkspaceId).then((items) => {
      if (current) setLoadedSkills({ id: currentWorkspaceId, items });
    }).catch(() => {});
    return () => { current = false; };
  }, [currentWorkspaceId, workspaceSkillsVersion]);
  const [templateImport, setTemplateImport] = useState<{
    id: string; name: string; description?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  /** 正在上传自己带的图（需求.md 问题 4）：传的时候不让再点一次 */
  const [uploading, setUploading] = useState(false);
  /** 会话列表的右键菜单：位置固定在视口里，避免被侧栏滚动裁掉 */
  const [convMenu, setConvMenu] = useState<{ target: "conversation" | "workspace"; id: string; x: number; y: number; trigger: HTMLElement | null } | null>(null);
  const menuWorkspace = convMenu?.target === "workspace" ? workspaces.find(({ id }) => id === convMenu.id) : undefined;
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const convMenuRef = useRef<HTMLDivElement>(null);
  const renameCancelRef = useRef(false);
  const threadRef = useRef<HTMLDivElement>(null);
  /** 消息流的实际内容高度：图片异步加载时消息条数不变，只能靠它感知「版面又长高了」 */
  const threadInnerRef = useRef<HTMLDivElement>(null);

  /**
   * 大脑候选：所有启用的对话渠道 × 它们的模型。
   *
   * 末尾补上「当前这一条」——渠道被停用或改了模型列表之后，它已经不在候选里了，
   * 但选择器上必须还显示得出来，否则用户看到一个空白按钮，不知道自己在用什么。
   */
  const brainOptions = useMemo<ModelOption[]>(() => {
    const options = brains.flatMap((channel) => channel.models.map((model) => ({
      value: `${channel.id}::${model}`, model, channelName: channel.name,
    })));
    if (!view) return options;
    const currentValue = `${view.brainChannelId}::${view.brainModel}`;
    if (options.some((item) => item.value === currentValue)) return options;
    return [...options, { value: currentValue, model: `${view.brainModel}（不可用）`, channelName: "当前设置" }];
  }, [brains, view?.brainChannelId, view?.brainModel]);

  // 对话完成但窗口在后台时，闪任务栏并挂一个「1」角标；用户回到窗口后清掉
  const previousStatusRef = useRef(status);
  useEffect(() => {
    const previous = previousStatusRef.current;
    previousStatusRef.current = status;
    if ((previous === "running" || previous === "waiting_task") && status === "idle") {
      void notifyCompletion();
    }
  }, [status]);
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
      unlisten = await getCurrentWindow().onFocusChanged(({ payload }) => {
        if (payload) void clearCompletionBadge();
      });
    }).catch(() => undefined);
    return () => unlisten?.();
  }, []);

  const running = status === "running";
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  /**
   * 最后一条「用户/助手」消息的 id。
   *
   * 只有它可能是「还没被回答的问题」——用它来判断 ask 的选项按钮该不该出现。
   * 系统提示（自动续跑停下之类）不算回答，所以要跳过。
   */
  const lastAnswerableId = useMemo(() => {
    const messages = view?.messages ?? [];
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]!;
      if (message.role === "user" || message.role === "assistant") return message.id;
    }
    return null;
  }, [view?.messages]);

  /** 侧栏搜索：标题和最后一条消息都算，记得住哪句就搜得到 */
  const filteredList = useMemo(() => {
    const query = sidebarFilter.trim().toLowerCase();
    if (!query) return list;
    return list.filter((item) => `${item.title} ${item.lastMessage}`.toLowerCase().includes(query));
  }, [list, sidebarFilter]);

  /**
   * `onToast` 是 App 里现写的箭头函数，**每次 App 渲染都是新的函数身份**。
   * 直接让它进下面那些 `useCallback` 的依赖数组，会让 SSE 那个 effect 每渲染一次就
   * 断线重连一次（重连又会触发 onOpen 的全量拉取），变成一场请求风暴。
   * 用 ref 固定住调用目标，对外只暴露一个身份稳定的 `toast`。
   */
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  /**
   * 模型面板是个原生 `<details>`：点外面它不会自己收（浏览器不管这个）。
   * 用户遇到的就是「这个页面打开后点其他地方关不掉」。这里的处理是**直接改 DOM 的 open**，
   * 不引入一份受控状态——面板里还有两个 select 和长列表，没必要为开关多绕一圈 state。
   */
  const capsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOnOutside = (event: MouseEvent) => {
      const node = capsRef.current;
      if (!node?.open) return;
      if (event.target instanceof Node && node.contains(event.target)) return;
      node.open = false;
    };
    document.addEventListener("mousedown", closeOnOutside);
    return () => document.removeEventListener("mousedown", closeOnOutside);
  }, []);
  const toast = useCallback((kind: "ok" | "error", text: string, action?: Toast["action"]) => onToastRef.current(kind, text, action), []);

  // ── 数据加载 ───────────────────────────────────────────────────────────────

  const toastError = useCallback((error: unknown) => {
    toast("error", error instanceof Error ? error.message : "出错了");
  }, [toast]);

  const reloadList = useCallback(async () => {
    try {
      const next = await api.conversations();
      setList(next);
      return next;
    } catch (error) {
      toastError(error);
      return [];
    }
  }, [toastError]);

  /**
   * 「最后发出的写/读赢」的序号。
   *
   * 之前只有「切走了就别写回」这一道保护，挡不住**同一会话**里乱序的两份快照：
   * 用户点一下「原话直发」（PATCH），正好撞上 SSE 的 done 触发的那次 GET——
   * 那次 GET 是在 PATCH 落库**之前**发出的，拿回来的是旧值，却后到、于是把开关又摁了回去。
   * 用户的感受就是「这个开关有时候切换不生效」。
   *
   * 每次发起写或读都领一个号，回来时号不是最新的就丢掉。
   */
  const viewSeq = useRef(0);

  const reloadView = useCallback(async (id: string) => {
    const seq = ++viewSeq.current;
    try {
      const next = await api.conversation(id, Number.MAX_SAFE_INTEGER);
      // 期间用户可能已经切走了，别把旧会话的内容写回来
      if (activeIdRef.current !== id) return;
      // 有更新的读/写发出去了，这份是旧快照
      if (seq !== viewSeq.current) return;
      setView(current => {
        const first = next.messages[0]?.seq;
        if (current?.id !== id || !next.hasEarlierMessages || !first || !current.messages.some(m => m.seq === first)) return next;
        const earlier = current.messages.filter(m => m.seq < first);
        return { ...next, messages: [...earlier, ...next.messages], hasEarlierMessages: current.hasEarlierMessages };
      });
      setStatus(next.running ? "running" : next.status);
    } catch (error) {
      // 这个会话没了（在别处删掉、或者本窗口刚删）：把指针放掉。
      // 否则已死的 id 会一直被 SSE 重连和 onOpen 拉取，用户反复看到「会话不存在」
      if (error instanceof ApiError && error.status === 404) {
        if (activeIdRef.current === id) {
          try { localStorage.removeItem(STORAGE_KEY); } catch { /* 存储不可用时仅清理内存状态 */ }
          setActiveId(null);
          void reloadList();
        }
        return;
      }
      toastError(error);
    }
  }, [toastError, reloadList]);

  // 首次进入：列出会话和可用能力，恢复上次打开的那一个
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [conversations, caps, settings] = await Promise.all([
        reloadList(),
        api.capabilities().catch(() => ({ manifest: "", aliases: [] })),
        api.settings().catch(() => null),
      ]);
      if (cancelled) return;
      setCapabilities(caps.aliases);
      if (settings) setDefaults({
        image: settings.defaultImageAlias,
        video: settings.defaultVideoAlias,
        music: settings.defaultMusicAlias,
        speech: settings.defaultSpeechAlias,
      });
      let remembered = "";
      try { remembered = localStorage.getItem(STORAGE_KEY) ?? ""; } catch { /* 保留可用的列表 */ }
      const pick = conversations.find((item) => item.id === remembered) ?? conversations[0];
      // 记着的那个已经没了（多半是在别处删的），顺手把指针抹掉；
      // 否则它会一直躺在 localStorage 里，下次启动还要再白找一遍
      if (pick) setActiveId(pick.id);
      else if (remembered) { try { localStorage.removeItem(STORAGE_KEY); } catch { /* 忽略 */ } }
    })();
    return () => { cancelled = true; };
  }, [reloadList]);

  // 右键菜单：点外面、按 Esc、滚动或窗口尺寸变化都收起
  useEffect(() => {
    if (!convMenu) return;
    convMenuRef.current?.querySelector("button")?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!convMenuRef.current?.contains(event.target) && !convMenu.trigger?.contains(event.target)) setConvMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      convMenu.trigger?.focus({ preventScroll: true });
      setConvMenu(null);
    };
    const close = () => setConvMenu(null);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [convMenu]);
  useEffect(() => { if (!active || !sidebarVisible) setConvMenu(null); }, [active, sidebarVisible]);

  useEffect(() => {
    if (!activeId) return;
    try { localStorage.setItem(STORAGE_KEY, activeId); } catch { /* 不影响打开会话 */ }
  }, [activeId]);

  const { reasoning, thinking, completedThinking, draft, plainStream, compressing, progress, clearOutput, setDraft, setCompressing } = useConversationStream({
    activeId, activeIdRef, setView, setStatus, reloadView, reloadList, toast,
  });

  /**
   * 滚动跟随。
   *
   * 「强制到底」的标记用会话 id 表示，**不自动清除**：内容是一路异步到的
   * （先来消息、再来缩略图），提前清掉就会停在半路——这正是以前「切会话有时
   * 不滚到最新」的原因（新会话比旧会话长时，旧位置不算贴近底部）。
   * 现在只有三种情况会松开：换会话、发送新指令（重新锁上）、用户自己往上翻。
   * 同一会话里的新消息仍然只在贴近底部时跟随，用户正翻历史时不打扰。
   */
  const forcedScrollConversation = useRef<string | null>(null);
  const previousThreadScrollTop = useRef(0);
  const reviewingHistory = useRef(false);
  useEffect(() => {
    forcedScrollConversation.current = activeId;
    reviewingHistory.current = false;
  }, [activeId]);

  useEffect(() => {
    if (!active) return;
    const node = threadRef.current;
    if (!node) return;
    const forced = Boolean(activeId) && forcedScrollConversation.current === activeId;
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 160;
    if (!reviewingHistory.current && (forced || nearBottom)) node.scrollTop = node.scrollHeight;
    // 依赖里带 view.id：切会话时旧视图还在，等新视图真正挂上要再滚一次
  }, [active, activeId, view?.id, view?.messages.length, draft, reasoning, status]);

  /**
   * 图片 / 缩略图加载完会让内容变高，但消息数组没变。
   * 观察内层内容的高度，强制模式下每次都重新贴到底——否则切进一个带图的会话，
   * 图出来之后人又会被留在半空。
   */
  useEffect(() => {
    if (!active) return;
    const node = threadRef.current;
    const inner = threadInnerRef.current;
    if (!node || !inner) return;
    const observer = new ResizeObserver(() => {
      if (forcedScrollConversation.current === activeId) node.scrollTop = node.scrollHeight;
    });
    observer.observe(inner);
    return () => observer.disconnect();
    // view.id 要进依赖：首次进来时 view 还是 null，内层节点根本不存在；
    // 只盯 activeId 的话观察器永远挂不上去
  }, [active, activeId, view?.id]);

  /** 用户主动往回翻 = 不再跟着最新消息走（往下滚不解除，只有向上才解除） */
  const touchY = useRef(0);
  const loadingEarlier = useRef(false);
  const scrollAnchor = useRef<{ id: string; height: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const anchor = scrollAnchor.current;
    scrollAnchor.current = null;
    const node = threadRef.current;
    if (node && anchor && anchor.id === view?.id) {
      node.scrollTop = anchor.top + node.scrollHeight - anchor.height;
    }
  }, [view?.id, view?.messages[0]?.id]);

  async function loadEarlier() {
    const before = view?.messages[0]?.seq;
    if (!view?.hasEarlierMessages || !before || loadingEarlier.current) return;
    loadingEarlier.current = true;
    try {
      const page = await api.conversation(view.id, before);
      const node = threadRef.current;
      if (!node || activeIdRef.current !== view.id || viewRef.current?.messages[0]?.seq !== before) return;
      onNavigateTurn();
      scrollAnchor.current = { id: view.id, height: node.scrollHeight, top: node.scrollTop };
      setView(current => current?.id === view.id && current.messages[0]?.seq === before
        ? { ...current, messages: [...page.messages, ...current.messages], hasEarlierMessages: page.hasEarlierMessages }
        : current);
    } catch (error) { toastError(error); }
    finally { loadingEarlier.current = false; }
  }

  function onThreadScroll(event: React.UIEvent<HTMLDivElement>) {
    if (!active) return;
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
    if (scrollTop < 100 && scrollTop < previousThreadScrollTop.current) void loadEarlier();
    if (scrollTop < previousThreadScrollTop.current && scrollHeight - scrollTop - clientHeight >= 160) {
      forcedScrollConversation.current = null;
    }
    if (scrollHeight - scrollTop - clientHeight <= 2) reviewingHistory.current = false;
    previousThreadScrollTop.current = scrollTop;
  }

  function onNavigateTurn() {
    forcedScrollConversation.current = null;
    reviewingHistory.current = true;
  }
  function onThreadWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (event.deltaY < 0) forcedScrollConversation.current = null;
  }
  function onThreadTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    touchY.current = event.touches[0]?.clientY ?? 0;
  }
  function onThreadTouchMove(event: React.TouchEvent<HTMLDivElement>) {
    const y = event.touches[0]?.clientY ?? touchY.current;
    // 手指往下划（clientY 变大）= 在看更早的消息
    if (y > touchY.current + 4) forcedScrollConversation.current = null;
  }

  // ── 操作 ───────────────────────────────────────────────────────────────────

  async function createConversation(location?: { workspaceId: string } | { projectId: string }) {
    if (!brains.length) { onToast("error", "先在「模型配置」里加一个对话模型，助手才有大脑"); return; }
    try {
      const created = await api.createConversation({ toolScope: "all", ...location });
      await reloadList();
      setActiveId(created.id);
    } catch (error) {
      toastError(error);
    }
  }

  async function saveProject(name: string) {
    const updated = editProject === "create" || !editProject ? await api.createProject(name)
      : await api.updateProject(editProject.id, { name });
    setProjects(current => {
      const existing = current.some(project => project.id === updated.id);
      return existing ? current.map(project => project.id === updated.id ? { ...project, ...updated } : project)
        : [{ ...updated, boards: [] }, ...current];
    });
    void refreshProjects().catch(() => undefined);
  }

  async function archiveProject(project: LocalProjectWithBoards) {
    try {
      const updated = await api.updateProject(project.id, { archived: !project.archivedAt });
      setProjects(current => current.map(item => item.id === updated.id ? { ...item, ...updated } : item));
      void refreshProjects().catch(() => undefined);
    } catch (error) { toastError(error); }
  }

  async function createProjectBoard(projectId: string) {
    try {
      const board = await api.createBoard({ projectId });
      setProjects(current => current.map(project => project.id === projectId
        ? { ...project, boards: [{ id: board.id, title: board.title }, ...project.boards] } : project));
      onOpenBoard?.(board.id);
    } catch (error) { toastError(error); }
  }

  async function addWorkspace() {
    if (addingWorkspace) return;
    setAddingWorkspace(true);
    try {
      const directory = await api.pickDirectory("选择本地工作区");
      if (!directory) return;
      const workspace = await api.addLocalWorkspace(directory);
      setWorkspaces(current => [workspace, ...current.filter(({ id }) => id !== workspace.id)]);
      const existing = list.find(({ workspaceId }) => workspaceId === workspace.id);
      if (existing) setActiveId(existing.id);
      else if (brains.length) await createConversation({ workspaceId: workspace.id });
    } catch (error) { toastError(error); }
    finally { setAddingWorkspace(false); }
  }

  async function removeWorkspace(workspace: LocalWorkspace) {
    if (!window.confirm(`移除工作区「${workspace.name}」？相关对话会移回「最近」，本地文件会保留。`)) return;
    try {
      await api.removeLocalWorkspace(workspace.id);
      setWorkspaces(current => current.filter(({ id }) => id !== workspace.id));
      await reloadList();
      if (activeIdRef.current) await reloadView(activeIdRef.current);
    } catch (error) { toastError(error); }
  }

  async function send(text: string, assetRefs: string[] = [], videoFrames?: ChatVideoFrames, staged: Asset[] | null = null) {
    if (!activeId) return;
    // 画布是「这一轮要带的图」：连同拖进来的产物一起写进这条消息，
    // 这样发完清空画布也不会影响助手这一轮看到的图。
    const plain = usesPlainChat(viewRef.current);
    const refs = [...new Set([...(plain || staged ? [] : viewRef.current?.canvasAssetIds ?? []), ...assetRefs])];
    // 发了新指令就盯住最新：即使用户之前翻在历史里，也要把这一轮的开头和结果带到他眼前
    reviewingHistory.current = false;
    forcedScrollConversation.current = activeId;
    clearOutput();
    try {
      await api.sendMessage(activeId, text, refs, videoFrames, staged?.map(({ id }) => id));
      if (activeIdRef.current !== activeId) return false;
      if (staged?.length) setView((current) => {
        if (!current) return current;
        const known = new Set(current.mediaAssets.map(({ asset }) => asset.id));
        const added = staged.filter(({ id }) => !known.has(id)).map((asset) => ({ asset, round: 0, prompt: "", source: "library" as const }));
        return { ...current, mediaAssets: [...current.mediaAssets, ...added],
          sessionImages: [...current.sessionImages, ...added.filter(({ asset }) => asset.mimeType.startsWith("image/"))] };
      });
      setStatus("running");
      if ((refs.length || staged) && !plain) writeCanvas([]);
      return true;
    } catch (error) {
      toastError(error);
      setDraft("");
      return false;
    }
  }

  async function interrupt() {
    if (!activeId) return;
    try { await api.interruptConversation(activeId); } catch (error) { toastError(error); }
  }

  async function patch(patchBody: Parameters<typeof api.updateConversation>[1]) {
    if (!activeId) return false;
    // 先领号：这一下写出去之后，在途的旧 GET 就作废了（见 viewSeq 的注释）
    const seq = ++viewSeq.current;
    try {
      const next = await api.updateConversation(activeId, patchBody);
      if (seq !== viewSeq.current || activeIdRef.current !== activeId) return false;
      setView(next);
      return true;
    } catch (error) {
      toastError(error);
      return false;
    }
  }

  async function changeToolScope(scope: ChatToolScope) {
    setChangingScope(true);
    try {
      if (!await patch({ toolScope: scope })) return;
      if (!unified) setChatAssetIds([]);
      if (scope !== "all") setChatVideoFrames(null);
    } finally { setChangingScope(false); }
  }

  async function toggleWeb() {
    if (!view || changingWeb) return;
    setChangingWeb(true);
    try { await patch({ webEnabled: !view.webEnabled }); }
    finally { setChangingWeb(false); }
  }

  /**
   * 画布的写路径。**故意不走 `patch()`**，两个原因：
   *
   * 1. `patch()` 会把服务端返回的整份 view 回灌 `setView`。连点时两个请求的返回顺序不保证，
   *    先发后到的那份会把后一次的落点覆盖回去——画布只有一个写者、服务端也不做额外加工，
   *    乐观值就是最终值，不需要回灌。
   * 2. 单击「加入/移出画布」和双击「看大图」是同一个按钮：原生双击前必先发两次 click，
   *    不防抖就会发出两次 PATCH，第二次基于**旧**的 ids 算，把用户刚加的又减掉。
   */
  const canvasPatchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function writeCanvas(ids: string[]) {
    setView((current) => (current ? { ...current, canvasAssetIds: ids } : current));
    if (!activeId) return;
    if (canvasPatchTimer.current) clearTimeout(canvasPatchTimer.current);
    const target = activeId;
    canvasPatchTimer.current = setTimeout(() => {
      canvasPatchTimer.current = null;
      void api.updateConversation(target, { canvasAssetIds: ids }).catch((error) => {
        toastError(error);
        // 服务端没落上，乐观值就是错的——拉回真相，别让用户对着一个假的画布继续说话
        void reloadView(target);
      });
    }, CANVAS_PATCH_DEBOUNCE_MS);
  }

  function toggleChatAsset(assetId: string) {
    if (libraryAttachments) {
      if (libraryAttachments.some(({ id }) => id === assetId)) {
        setLibraryAttachments((current) => current?.filter(({ id }) => id !== assetId) ?? null);
        clearFrameFor(assetId);
        return;
      }
      const asset = viewRef.current?.mediaAssets.find(({ asset }) => asset.id === assetId)?.asset;
      if (!asset?.mimeType.startsWith("image/")) return;
      const limit = plainChat ? attachmentLimit : MAX_CANVAS_IMAGES;
      if (libraryAttachments.filter(({ mimeType }) => mimeType.startsWith("image/")).length >= limit) {
        toast("error", `一次最多 ${limit} 张图片`);
        return;
      }
      setLibraryAttachments((current) => current ? [...current, asset] : [asset]);
      return;
    }
    if (!chatAssetIds.includes(assetId) && chatAssetIds.length >= attachmentLimit) {
      toast("error", `一次最多 ${attachmentLimit} 张图片`);
      return;
    }
    setChatAssetIds((current) => current.includes(assetId) ? current.filter((id) => id !== assetId) : current.length >= attachmentLimit ? current : [...current, assetId]);
    if (chatAssetIds.includes(assetId)) clearFrameFor(assetId);
  }

  function clearFrameFor(assetId: string) {
    setChatVideoFrames(current => current?.firstAssetId === assetId ? null
      : current?.lastAssetId === assetId ? { firstAssetId: current.firstAssetId } : current);
  }

  /**
   * 素材库右键删除：服务端会一并清理任务、文件以及消息 / 画布 / 分镜引用，
   * 返回整份会话视图，这里直接回灌即可。
   */
  async function deleteSessionAsset(assetId: string) {
    const id = activeId;
    if (!id) return;
    const linked = viewRef.current?.mediaAssets.find(({ asset }) => asset.id === assetId)?.source === "library";
    try {
      const next = await api.deleteConversationAsset(id, assetId);
      if (activeIdRef.current !== id) return;
      setView(next);
      setChatAssetIds((current) => current.filter((id) => id !== assetId));
      setLibraryAttachments((current) => current?.filter(({ id }) => id !== assetId) ?? null);
      clearFrameFor(assetId);
      setPreview((current) => current === assetId ? null : current);
      toast("ok", linked ? "已移出会话" : "已删除素材");
    } catch (error) {
      toastError(error);
      throw error;
    }
  }

  function applyLibrarySelection(assets: Asset[]) {
    const ids = new Set(assets.map(({ id }) => id));
    setLibraryAttachments(assets);
    setChatVideoFrames((frames) => {
      if (!frames || !ids.has(frames.firstAssetId)) return null;
      return frames.lastAssetId && !ids.has(frames.lastAssetId) ? { firstAssetId: frames.firstAssetId } : frames;
    });
  }

  function moveStagedFrame(assetId: string, index: number) {
    setLibraryAttachments((current) => {
      if (!current) return current;
      const images = current.filter((asset) => asset.mimeType.startsWith("image/"));
      const target = images.find(({ id }) => id === assetId);
      if (!target) return current;
      const ordered = images.filter(({ id }) => id !== assetId);
      ordered.splice(index, 0, target);
      return [...ordered, ...current.filter((asset) => !asset.mimeType.startsWith("image/"))];
    });
  }

  async function uploadLibraryFiles(files: File[]) {
    const id = activeId;
    if (!id || uploading) return;
    const images = files.filter(isImageFile);
    const media = files.filter((file) => !isImageFile(file) && chatMediaMime(file));
    if (images.length + media.length !== files.length) throw new Error("请上传 PNG、JPEG、WebP 图片或支持的音视频文件");
    if (images.length > attachmentLimit) throw new Error(`一次最多上传 ${attachmentLimit} 张图片`);
    if (media.length > MAX_CHAT_MEDIA_FILES) throw new Error(`一次最多上传 ${MAX_CHAT_MEDIA_FILES} 个音视频文件`);
    const oversized = files.find((file) => file.size > (isImageFile(file) ? MAX_REFERENCE_IMAGE_BYTES : MAX_CHAT_MEDIA_BYTES));
    if (oversized) throw new Error(`${oversized.name} 超过 ${isImageFile(oversized) ? MAX_REFERENCE_IMAGE_BYTES / 1024 / 1024 : MAX_CHAT_MEDIA_MB} MB`);
    setUploading(true);
    let uploaded = 0;
    try {
      if (images.length) {
        const next = await api.uploadConversationImages(id, images, true);
        uploaded += images.length;
        if (activeIdRef.current !== id) return;
        setView(next);
      }
      if (media.length) {
        const next = await api.uploadConversationMedia(id, media);
        uploaded += media.length;
        if (activeIdRef.current !== id) return;
        setView(next);
      }
      toast("ok", `已上传 ${uploaded} 项素材`);
    } catch (error) {
      if (uploaded) throw new Error(`已上传 ${uploaded} 项，剩余文件上传失败：${error instanceof Error ? error.message : "请重试"}`);
      throw error;
    } finally {
      setUploading(false);
      if (uploaded) void reloadList();
    }
  }

  /** 设为首帧：移到画布第 1 位；不在画布里就加进来 */
  function setCanvasFirst(assetId: string) {
    if (libraryAttachments) { moveStagedFrame(assetId, 0); return; }
    if (!view) return;
    const ids = view.canvasAssetIds.filter((id) => id !== assetId);
    const next = [assetId, ...ids].slice(0, MAX_CANVAS_IMAGES);
    if (next.length < ids.length + 1) toast("error", `画布最多 ${MAX_CANVAS_IMAGES} 张，最后一张被移出了`);
    writeCanvas(next);
    toast("ok", "已设为首帧");
  }

  /** 设为尾帧：放到画布第 2 位；画布为空时先把它加进来 */
  function setCanvasLast(assetId: string) {
    if (libraryAttachments) { moveStagedFrame(assetId, 1); return; }
    if (!view) return;
    const current = view.canvasAssetIds;
    if (!current.length) {
      writeCanvas([assetId]);
      toast("ok", "已加入画布；再选一张设为首帧");
      return;
    }
    if (current.length === 1 && current[0] === assetId) {
      toast("error", "这已经是唯一一张，先再选一张首帧");
      return;
    }
    const without = current.filter((id) => id !== assetId);
    const next = [without[0]!, assetId, ...without.slice(1)].slice(0, MAX_CANVAS_IMAGES);
    writeCanvas(next);
    toast("ok", "已设为尾帧");
  }

  function addCanvasBatch(assetIds: string[]) {
    if (!view || !assetIds.length) return;
    const current = view.canvasAssetIds;
    const additions = assetIds.filter((id) => !current.includes(id));
    const room = Math.max(0, MAX_CANVAS_IMAGES - current.length);
    if (!additions.length) return;
    writeCanvas([...current, ...additions.slice(0, room)]);
    if (additions.length > room) toast("error", `画布最多 ${MAX_CANVAS_IMAGES} 张，多的没有加入`);
  }

  function removeCanvasBatch(assetIds: string[]) {
    if (!view || !assetIds.length) return;
    const remove = new Set(assetIds);
    writeCanvas(view.canvasAssetIds.filter((id) => !remove.has(id)));
  }

  /**
   * 往会话里传图（需求.md 问题 4）。
   *
   * 服务端把新图顺手设成了当前画布并返回整份视图，所以这里直接就位——
   * 用户传完马上就能说「把这张图的手改成握着咖啡杯」，中间不用再点一次「设为当前」。
   */
  /**
   * 把图上传进会话（上传成功即成为当前画布）。
   *
   * 返回是否成功：发送那条路上要看它决定「图没传上去，这句话还要不要发」——
   * 图传失败还把话发出去，助手会对着上一张图改，用户看到的结果和说的完全不是一件事。
   */
  async function uploadImages(files: File[]): Promise<string[] | null> {
    if (!activeId || !files.length || uploading) return null;
    // 先在本地挡住明显不合规的：让用户当场知道哪里不对，比发出去等一个 400 强
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (!images.length) { toast("error", "只支持 PNG、JPEG 或 WebP 图片"); return null; }
    const limit = conversationImageAttachmentLimit(viewRef.current);
    if (images.length > limit) { toast("error", `一次最多上传 ${limit} 张`); return null; }
    const oversized = images.find((file) => file.size > MAX_REFERENCE_IMAGE_BYTES);
    if (oversized) { toast("error", `${oversized.name} 超过 20 MB`); return null; }

    setUploading(true);
    try {
      const next = await api.uploadConversationImages(activeId, images);
      setView(next);
      await reloadList();
      toast("ok", usesPlainChat(viewRef.current) ? `已上传 ${images.length} 张图片` : images.length > 1 ? `已上传 ${images.length} 张，已放入画布` : "已上传，已放入画布");
      // 返回新上传的产物 id：发送时要把它们一起写进这条消息
      return next.uploadedAssetIds ?? next.canvasAssetIds;
    } catch (error) {
      toastError(error);
      return null;
    } finally {
      setUploading(false);
    }
  }

  /**
   * 把脚本文档读成文本再上传。
   *
   * 读文件是异步的，所以这里单独占一个 `uploading` 窗口：发送按钮转圈，
   * 用户在读完之前不能再塞附件。任何一篇读失败都不发那句话——
   * 否则助手会以为「拆一下」指的是上一篇文档。
   */
  async function uploadDocuments(files: File[]): Promise<boolean> {
    if (!activeId || !files.length) return false;
    setUploading(true);
    try {
      const documents: Array<{ name: string; content: string }> = [];
      let total = 0;
      for (const file of files) {
        if (BINARY_DOCUMENT_ATTACHMENT.test(file.name)) continue;
        const content = (await file.text()).replace(/^﻿/, "").replace(/\0/g, "");
        if (!content.trim()) {
          toast("error", `${file.name} 是空的`);
          return false;
        }
        if (content.length > MAX_SCRIPT_CHARS) {
          toast("error", `${file.name} 超过 ${MAX_SCRIPT_CHARS.toLocaleString()} 字，请拆分后再传`);
          return false;
        }
        total += content.length;
        if (total > MAX_SCRIPT_TOTAL_CHARS) {
          toast("error", `脚本文档合计最多 ${MAX_SCRIPT_TOTAL_CHARS.toLocaleString()} 字，请拆分后再传`);
          return false;
        }
        documents.push({ name: file.name, content });
      }
      if (documents.length) setView(await api.uploadConversationDocuments(activeId, documents));
      for (const file of files.filter(item => BINARY_DOCUMENT_ATTACHMENT.test(item.name))) {
        setView(await (OFFICE_ATTACHMENT.test(file.name) ? api.uploadOfficeDocument(activeId, file) : api.uploadMindDocument(activeId, file)));
      }
      await reloadList();
      toast("ok", `已上传 ${files.length} 个文档`);
      return true;
    } catch (error) {
      toastError(error);
      return false;
    } finally {
      setUploading(false);
    }
  }

  /**
   * 立刻落画布（不走 250ms 防抖）。
   *
   * 平时连点是靠防抖合并的，但发送这一下必须**落定之后**才发消息：
   * 防抖还没触发就发出去，助手读到的还是旧画布——用户拖进来的图等于白拖。
   */
  async function flushCanvas(ids: string[]) {
    if (!activeId) return;
    if (canvasPatchTimer.current) { clearTimeout(canvasPatchTimer.current); canvasPatchTimer.current = null; }
    setView((current) => (current ? { ...current, canvasAssetIds: ids } : current));
    try {
      await api.updateConversation(activeId, { canvasAssetIds: ids });
    } catch (error) {
      toastError(error);
      await reloadView(activeId);
    }
  }

  /**
   * 发送：先把输入框里挂着的图交出去，再把这句发出去。
   *
   * 顺序不能反——图要在这句话之前成为当前画布，助手这一轮才看得见它。
   * 本地文件上传失败就不发，用户重新挑一张即可，别让助手对着上一张改；
   * 拖进来的既有产物不用上传，并进画布就行。
   */
  async function sendWithFiles(text: string, files: File[], assetIds: string[]) {
    const conversationId = activeId;
    if (!conversationId) return;
    const images = files.filter(isImageFile);
    const media = files.filter(file => !isImageFile(file) && !isScriptDocument(file) && Boolean(chatMediaMime(file)));
    const documents = files.filter(isScriptDocument);
    const plain = usesPlainChat(viewRef.current);
    const staged = libraryAttachments;
    const previousCanvas = viewRef.current?.canvasAssetIds ?? [];
    const selectedForChat = [...new Set([...chatAssetIds, ...assetIds])];
    const limit = conversationImageAttachmentLimit(viewRef.current);
    const existingRefs = staged ? [...new Set([...staged.filter(({ mimeType }) => mimeType.startsWith("image/")).map(({ id }) => id), ...assetIds])]
      : plain ? selectedForChat : [...new Set([...(images.length ? [] : previousCanvas), ...assetIds])];
    if (existingRefs.length + images.length > limit) {
      toast("error", `一次最多 ${limit} 张图片`);
      return;
    }
    if (media.length + (staged?.filter(({ mimeType }) => !mimeType.startsWith("image/")).length ?? 0) > MAX_CHAT_MEDIA_FILES) {
      toast("error", `一次最多 ${MAX_CHAT_MEDIA_FILES} 个音视频附件`);
      return;
    }
    const uploadedIds = images.length ? await uploadImages(images) : [];
    if (uploadedIds === null) return;
    if (plain && images.length && viewRef.current?.toolScope == null && !viewRef.current?.nativeImagePilot) await flushCanvas(previousCanvas);
    if (documents.length && !(await uploadDocuments(documents))) return;
    if (media.length) {
      setUploading(true);
      try {
        const next = await api.uploadConversationMedia(conversationId, media);
        if (activeIdRef.current !== conversationId) {
          void reloadList();
          return;
        }
        reviewingHistory.current = false;
        forcedScrollConversation.current = conversationId;
        setView(next);
        void reloadList();
      } catch (error) {
        toastError(error);
        return;
      } finally {
        setUploading(false);
      }
    }
    if (!text || activeIdRef.current !== conversationId) return;
    if (plain || staged) {
      if (await send(text, [...new Set([...uploadedIds, ...existingRefs])], viewRef.current?.toolScope === "all" ? chatVideoFrames ?? undefined : undefined, staged)) {
        setChatAssetIds([]);
        setLibraryAttachments(null);
        setChatVideoFrames(null);
      }
      return;
    }
    // 本地新传的、拖进来的既有产物、画布里已经挑好的，合并成「这一轮要带的图」
    const merged = [...new Set([...uploadedIds, ...existingRefs])];
    if (merged.length) await flushCanvas(merged);
    // 引用的是哪几张也记在这句话上：画布条默认收着，只留文字的话回头根本看不出指的是哪张
    await send(text, merged);
  }

  function requestConversationDeletion(id: string) {
    setConvMenu(null);
    const item = list.find((conversation) => conversation.id === id);
    if (item) setDeleteTarget({ id, title: item.title || DEFAULT_CONVERSATION_TITLE });
  }

  async function removeConversation(id: string) {
    await api.deleteConversation(id);
    setList((current) => current.filter((item) => item.id !== id));
    const next = await reloadList();
    setActiveId((current) => current === id ? next[0]?.id ?? null : current);
    toast("ok", "已移到最近删除", { label: "撤销", run: () => { void restoreConversation(id).catch(toastError); } });
  }

  async function restoreConversation(id: string) {
    await api.restoreConversation(id);
    await reloadList();
    setActiveId(id);
    toast("ok", "已恢复会话");
  }

  function openSidebarMenu(event: React.MouseEvent<HTMLElement>, id: string, target: "conversation" | "workspace") {
    event.preventDefault();
    event.stopPropagation();
    const width = 170;
    const height = target === "workspace" ? 108 : 76;
    const rect = event.currentTarget.getBoundingClientRect();
    const atButton = event.type === "click";
    const trigger = atButton ? event.currentTarget : event.currentTarget.querySelector<HTMLElement>("[data-sidebar-menu-trigger]");
    if (atButton && convMenu?.id === id && convMenu.target === target) {
      setConvMenu(null);
      return;
    }
    const below = window.innerHeight - rect.bottom >= height + 10;
    setConvMenu({
      id, target, trigger,
      x: Math.max(8, Math.min(atButton ? rect.right - width : event.clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(atButton ? (below ? rect.bottom + 4 : rect.top - height - 4) : event.clientY, window.innerHeight - height - 8)),
    });
  }

  function beginRenameConversation(id: string) {
    const item = list.find((conversation) => conversation.id === id);
    if (!item) return;
    renameCancelRef.current = false;
    setRenameDraft(item.title || "");
    setRenamingId(id);
    setConvMenu(null);
  }

  /**
   * 改完立即写本地状态，再发 PATCH。
   * 不等服务端返回再刷列表——用户点完回车就该看到新名字，而不是等一次往返。
   */
  async function commitRenameConversation(id: string) {
    const title = renameDraft.trim() || DEFAULT_CONVERSATION_TITLE;
    setRenamingId(null);
    const current = list.find((conversation) => conversation.id === id);
    if (!current || current.title === title) return;
    setList((items) => items.map((item) => item.id === id ? { ...item, title } : item));
    setView((value) => value && value.id === id ? { ...value, title } : value);
    try {
      const next = await api.updateConversation(id, { title });
      // 服务端可能做了 trim/兜底，用它的最终值校正一次；不整份回灌 view
      if (next.title && next.title !== title) {
        setList((items) => items.map((item) => item.id === id ? { ...item, title: next.title } : item));
        setView((value) => value && value.id === id ? { ...value, title: next.title } : value);
      }
    } catch (error) {
      toastError(error);
      void reloadList();
      if (id === activeId) void reloadView(id);
    }
  }

  /** 确认卡片：改过的参数跟着这次确认一起提交，服务端才会用上新值 */
  async function resolveConfirm(messageId: string, decision: "approve" | "reject", args?: Partial<GenerateVideoArgs>) {
    if (!activeId) return;
    setBusy(true);
    try {
      await api.confirmMessage(activeId, messageId, decision, args as Record<string, unknown> | undefined);
      if (decision === "approve") setStatus("running");
    } catch (error) {
      toastError(error);
      void reloadView(activeId);
    } finally {
      setBusy(false);
    }
  }

  const latestPresentationResult = view?.messages.filter(message => message.role === "tool" && message.toolName === "doc_convert").at(-1);
  const rows = useMemo(() => buildRows(view?.messages ?? []), [view?.messages]);
  const home = Boolean(view && !rows.length && !draft && !reasoning && status === "idle");
  const queue = useTurnQueue(activeId ?? "", Boolean(active && activeId && view?.id === activeId && status === "idle" && !compressing && !uploading && !busy),
    () => activeId ? reloadView(activeId) : undefined);
  const turns = useMemo(() => {
    const entries: ConversationTurn[] = [];
    for (const row of rows) {
      const { id, content, documents, assetId, assetRefs } = row.message;
      if (row.kind === "user") {
        const text = content?.trim().replace(/\s+/g, " ") || documents[0]?.name || (assetId || assetRefs.length ? "附件消息" : "用户消息");
        entries.push({ id, text: text.length > 140 ? text.slice(0, 140) + "…" : text });
      } else if (row.kind === "assistant") {
        const turn = entries.at(-1);
        if (!turn || turn.reply || !content?.trim()) continue;
        const excerpt = content.trim().slice(0, 220).replace(/\s+/g, " ");
        turn.reply = excerpt.length > 170 ? excerpt.slice(0, 170) + "…" : excerpt;
      }
    }
    return entries;
  }, [rows]);
  const hasStream = Boolean(reasoning || draft);
  /** 本会话出现过的全部图片（仓库，时间序）——下区渲染它 */
  const sessionImages = view?.sessionImages ?? [];
  const mediaAssets = view?.mediaAssets ?? [];
  /**
   * 画布那一组（参与下一步），`[0]` 是第 1 张——上区渲染它。
   *
   * **从 `canvasAssetIds` 现算，不直接用服务端发来的 `canvasImages`。** 点选是乐观更新的
   * （`writeCanvas` 先改本地、250ms 后再发 PATCH），而 PATCH 的响应刻意不回灌 view——连点时
   * 两个请求的返回顺序不保证，回灌会把后一次的落点覆盖回去。渲染跟着 `canvasAssetIds` 走，
   * 乐观值才看得见；跟着 `canvasImages` 走的话，点一下缩略图界面上**什么都不会变**，
   * 要等下一次 `reloadView`（生成、轮询）才补上——看起来就像点击失灵了。
   *
   * 过滤规则和服务端 `db.canvasImages` 对齐：查不到的 id、非图片都丢掉，
   * 否则历史页删掉一个任务之后，上区会多出一个裂图的空位。
   */
  const canvasImages = useMemo(() => {
    const ids = view?.canvasAssetIds ?? [];
    return ids
      .map((id) => mediaAssets.find((item) => item.asset.id === id)?.asset
        ?? sessionImages.find((item) => item.asset.id === id)?.asset)
      .filter((asset): asset is Asset => asset !== undefined && asset.mimeType.startsWith("image/"));
  }, [view?.canvasAssetIds, mediaAssets, sessionImages]);
  const assetsById = useMemo(() => new Map(mediaAssets.map(({ asset }) => [asset.id, asset])), [mediaAssets]);
  const lookupAsset = useCallback((id: string) => assetsById.get(id), [assetsById]);
  const composerAssets = libraryAttachments ?? (plainChat
    ? chatAssetIds.flatMap((id) => { const asset = assetsById.get(id); return asset ? [asset] : []; })
    : canvasImages);
  /**
   * 预览要在**全部**素材里找。只在 `sessionImages`（只有图）里找的话，视频的
   * assetId 永远查不到，灯箱就拿不到 mimeType、照旧当图片渲染——用户看到的是一个
   * 裂图加一条 `#711e ✕` 的 bar，这正是需求.md 问题 3 的现场。
   */
  const previewAsset = preview
    ? assetsById.get(preview)
      ?? sessionImages.find((item) => item.asset.id === preview)?.asset
      ?? libraryAttachments?.find(({ id }) => id === preview)
      ?? (libraryPreview?.id === preview ? libraryPreview : null)
      ?? null
    : null;
  const previewIsVideo = previewAsset?.mimeType.startsWith("video/") ?? false;
  const previewIsAudio = previewAsset?.mimeType.startsWith("audio/") ?? false;

  async function setDefaultAlias(group: DefaultModelGroup, alias: string) {
    const label: Record<DefaultModelGroup, string> = {
      image: "生图", video: "生视频", music: "音乐", speech: "语音",
    };
    try {
      const result = await api.updateSettings(
        group === "image" ? { agentDefaultImageAlias: alias }
          : group === "video" ? { agentDefaultVideoAlias: alias }
            : group === "music" ? { agentDefaultMusicAlias: alias }
              : { agentDefaultSpeechAlias: alias },
      );
      setDefaults({
        image: result.defaultImageAlias,
        video: result.defaultVideoAlias,
        music: result.defaultMusicAlias,
        speech: result.defaultSpeechAlias,
      });
      toast("ok", alias ? `默认${label[group]}模型已设为 ${alias}` : `默认${label[group]}模型已交回自动选择`);
    } catch (error) {
      toastError(error);
    }
  }

  async function copyMessages(messages: ChatMessage[], wholeConversation = false) {
    try {
      if (wholeConversation && view?.hasEarlierMessages) messages = (await api.conversation(view.id)).messages;
      const text = wholeConversation
        ? formatChatForClipboard(messages, (id) => assetsById.get(id), view ?? undefined)
        : formatMessageForClipboard(messages, (id) => assetsById.get(id));
      if (!text) return;
      await copyTextToClipboard(text);
      toast("ok", wholeConversation ? "已复制会话" : "已复制消息");
    } catch {
      toast("error", "无法写入剪贴板，请重试");
    }
  }

  function withMessageCopy(row: Row, content: React.ReactNode) {
    const result = row.kind === "tool" ? row.result : null;
    const messages = result && result.id !== row.message.id ? [row.message, result] : [row.message];
    const copyable = Boolean(formatMessageForClipboard(messages, (id) => assetsById.get(id)));
    const completed = completedThinking.get(row.message.id);
    return <div key={row.message.id} className={`chat-copyable-row${row.kind === "user" ? " is-user" : ""}`}
      data-chat-turn-id={row.kind === "user" ? row.message.id : undefined} tabIndex={row.kind === "user" ? -1 : undefined}>
      {completed ? <ThinkingPanel thinking={completed} /> : null}
      {content}
      {copyable ? <div className="chat-message-actions">
        <button type="button" className="chat-message-copy" aria-label="复制" data-tooltip="复制这条消息"
          onClick={() => void copyMessages(messages)}><Copy size={13} /></button>
      </div> : null}
    </div>;
  }

  return (
    <div className="chat-view">
      <ConversationSidebar
        active={active && sidebarVisible}
        host={sidebarHost}
        conversations={filteredList}
        workspaces={workspaces}
        projectSection={{
          projects,
          onCreate: () => setEditProject("create"),
          onRename: setEditProject,
          onArchive: project => void archiveProject(project),
          onCreateConversation: projectId => { void createConversation({ projectId }); onSidebarSelect?.(); },
          onCreateBoard: projectId => void createProjectBoard(projectId),
          onSelectBoard: id => onOpenBoard?.(id),
        }}
        addingWorkspace={addingWorkspace}
        activeId={activeId}
        renamingId={renamingId}
        renameDraft={renameDraft}
        filter={sidebarFilter}
        searchOpen={sidebarSearchOpen}
        onToggleSearch={onToggleSidebarSearch}
        onSelect={(id) => { setActiveId(id); onSidebarSelect?.(); }}
        onCreate={() => { void createConversation(); onSidebarSelect?.(); }}
        onAddWorkspace={() => void addWorkspace()}
        onWorkspaceMenu={(event, id) => openSidebarMenu(event, id, "workspace")}
        workspaceMenuId={convMenu?.target === "workspace" ? convMenu.id : undefined}
        onOpenTrash={() => setTrashOpen(true)}
        onContextMenu={(event, id) => openSidebarMenu(event, id, "conversation")}
        menuId={convMenu?.target === "conversation" ? convMenu.id : undefined}
        onRenameChange={setRenameDraft}
        onRenameCommit={(id) => void commitRenameConversation(id)}
        onRenameCancel={() => { renameCancelRef.current = true; setRenamingId(null); }}
      />

      {active && sidebarVisible && convMenu && (convMenu.target === "conversation" || menuWorkspace) ? createPortal(
        <div
          ref={convMenuRef}
          className="sidebar-conv-menu"
          role="menu"
          aria-label={menuWorkspace ? "工作区操作" : "会话操作"}
          style={{ left: convMenu.x, top: convMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={event => {
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
              : (index + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
            items[next]?.focus({ preventScroll: true });
          }}
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== convMenu.trigger) setConvMenu(null);
          }}
        >
          {menuWorkspace ? <>
            <button type="button" role="menuitem" onClick={() => {
              setConvMenu(null);
              void createConversation({ workspaceId: menuWorkspace.id });
              onSidebarSelect?.();
            }}><SquarePen size={14} />新建对话</button>
            <button type="button" role="menuitem" onClick={() => {
              setConvMenu(null);
              convMenu.trigger?.focus({ preventScroll: true });
              void api.revealLocalWorkspace(menuWorkspace.id).catch(toastError);
            }}><FolderOpen size={14} />打开工作区文件夹</button>
            <button type="button" role="menuitem" className="danger" onClick={() => {
              setConvMenu(null);
              convMenu.trigger?.focus({ preventScroll: true });
              void removeWorkspace(menuWorkspace);
            }}><FolderMinus size={14} />移除工作区</button>
          </> : <>
            <button type="button" role="menuitem" onClick={() => beginRenameConversation(convMenu.id)}><PenLine size={14} />重命名</button>
            {!list.find(item => item.id === convMenu.id)?.workspaceId ? (
              <button type="button" role="menuitem" onClick={() => {
                const item = list.find(conversation => conversation.id === convMenu.id);
                setConvMenu(null);
                if (item) setMoveConversation({ id: item.id, projectId: item.projectId });
              }}><FolderInput size={14} />移动到项目</button>
            ) : null}
            <button type="button" role="menuitem" className="danger" onClick={() => requestConversationDeletion(convMenu.id)}>
              <Trash2 size={14} />删除会话
            </button>
          </>}
        </div>,
        document.body,
      ) : null}

      {active && editProject ? <ProjectDialog title={editProject === "create" ? "新建项目" : "重命名项目"}
        name={editProject === "create" ? "" : editProject.name} onSave={saveProject} onClose={() => setEditProject(null)} /> : null}
      {active && moveConversation ? <ProjectDialog title="移动对话到项目" onClose={() => setMoveConversation(null)} move={{
        projects, currentProjectId: moveConversation.projectId,
        onMove: async projectId => {
          const id = moveConversation.id;
          await api.moveProjectItem("conversation", id, projectId);
          setList(current => current.map(item => item.id === id ? { ...item, projectId: projectId ?? undefined } : item));
          setView(current => current?.id === id ? { ...current, projectId: projectId ?? undefined } : current);
        },
      }} /> : null}
      {active && deleteTarget ? <DeleteConversationDialog title={deleteTarget.title}
        onClose={() => setDeleteTarget(null)} onConfirm={() => removeConversation(deleteTarget.id)} /> : null}
      {active && trashOpen ? <ConversationTrashDialog onClose={() => setTrashOpen(false)} onRestore={restoreConversation} /> : null}

      <section className={home ? "chat-main creation-home" : "chat-main"}>
        {!view ? (
          <div className="chat-blank">
            {brains.length ? (
              <>
                <HomeHeading />
                <button type="button" className="primary-button" onClick={() => void createConversation()}>
                  <MessageSquarePlus size={14} />新建会话
                </button>
              </>
            ) : (
              <>
                <Brain size={22} />
                <h2>还没有可以用来当大脑的模型配置</h2>
                <p>助手需要走 chat completions 协议的对话模型。到「模型配置」加一个对话模型，填好 Base URL、模型 ID 和 Key，再回来这里。</p>
              </>
            )}
          </div>
        ) : (
          <>
            <header className="chat-header">
              {activeWorkspace ? <span className="chat-workspace-label" title={activeWorkspace.directory}><FolderOpen size={14} />{activeWorkspace.name}</span> : null}
              <input
                className="chat-title"
                value={view.title}
                placeholder="未命名会话"
                onChange={(event) => setView({ ...view, title: event.target.value })}
                onBlur={(event) => void patch({ title: event.target.value.trim() || DEFAULT_CONVERSATION_TITLE })}
              />
              {/* 头部只留「这个会话是什么」；模型、确认策略这些「我这次要用什么」都在输入框那一行 */}
              <div className="chat-header-controls">
                <button type="button" className="chat-control chat-toggle" aria-label="复制整个会话" data-tooltip="复制整个会话"
                  disabled={!view.messages.length} onClick={() => void copyMessages(view.messages, true)}><Copy size={13} /></button>
                <button
                  type="button"
                  className="chat-control chat-toggle"
                  title="浏览、上传和选用聊天素材"
                  onClick={() => setLibraryOpen(true)}
                >
                  <Images size={13} />
                  素材 {mediaAssets.length}
                </button>

                {capabilities.length ? (
                  <ModelPanel
                    capabilities={capabilities}
                    defaults={defaults}
                    channels={channels}
                    capsRef={capsRef}
                    onSetDefaultAlias={setDefaultAlias}
                    onConfigureChannel={onConfigureChannel}
                  />
                ) : null}
              </div>
            </header>

            {home && <HomeHeading />}
            <div className="chat-thread-frame">
              <div
                className="chat-thread"
                ref={threadRef}
                onScroll={onThreadScroll}
                onWheel={onThreadWheel}
                onTouchStart={onThreadTouchStart}
                onTouchMove={onThreadTouchMove}
              >
              <div className="chat-thread-inner" ref={threadInnerRef}>
              {view.hasEarlierMessages && <button className="ghost" type="button" onClick={() => void loadEarlier()}>加载更早的消息</button>}
              {!rows.length && !hasStream && !running ? (
                <div className="chat-thread-empty">
                  <p>{view.toolScope === "all" ? "可以提问、处理文档、生成素材，或把它们组合成一项任务。" : plainChat ? "说一句话开始聊天，可以提问、讨论、写作或分析。" : "说一句话开始。可以画图、改图、拆剧本做分镜，也能生成视频、音乐和配音。"}</p>
                </div>
              ) : null}

              {groupSteps(rows, (row) => {
                if (row.kind === "user") return withMessageCopy(row, <UserBubble message={row.message}
                  asset={row.message.assetId ? assetsById.get(row.message.assetId) : undefined}
                  lookupAsset={lookupAsset} onPreview={setPreview} />);
                if (row.kind === "note") return <SystemNote key={row.message.id} message={row.message} />;
                if (row.kind === "assistant") {
                  // 「还没被回答的那一条」才给按钮：翻回去看老记录时，那些选项早就失效了
                  const options = row.message.id === lastAnswerableId ? readAskOptions(row.message) : noOptions;
                  if (!row.message.content?.trim() && !options.length) {
                    return completedThinking.has(row.message.id) ? withMessageCopy(row, null) : null;
                  }
                  const imageSkillRunId = row.message.toolArgs?.imageSkillRunId;
                  return withMessageCopy(row,
                    <><AssistantBubble
                      message={row.message}
                      options={options}
                      disabled={running}
                      onPick={options.length ? (text) => void send(text) : undefined}
                      onToast={toast}
                    />
                    {typeof imageSkillRunId === "string" ? <ImageSkillCard
                      conversationId={view.id} runId={imageSkillRunId}
                      canConfirm={false}
                      onCompleted={() => void reloadView(view.id)}
                      onPreview={(asset) => { setLibraryPreview(asset); setPreview(asset.id); }}
                    /> : null}</>
                  );
                }
                if (row.kind === "confirm") {
                  // 卡片上的参数是用户能改的；改完随确认一起提交
                  return withMessageCopy(row,
                    <ConfirmCard
                      message={row.message}
                      preview={row.preview}
                      busy={busy || running || compressing}
                      onApprove={(patchArgs) => void resolveConfirm(row.message.id, "approve", patchArgs)}
                      onReject={() => void resolveConfirm(row.message.id, "reject")}
                    />
                  );
                }
                const taskId = row.result?.taskId ?? null;
                return withMessageCopy(row,
                  <ToolCard
                    message={row.message}
                    result={row.result}
                    progress={taskId ? progress[taskId] : undefined}
                    stale={!running}
                    assets={mediaAssets}
                    onPreview={setPreview}
                    onPreviewMedia={(assetId, startMs) => {
                      setPreviewStartMs(startMs);
                      setPreviewId(assetId);
                    }}
                    onDiagnostics={onDiagnostics}
                    onWorkspaceSkillSaved={() => setWorkspaceSkillsVersion((value) => value + 1)}
                    onToast={toast}
                    presentationActionsEnabled={!running && view.toolScope !== "conversation"}
                    onResumePresentation={!running && plainChat && view.toolScope !== "conversation" && row.result?.id === latestPresentationResult?.id ? () => { void send("继续 PPT"); } : undefined}
                    onImportTemplate={(templateId, name, description) =>
                      setTemplateImport({ id: templateId, name, description })}
                  />
                );
              })}

              {hasStream || running ? <StreamingBubble thinking={thinking} content={draft} plain={plainStream} /> : null}

              {status === "waiting_task" ? (
                <div className="chat-note"><LoadingIndicator variant="dots" size={24} /><span>任务在后台生成，完成后会更新结果</span></div>
              ) : null}
              {view.toolScope === "all" && view.toolsUnsupported ? <div className="chat-note">当前模型未接受工具调用，本会话暂以文字回答。切换对话模型后可重新使用工具。</div> : null}
              </div>
              </div>
              {active && view.id === activeId && turns.length > 1 ? (
                <ConversationTurnNavigation key={view.id} turns={turns} threadRef={threadRef} contentRef={threadInnerRef} onNavigate={onNavigateTurn} />
              ) : null}
            </div>

            {queue.panel}
            <Composer
              home={home}
              enqueue={queue.enqueue}
              waiting={status === "waiting_task" || status === "awaiting_confirmation"}
              canSteer={running && view.toolScope === "all" && !compressing}
              key={view.id}
              conversationId={view.id}
              running={running || compressing}
              uploading={uploading || changingScope || changingWeb}
              imageVisionWarning={!view.visionEnabled ? "本会话已关闭看图，可在「对话设置」开启。"
                : view.visionBlocked ? "当前模型不接受图片输入，可切换到支持看图的模型。" : undefined}
              placeholder={home && !activeWorkspace ? "写下想法，或拖入参考素材…" : activeWorkspace ? "在这个工作区开始任务，输入 $ 可以调用 Skill…" : plainChat ? "聊聊你的想法，或提出问题…" : canvasImages.length
                ? canvasImages.length > 1
                  ? `画布 ${canvasImages.length} 张（① 首帧 ${assetRef(canvasImages[0]!.id)} / ② 尾帧${canvasImages[1] ? ` ${assetRef(canvasImages[1].id)}` : ""}${canvasImages.length > 2 ? " / 其余参考" : ""}），直接说怎么改…`
                  : `画布 1 张（① 首帧 / 主图 ${assetRef(canvasImages[0]!.id)}），直接说怎么改…`
                : "说你想画什么，或者要改哪张图…"}
              workspaceSkills={workspaceSkills}
              leftSlot={(
                <>
                  {view.toolScope === "conversation" ? <span className="chat-control">工具已关闭</span> : null}
                  {view.toolScope === "all" && !view.toolsUnsupported ? <button type="button"
                    className={`chat-control chat-toggle${view.webEnabled ? " is-on" : ""}`}
                    aria-pressed={Boolean(view.webEnabled)} disabled={running || uploading || compressing || changingScope || changingWeb}
                    title={view.webEnabled ? "已开启搜索和读取公开网页，点击关闭" : "开启搜索和读取公开网页"}
                    onClick={() => void toggleWeb()}><Globe size={13} />联网</button> : null}
                  {!plainChat ? <>
                  {/*
                    「原话直发」：平时大脑会把口语扩写成完整画面（默认就该这样，效果更好），
                    但有些人是带着自己攒了很久的提示词来的，被「优化」一下反而不是他要的。
                    开关交给他自己，开了就是逐字透传。
                  */}
                  <button
                    type="button"
                    className={`chat-control chat-toggle ${view.verbatimPrompt ? "is-on" : ""}`}
                    title={view.verbatimPrompt
                      ? "正在原话直发：你写什么就发什么，助手不润色"
                      : "开启后助手把你的话原样当提示词发出去，不润色、不扩写"}
                    onClick={() => void patch({ verbatimPrompt: !view.verbatimPrompt })}
                  >
                    <PenLine size={13} />
                    原话直发
                  </button>
                  <SelectMenu
                    className="chat-mode-select"
                    ariaLabel="视频生成确认方式"
                    title="选择生成视频前是否需要确认"
                    leading={<Film size={13} />}
                    minWidth={180}
                    value={view.videoConfirmPolicy}
                    options={VIDEO_CONFIRM_POLICIES.map((policy) => ({ value: policy, label: videoConfirmPolicyLabels[policy] }))}
                    onChange={(policy) => void patch({ videoConfirmPolicy: policy as VideoConfirmPolicy })}
                  />
                  </> : null}
                </>
              )}
              rightSlot={(
                <ModelPicker
                  options={brainOptions}
                  value={`${view.brainChannelId}::${view.brainModel}`}
                  onChange={(next) => {
                    const [brainChannelId, brainModel] = next.split("::");
                    void patch({ brainChannelId: brainChannelId ?? "", brainModel: brainModel ?? "" });
                  }}
                />
              )}
              statusSlot={<>{compressing ? <span className="context-compress-progress" role="status">正在压缩上下文…</span> : null}<ContextSummaryControl key={view.id} view={view} compressing={compressing} disabled={running || uploading || changingScope} onToolScopeChange={scope => void changeToolScope(scope)} onVisionChange={visionEnabled => void patch({ visionEnabled })} onBudgetChange={(contextBudget) => void patch({ contextBudget })} onAutoContinueChange={(chatAutoContinueLimit) => void patch({ chatAutoContinueLimit })} onChatLimitsChange={(limits) => void patch(limits)} onCompress={() => {
                if (!activeId) return;
                setCompressing(true);
                void api.compressConversation(activeId).then(() => { setCompressing(false); void reloadView(activeId); }).catch((error) => { setCompressing(false); toastError(error); });
              }} />{view.usage?.calls ? (
                <span
                  className="composer-stats"
                  title={[
                    `最近一次有用量统计的模型请求输入 ${view.usage.contextTokens.toLocaleString()} tokens（可能是摘要调用）；累计输入会重复计算每轮携带的历史`,
                    `本会话累计输入 ${view.usage.promptTokens.toLocaleString()} tokens`,
                    `本会话累计输出 ${view.usage.completionTokens.toLocaleString()} tokens`,
                    view.usage.reasoningTokens
                      ? `其中推理 ${view.usage.reasoningTokens.toLocaleString()} tokens（已包含在输出里）`
                      : "",
                    `共 ${view.usage.calls} 次大脑调用`,
                  ].filter(Boolean).join("\n")}
                >
                  最近请求输入 {formatTokenCount(view.usage.contextTokens)}
                  <span className="composer-stats-sep">·</span>
                  累计 输入 {formatTokenCount(view.usage.promptTokens)} / 输出 {formatTokenCount(view.usage.completionTokens)}
                </span>
              ) : null}</>}
              onSend={(...args) => void sendWithFiles(...args)}
              onInterrupt={() => { queue.pause(); void interrupt(); }}
              onAssetAttached={(assetId) => plainChat || libraryAttachments ? toggleChatAsset(assetId) : addCanvasBatch([assetId])}
              plainAttachments={plainChat}
              maxImageAttachments={attachmentLimit}
              videoFrames={view.toolScope === "all" ? chatVideoFrames ?? {} : undefined}
              onClearVideoFrames={() => setChatVideoFrames(null)}
              canvasItems={composerAssets.map((asset, index) => ({ asset, index }))}
              onPreviewCanvas={setPreview}
              onRemoveCanvas={(assetId) => plainChat || libraryAttachments ? toggleChatAsset(assetId) : removeCanvasBatch([assetId])}
              onSetCanvasFirst={view.toolScope === "all" ? (assetId) => setChatVideoFrames(current => ({ firstAssetId: assetId,
                ...(current?.lastAssetId && current.lastAssetId !== assetId ? { lastAssetId: current.lastAssetId } : {}),
              })) : setCanvasFirst}
              onSetCanvasLast={view.toolScope === "all" ? (assetId) => setChatVideoFrames(current => current && current.firstAssetId !== assetId
                ? { ...current, lastAssetId: assetId } : current) : setCanvasLast}
            />
          </>
        )}
      </section>

      {active && templateImport ? (
        <TemplateImportDialog
          templateId={templateImport.id}
          templateName={templateImport.name}
          templateDescription={templateImport.description}
          onClose={() => setTemplateImport(null)}
          onToast={(kind, text) => toast(kind === "success" ? "ok" : "error", text)}
        />
      ) : null}

      {active && libraryOpen && view && <AssetLibrary
        assets={mediaAssets}
        selection={composerAssets}
        limit={plainChat ? attachmentLimit : MAX_CANVAS_IMAGES}
        chatSelection={plainChat}
        canModify={!running && !busy && !uploading}
        previewOpen={Boolean(preview)}
        onClose={() => setLibraryOpen(false)}
        onPreview={(asset) => { setLibraryPreview(asset); setPreview(asset.id); }}
        onApply={applyLibrarySelection}
        onUpload={uploadLibraryFiles}
        removableLibraryIds={new Set(view.linkedAssetIds ?? view.messages.flatMap((message) => message.assetLink && message.assetId ? [message.assetId] : []))}
        onAddToBoard={unified ? ({ asset, prompt }) => {
          setLibraryOpen(false);
          setBoardAsset({ assetId: asset.id, title: asset.title ?? undefined, prompt });
        } : undefined}
        onDeleteAsset={deleteSessionAsset}
      />}

      {active && boardAsset ? <CrossModeBridgeDialog mode="to-board" items={[boardAsset]}
        onClose={() => setBoardAsset(null)} onToast={(kind, message) => toast(kind === "success" ? "ok" : "error", message)} /> : null}

      {active && preview ? (
        <AssetLightbox
          key={`${preview}:${previewStartMs ?? ""}`}
          assetId={preview}
          asset={previewAsset}
          startAtMs={previewStartMs}
          onClose={() => { setPreview(null); setLibraryPreview(null); }}
          onToast={toast}
          onSetFirst={libraryOpen ? undefined : setCanvasFirst}
          onSetLast={libraryOpen ? undefined : setCanvasLast}
          onAddToCanvas={libraryOpen ? undefined : (assetId) => addCanvasBatch([assetId])}
          onRemoveFromCanvas={libraryOpen ? undefined : (assetId) => removeCanvasBatch([assetId])}
          inCanvas={Boolean(view?.canvasAssetIds.includes(preview))}
        />
      ) : null}
    </div>
  );
}
