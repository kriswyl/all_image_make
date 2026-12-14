import { SelectField } from "../ui/SelectMenu";
import { LoadingIndicator } from "../ui/LoadingIndicator";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { api } from "../api";
import { formatTime } from "../task-ui";
import type { Asset, Task } from "../../shared/types";

function VersionImage({ asset }: { asset: Asset }) {
  const [original, setOriginal] = useState(false);
  const src = original ? api.assetUrl(asset.url) : api.assetThumbnail(asset);
  return src ? <img src={src} alt="版本预览" title="双击查看原图" onDoubleClick={() => setOriginal(true)} />
    : <button type="button" className="secondary-button compact" onClick={() => setOriginal(true)}>查看原图</button>;
}

export function BoardNodeVersions({ boardId, nodeId, onClose, onApply }: { boardId: string; nodeId: string; onClose: () => void; onApply: (task: Task, asset: Asset) => Promise<void> }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { let cancelled = false; void api.boardNodeVersions(boardId, nodeId).then((items) => { if (!cancelled) { setTasks(items); setRight(Math.min(1, items.length - 1)); } }).catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "读取版本失败"); }).finally(() => { if (!cancelled) setLoading(false); }); return () => { cancelled = true; }; }, [boardId, nodeId]);
  async function apply(task: Task) {
    const asset = task.assets[0]; if (!asset || busy) return;
    setBusy(true); setError("");
    try { await onApply(task, asset); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "切换版本失败"); } finally { setBusy(false); }
  }
  function pane(index: number, setIndex: (index: number) => void) {
    const task = tasks[index]; const asset = task?.assets[0];
    return <div className="board-version-pane"><SelectField value={index} onChange={selected => setIndex(Number(selected))} ariaLabel="选择生成版本">{tasks.map((item, i) => <option key={item.id} value={i}>{formatTime(item.finishedAt || item.createdAt)} · {item.model}</option>)}</SelectField>
      {asset ? <div className="board-version-media">{asset.mimeType.startsWith("video/") ? <video src={api.assetUrl(asset.url)} controls preload="metadata" /> : asset.mimeType.startsWith("audio/") ? <audio src={api.assetUrl(asset.url)} controls preload="metadata" /> : <VersionImage key={asset.id} asset={asset} />}</div> : null}
      {task ? <><p title={task.prompt}>{task.prompt}</p><button type="button" className="secondary-button compact" disabled={busy} onClick={() => void apply(task)}>使用此版本</button>
        <button type="button" className="secondary-button compact" disabled={busy} onClick={() => {
          void navigator.clipboard.writeText(JSON.stringify({ model: task.model, prompt: task.prompt, parameters: task.inputParameters ?? task.effectiveParameters }, null, 2))
            .catch(() => setError("无法复制生成参数"));
        }}>复制生成参数</button></> : null}
    </div>;
  }
  return createPortal(<div className="board-versions-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}><section className="board-versions-dialog" role="dialog" aria-modal="true" aria-label="节点生成版本对比">
    <header><div><strong>生成版本对比</strong><small>按此节点的生成任务显示；切换只替换素材，保留当前提示词和参数。</small></div><button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label="关闭"><X size={16} /></button></header>
    {loading ? <p><LoadingIndicator variant="dots" size={24} /> 正在加载…</p> : tasks.length ? <div className="board-version-grid">{pane(left, setLeft)}{pane(Math.max(0, right), setRight)}</div> : <p>此节点还没有可对比的生成记录。上传的素材不会自动成为生成版本。</p>}
    {error ? <p role="alert" className="story-review-error">{error}</p> : null}
  </section></div>, document.body);
}
