import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Copy, Download, Ellipsis, Eye, Grid2X2, Image as ImageIcon, List, RotateCcw, Square, Wand2, X } from "lucide-react";
import { midjourneyButtonLabel, midjourneyTaskButtons, type MidjourneyButton } from "../../shared/midjourney";
import type { Asset, Task } from "../../shared/types";
import { api } from "../api";
import type { ReferenceController, Toast } from "../app-shared";
import { copyImageToClipboard } from "../clipboard";
import { confirmGeneration } from "../generation-confirm";
import { formatTime, GenerationActivity, StatusBadge, statusLabels, terminalStatuses } from "../task-ui";
import { MidjourneyActions } from "../ui/MidjourneyActions";
import { LoadingIndicator } from "../ui/LoadingIndicator";
import { useAnchoredPanelStyle, usePanelDismiss, type PanelAnchorRect } from "../video/useAnchoredPanel";
import { ImageActionMenu, type ImageAction } from "../ui/ImageActionMenu";
import { useWorkspaceActive } from "../WorkspaceSurface";
import { IMAGE_STARTERS } from "./image-starters";
import { retryImageResult } from "./image-result-actions";

export function ImageResultWorkspace({ task, tasks, references, onDiagnostics, onTask, onSelectTask, onToast, onOpenLibrary, onStarterPrompt }: {
  task: Task | null; tasks: Task[]; references: ReferenceController;
  onDiagnostics: (task: Task) => void; onTask: (task: Task) => void; onSelectTask: (task: Task) => void; onToast: (kind: Toast["kind"], message: string) => void;
  onOpenLibrary?: () => void;
  /** 空态里点示例图：把对应提示词填进下方输入框 */
  onStarterPrompt?: (prompt: string) => void;
}) {
  const workspaceActive = useWorkspaceActive();
  const busy = task && !terminalStatuses.includes(task.status);
  const [downloading, setDownloading] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<Asset | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [actingCustomId, setActingCustomId] = useState<string | null>(null);
  const [historyMenu, setHistoryMenu] = useState<{ taskId: string; anchor: PanelAnchorRect | HTMLButtonElement; trigger: HTMLButtonElement } | null>(null);
  const historyMenuRef = useRef<HTMLDivElement>(null);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const historyListRef = useRef<HTMLDivElement>(null);
  const historyListId = useId();
  const historyScroll = useRef<{ taskId: string; fraction: number; atTop: boolean; restoredTop?: number } | null>(null);
  // U1–U4 选图与真正的放大共用 mj_upscale。单图仅排除渠道重复返回的四宫格按钮。
  const midjourneyButtons = midjourneyTaskButtons(task?.model, task?.remoteMeta?.midjourney?.buttons ?? []);
  const continueQuery = task?.errorCode === "VIDEO_TIMEOUT";
  // 生成中的任务占据固定位置，完成后原位变成缩略图。
  const recentTasks = tasks.slice(0, 12);
  const historyTask = recentTasks.find(item => item.id === historyMenu?.taskId);
  const historyAsset = historyTask && terminalStatuses.includes(historyTask.status) ? historyTask.assets[0] : undefined;
  const historyMenuStyle = useAnchoredPanelStyle(Boolean(historyAsset), historyMenu?.anchor ?? null, 148, 216, "end");
  const closeHistoryMenu = useCallback(() => {
    if (historyMenuRef.current?.contains(document.activeElement)) historyMenu?.trigger.focus({ preventScroll: true });
    setHistoryMenu(null);
  }, [historyMenu]);
  usePanelDismiss(Boolean(historyAsset), closeHistoryMenu, historyMenuRef, historyMenu?.trigger ?? null, true);
  useEffect(() => { if (!workspaceActive) { setHistoryMenu(null); setPreviewAsset(null); } }, [workspaceActive]);
  useEffect(() => {
    if (!historyAsset) return;
    const dismissOnScroll = (event: Event) => {
      if (event.target instanceof Node && historyMenuRef.current?.contains(event.target)) return;
      closeHistoryMenu();
    };
    window.addEventListener("scroll", dismissOnScroll, true);
    return () => window.removeEventListener("scroll", dismissOnScroll, true);
  }, [closeHistoryMenu, historyAsset]);

  function toggleHistory() {
    const list = historyListRef.current;
    if (list && historyScroll.current?.restoredTop !== list.scrollTop) {
      const tile = Array.from(list.children as HTMLCollectionOf<HTMLElement>)
        .find((item) => item.offsetTop + item.offsetHeight > list.scrollTop);
      historyScroll.current = tile?.dataset.taskId ? {
        taskId: tile.dataset.taskId,
        fraction: Math.max(0, list.scrollTop - tile.offsetTop) / Math.max(1, tile.offsetHeight),
        atTop: list.scrollTop === 0,
      } : null;
    }
    closeHistoryMenu();
    setHistoryExpanded((expanded) => !expanded);
  }

  useLayoutEffect(() => {
    const list = historyListRef.current;
    const anchor = historyScroll.current;
    if (!list || !anchor) return;
    const tile = Array.from(list.children as HTMLCollectionOf<HTMLElement>)
      .find((item) => item.dataset.taskId === anchor.taskId);
    if (!tile) return;
    // Retain the visible asset as one-column rows become pairs.
    list.scrollTop = anchor.atTop ? 0 : tile.offsetTop + anchor.fraction * tile.offsetHeight;
    anchor.restoredTop = list.scrollTop;
  }, [historyExpanded, workspaceActive]);

  const activeAsset = task?.assets.find((item) => item.id === selectedAssetId) ?? task?.assets[0] ?? null;
  useEffect(() => { setSelectedAssetId(null); }, [task?.id]);
  useEffect(() => {
    if (!previewAsset) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setPreviewAsset(null); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewAsset]);

  /**
   * 把当前结果图复制进系统剪贴板。
   * Ctrl/Cmd+C 只在没有输入框焦点、也没有选中文字时接管，避免和正常复制冲突。
   */
  const copyResultImage = useCallback(async (asset: Asset) => {
    if (!asset.mimeType.startsWith("image/") || copying) return;
    setCopying(true);
    try {
      await copyImageToClipboard(() => api.assetAsFile(asset));
      onToast("success", "图片已复制到剪贴板");
    } catch (error) {
      onToast("error", error instanceof Error ? error.message : "复制图片失败");
    } finally {
      setCopying(false);
    }
  }, [copying, onToast]);

  useEffect(() => {
    if (!workspaceActive) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "c" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (window.getSelection()?.toString()) return;
      if (!activeAsset || !activeAsset.mimeType.startsWith("image/")) return;
      event.preventDefault();
      void copyResultImage(activeAsset);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [workspaceActive, activeAsset, copyResultImage]);

  async function cancel() {
    if (!task) return;
    try { onTask(await api.cancel(task.id)); } catch (error) { onToast("error", error instanceof Error ? error.message : "取消失败"); }
  }
  async function retry() {
    if (!task) return;
    await retryImageResult(task, onTask, onToast);
  }
  async function download(asset: Asset) {
    if (downloading) return;
    setDownloading(true);
    try {
      const saved = await api.downloadAsset(asset);
      if (saved) onToast("success", "图片已保存");
    } catch (error) {
      onToast("error", error instanceof Error ? error.message : "下载失败");
    } finally {
      setDownloading(false);
    }
  }

  function openHistoryMenu(event: ReactMouseEvent<HTMLButtonElement>, item: Task) {
    event.preventDefault();
    if (!terminalStatuses.includes(item.status) || !item.assets[0]) {
      closeHistoryMenu();
      return;
    }
    const trigger = event.currentTarget;
    const atPointer = event.type === "contextmenu" && (event.clientX !== 0 || event.clientY !== 0);
    const anchor = atPointer
      ? { left: event.clientX, right: event.clientX, top: event.clientY, bottom: event.clientY }
      : trigger;
    setHistoryMenu((current) => event.type === "click" && current?.trigger === trigger
      ? null : { taskId: item.id, trigger, anchor });
  }

  async function midjourneyAct(button: MidjourneyButton) {
    if (!task || actingCustomId) return;
    if (!confirmGeneration({ kind: `Midjourney ${midjourneyButtonLabel(button)}`, model: task.model, channel: task.channelName })) return;
    setActingCustomId(button.customId);
    try {
      const next = await api.midjourneyAction(task.id, button.customId, midjourneyButtonLabel(button));
      onTask(next);
      onSelectTask(next);
      onToast("success", `已提交 ${midjourneyButtonLabel(button)}，任务在后台继续`);
    } catch (error) {
      onToast("error", error instanceof Error ? error.message : "提交 Midjourney 操作失败");
    } finally {
      setActingCustomId(null);
    }
  }
  function renderTaskTools() {
    if (!task || (activeAsset && !busy)) return null;
    return (
      <div className="image-result-tools is-inline" role="group" aria-label="任务操作">
        {busy ? <button type="button" className="secondary-button" title="取消任务" onClick={() => void cancel()}><Square size={16} />取消</button>
          : task.status === "failed" || task.status === "cancelled" ? (
            <button type="button" className="secondary-button" title={task?.canRedownload ? "恢复原图片" : continueQuery ? "继续查询" : "按原参数重新生成"} onClick={() => void retry()}>
              <RotateCcw size={16} />{task?.canRedownload ? "重新下载" : continueQuery ? "续查" : "重绘"}
            </button>
          ) : null}
        <button type="button" className="secondary-button" onClick={() => onDiagnostics(task)}><Eye size={16} />诊断</button>
      </div>
    );
  }

  const historyActions: ImageAction[] = historyAsset && historyTask ? [
    { label: "下载", icon: Download, disabled: downloading, onSelect: () => void download(historyAsset) },
    { label: "复制", icon: Copy, disabled: copying, onSelect: () => void copyResultImage(historyAsset) },
    { label: historyTask.canRedownload ? "重新下载" : "重绘", icon: RotateCcw, onSelect: () => void retryImageResult(historyTask, onTask, onToast) },
    { label: "诊断", icon: Eye, onSelect: () => onDiagnostics(historyTask) },
    { label: "添加参考图", icon: Wand2, disabled: references.reading, onSelect: () => void references.addFromAsset(historyAsset) },
  ] : [];

  if (!workspaceActive) return null;
  return (
    <section className={`image-results${recentTasks.length ? " has-history" : ""}${historyExpanded ? " is-history-expanded" : ""}`} aria-label="图片生成结果">
      <div className="image-preview-column">
        <div className="image-result-heading">
          {task ? <><StatusBadge status={task.status} /><span title={`${task.channelName} · ${formatTime(task.createdAt)}`}>{task.model}</span></> : null}
        </div>
        {task?.remoteMeta?.seedream?.warning ? <div className="image-result-warning" role="status">{task.remoteMeta.seedream.warning}</div> : null}
        {task && activeAsset ? (
          <ImageActionMenu key={activeAsset.id} className="result-stage image-result-stage has-image" shortcuts={[
            { label: "下载", tooltip: "下载原图", icon: Download, disabled: downloading, onSelect: () => void download(activeAsset) },
            { label: "参考", tooltip: "用作参考图", icon: Wand2, disabled: references.reading, onSelect: () => void references.addFromAsset(activeAsset) },
          ]} actions={[
            { label: "复制", tooltip: "复制图片（Ctrl+C）", icon: Copy, disabled: copying, onSelect: () => void copyResultImage(activeAsset) },
            ...(!busy ? [{ label: task?.canRedownload ? "重新下载" : continueQuery ? "续查" : "重绘", tooltip: task?.canRedownload ? "恢复原图片" : continueQuery ? "继续查询原任务" : "按原参数重新生成", icon: RotateCcw, onSelect: () => void retry() }] : []),
            { label: "诊断", icon: Eye, onSelect: () => onDiagnostics(task) },
          ]}>
            <button className="image-preview-trigger" type="button" onClick={() => setPreviewAsset(activeAsset)} aria-label="放大预览图片">
              <ImageThumbnail key={activeAsset.id} asset={activeAsset} main />
            </button>
          </ImageActionMenu>
        ) : <div className="result-stage image-result-stage">
          {busy ? (
            <div className="task-progress" role="status">
              <GenerationActivity status={task.status} visual />
              <strong>{statusLabels[task.status]}</strong>
              {task.progress != null ? (
                <div className="progress-line">
                  <div className="progress-track"><span style={{ width: `${task.progress}%` }} /></div>
                  <b>{Math.round(task.progress)}%</b>
                </div>
              ) : null}
              <span>{task.model}</span>
            </div>
          ) : task?.status === "failed" ? (
            <div className="task-error" role="status">
              <AlertCircle size={24} />
              <strong>{task.canRedownload ? "归档待恢复" : task.errorCode === "VIDEO_TIMEOUT" ? "查询已暂停" : task.errorCode || "生成失败"}</strong>
              {task.errorMessage ? <span>{task.errorMessage}</span> : null}
            </div>
          ) : (
            <div className="starter-stage">
              {/* 空态不是「还没内容」，而是「下一幅作品的位置」：五张示例就是五个可点的起点 */}
              <h2 className="starter-title">下一幅精彩，由你创作。</h2>
              <div className="starter-row">
                {IMAGE_STARTERS.map((starter, index) => (
                  <button
                    key={starter.id}
                    type="button"
                    className={`starter-card starter-card-${index + 1}`}
                    title={`使用示例：${starter.label}`}
                    aria-label={`使用示例：${starter.label}，点击把提示词填入输入框`}
                    onClick={() => onStarterPrompt?.(starter.prompt)}
                  >
                    <img src={workspaceActive ? starter.src : undefined} alt="" loading="lazy" decoding="async" draggable={false} />
                  </button>
                ))}
              </div>
              {task?.status === "cancelled" ? <p className="starter-hint">上次任务已取消。</p> : null}
            </div>
          )}
        </div>}
        {renderTaskTools()}
        {task && task.assets.length > 1 ? (
          <div className="stage-thumbs image-result-candidates" role="group" aria-label="本次生成结果">
            {task.assets.map((asset, index) => (
              <button
                key={asset.id}
                type="button"
                className={`stage-thumb ${asset.id === activeAsset?.id ? "active" : ""}`}
                aria-label={`结果 ${index + 1}`}
                aria-pressed={asset.id === activeAsset?.id}
                onClick={() => setSelectedAssetId(asset.id)}
              >
                <ImageThumbnail asset={asset} />
              </button>
            ))}
          </div>
        ) : null}
        {midjourneyButtons.length ? (
          <MidjourneyActions
            buttons={midjourneyButtons}
            busy={Boolean(actingCustomId)}
            activeId={actingCustomId}
            onAct={(button) => void midjourneyAct(button)}
            className="image-mj-actions"
          />
        ) : null}
      </div>
      {recentTasks.length > 0 && <nav className="image-history" aria-label="最近生成">
        <div className="image-history-head">
          {historyExpanded && <h2 className="image-history-heading">素材库</h2>}
          {historyExpanded && onOpenLibrary && <button type="button" className="image-history-manage" onClick={onOpenLibrary}>管理</button>}
          <button type="button" className="image-history-toggle" aria-expanded={historyExpanded} aria-controls={historyListId}
            aria-label={historyExpanded ? "收起素材栏" : "展开素材栏"} onClick={toggleHistory}>
            {historyExpanded ? <List size={16} aria-hidden="true" /> : <Grid2X2 size={15} aria-hidden="true" />}
          </button>
        </div>
        <div className="image-history-list" ref={historyListRef} id={historyListId}>
          {recentTasks.map((item) => {
            const pending = !terminalStatuses.includes(item.status);
            const cover = pending ? undefined : item.assets[0];
            const name = cover?.title?.trim() || item.prompt.trim() || cover?.fileName || statusLabels[item.status];
            const label = `${statusLabels[item.status]}：${name}`;
            return (
              <div key={item.id} className="image-history-tile" data-task-id={item.id}>
                <button
                  type="button"
                  className="image-history-item"
                  aria-current={item.id === task?.id ? "true" : undefined}
                  aria-label={label}
                  onClick={() => { setSelectedAssetId(null); onSelectTask(item); }}
                  onContextMenu={(event) => openHistoryMenu(event, item)}
                >
                  {pending ? <LoadingIndicator variant="dots" size={28} />
                    : cover ? <ImageThumbnail asset={cover} />
                      : item.status === "succeeded" ? <ImageIcon size={19} /> : <AlertCircle size={19} />}
                  {historyExpanded && <span className="image-history-name" aria-hidden="true">{name}</span>}
                </button>
                {historyExpanded && cover && <div className="image-history-actions">
                  <button type="button" aria-label={`下载 ${name}`} title="下载原图" disabled={downloading}
                    onClick={() => void download(cover)}><Download size={13} aria-hidden="true" /></button>
                  <button type="button" aria-label={`引用 ${name}`} title="添加参考图" disabled={references.reading}
                    onClick={() => void references.addFromAsset(cover)}><Wand2 size={13} aria-hidden="true" /></button>
                  <button type="button" aria-label={`${name}的图片操作`} aria-haspopup="menu" aria-expanded={historyMenu?.taskId === item.id}
                    onClick={(event) => openHistoryMenu(event, item)}><Ellipsis size={15} aria-hidden="true" /></button>
                </div>}
              </div>
            );
          })}
        </div>
      </nav>}
      {historyActions.length && historyMenuStyle ? createPortal(
        <div className="image-history-context-menu" ref={historyMenuRef} style={historyMenuStyle}
          role="menu" aria-label="生成历史操作" onContextMenu={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
            if (!items.length) return;
            const current = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
              : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
          }}>
          {historyActions.map(({ label, icon: Icon, disabled, onSelect }, index) => (
            <div key={label} className="image-action-row">
              <button type="button" role="menuitem" autoFocus={index === historyActions.findIndex((action) => !action.disabled)}
                disabled={disabled} onClick={() => { closeHistoryMenu(); onSelect(); }}>
                <Icon size={15} aria-hidden="true" />{label}
              </button>
            </div>
          ))}
        </div>,
        document.body,
      ) : null}
      {workspaceActive && previewAsset ? (
        <div className="image-preview-backdrop" role="dialog" aria-modal="true" aria-label="图片预览" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewAsset(null); }}>
          <div className="image-preview">
            <img src={api.assetUrl(previewAsset.url)} alt="生成结果放大预览" />
            <button type="button" className="image-preview-close" aria-label="关闭预览" onClick={() => setPreviewAsset(null)}><X size={21} /></button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ImageThumbnail({ asset, main = false }: { asset: Asset & { previewUrl?: string | null }; main?: boolean }) {
  const active = useWorkspaceActive();
  const [failedPreview, setFailedPreview] = useState<string>();
  const [failedThumb, setFailedThumb] = useState<string>();
  const preview = main && asset.previewUrl && asset.previewUrl !== failedPreview ? asset.previewUrl : null;
  const src = preview || asset.thumbUrl;
  if (!active) return null;
  if (!src || src === failedThumb || src === failedPreview) return <ImageIcon aria-label="暂无缩略图" />;
  return <img key={src} src={api.assetUrl(src)} alt={main ? "生成结果" : ""} loading={main ? "eager" : "lazy"}
    decoding="async" onError={() => preview ? setFailedPreview(src) : setFailedThumb(src)} />;
}


