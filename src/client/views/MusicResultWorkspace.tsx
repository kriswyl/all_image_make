import { useWorkspaceActive } from "../WorkspaceSurface";
/**
 * 音乐试听工作区。
 *
 * 布局：左侧大封面 + 歌名，右侧大字号歌词，下方是本次生成的曲目列表。
 * 播放完全交给全局引擎（`music-player.ts`），这里只负责展示——
 * 所以切到别的页面音乐不会断，也不会出现两个播放器同时响。
 *
 * 这一层刻意**不再持有** `<audio>` 元素：上一版每首歌渲染一个 `<audio>`，
 * 播放状态散在组件里，切页面靠 `WorkspaceSurface` 隐藏而不卸载才没断。
 */
import { useMemo, useRef, useState } from "react";
import { Disc3, Ellipsis, History } from "lucide-react";
import type { Asset, Task } from "../../shared/types";
import { isSunoSong, type SunoSourceSelection } from "../../shared/suno";
import { api } from "../api";
import type { Toast } from "../app-shared";
import { GenerationActivity, StatusBadge, statusLabels, terminalStatuses } from "../task-ui";
import { musicPlayer, useMusicPlayer } from "../music-player";
import { MusicLyrics } from "./MusicLyrics";
import { clock } from "./MusicProgress";
import { TrackList } from "./MusicTrackList";
import { useCoverTone } from "./useCoverTone";

type MusicResultProps = {
  task: Task | null;
  tasks: Task[];
  versionLabel?: string;
  lyricsVisible?: boolean;
  onDiagnostics: (task: Task) => void;
  onTask: (task: Task) => void;
  onSelectTask: (task: Task) => void;
  onUseTrack: (selection: SunoSourceSelection) => void;
  onToast: (kind: Toast["kind"], message: string) => void;
  /** 收藏的素材 id；由上层持有，切任务不会丢 */
  favorites: Set<string>;
  onToggleFavorite: (asset: Asset) => void;
};

export function MusicResultWorkspace({
  task, tasks, versionLabel, lyricsVisible = true, onDiagnostics, onTask, onSelectTask, onUseTrack, onToast, favorites, onToggleFavorite,
}: MusicResultProps) {
  const player = useMusicPlayer();
  const [downloadId, setDownloadId] = useState<string>();
  const [taskActionId, setTaskActionId] = useState<string>();
  const historyRef = useRef<HTMLDetailsElement>(null);

  const tracks = useMemo(
    () => task?.assets.filter((asset) => asset.mimeType.startsWith("audio/")) ?? [],
    [task],
  );
  const busy = Boolean(task && !terminalStatuses.includes(task.status));
  const failed = task?.status === "failed" || task?.status === "expired";
  const timedOut = task?.errorCode === "VIDEO_TIMEOUT";

  // 当前曲目：优先跟着播放引擎走，没有在播的就退回本次生成的第一首
  const playingTrack = player.track && tracks.some((item) => item.id === player.track!.id) ? player.track : null;
  const shown = playingTrack ?? tracks[0] ?? null;
  const coverUrl = shown?.thumbUrl ?? null;
  const active = useWorkspaceActive();
  const tone = useCoverTone(active && coverUrl ? api.assetUrl(coverUrl) : null);
  const recent = tasks.slice(0, 8);

  // 封面图缓存：给曲目列表用，避免每行都去算一遍
  const covers = useMemo(() => new Map(tracks.map((asset) => [asset.id, asset.thumbUrl ?? null])), [tracks]);

  // 换任务时把队列换成这次的曲目，播放引擎不动（同一首歌继续播）
  function playAsset(asset: Asset) {
    // 点当前正在播的那首 = 暂停/继续；点别的 = 切过去
    if (player.track?.id === asset.id) { musicPlayer.toggle(); return; }
    musicPlayer.playTrack(asset, player.queue.some(item => item.id === asset.id) ? undefined : tracks);
  }

  async function download(asset: Asset) {
    setDownloadId(asset.id);
    try {
      if (await api.downloadAsset(asset)) onToast("success", "音乐已保存");
    } catch (error) {
      onToast("error", error instanceof Error ? error.message : "下载失败");
    } finally {
      setDownloadId(undefined);
    }
  }

  async function updateTask(current: Task, action: "cancel" | "continue") {
    setTaskActionId(current.id);
    try {
      const updated = await (action === "cancel" ? api.cancel(current.id) : api.continueTaskQuery(current.id));
      onTask(updated);
      if (action === "continue") onToast("success", "已继续查询原任务");
    } catch (error) {
      onToast("error", error instanceof Error ? error.message : action === "cancel" ? "取消失败" : "继续查询失败");
    } finally {
      setTaskActionId(undefined);
    }
  }

  const emptyTitle = !task ? "等待生成"
    : busy ? statusLabels[task.status]
    : timedOut ? "查询已暂停"
    : task.status === "succeeded" ? "本次没有可播放的歌曲"
    : statusLabels[task.status];

  if (!active) return null;
  return (
    <section
      className="result-panel music-result-workbench"
      aria-label="音乐生成结果"
    >

      <header className="music-result-header">
        <h2><Disc3 size={16} />生成结果 {tracks.length ? <small>{tracks.length} 首</small> : null}</h2>
        {task && (!shown || task.status !== "succeeded") ? <StatusBadge status={task.status} /> : null}
        <div className="music-result-actions">
          {recent.length ? (
            <details ref={historyRef} className="music-menu">
              <summary className="music-choice"><History size={14} />最近生成</summary>
              <div className="music-menu-content music-history-list" aria-label="最近音乐任务">
                {recent.map((item) => {
                  const first = item.assets.find((asset) => asset.mimeType.startsWith("audio/"));
                  return (
                    <button key={item.id} type="button" aria-current={item.id === task?.id ? "true" : undefined}
                      title={item.prompt} onClick={() => {
                        if (historyRef.current) historyRef.current.open = false;
                        if (item.id === task?.id) return;
                        onSelectTask(item);
                      }}>
                      <span className="music-track-row-cover">
                        {first?.thumbUrl ? <img src={api.assetUrl(first.thumbUrl)} alt="" loading="lazy" /> : <span className="music-track-row-fallback" />}
                      </span>
                      <span>
                        <strong>{first?.title || item.prompt || "音乐任务"}</strong>
                        <small>{statusLabels[item.status]}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </details>
          ) : null}
          {task ? (
            <details className="music-menu">
              <summary className="icon-button" aria-label="更多操作"><Ellipsis size={17} /></summary>
              <div className="music-menu-content">
                {shown && isSunoSong(task, shown) ? (["cover", "mashup"] as const).map(mode => (
                  <button key={mode} type="button" onClick={event => {
                    event.currentTarget.closest("details")?.removeAttribute("open");
                    onUseTrack({ mode, task, asset: shown });
                  }}>{mode === "cover" ? "翻唱" : "混音"}</button>
                )) : null}
                <button type="button" onClick={(event) => {
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  onDiagnostics(task);
                }}>查看诊断</button>
                {busy ? (
                  <button type="button" disabled={Boolean(taskActionId)}
                    onClick={() => void updateTask(task, "cancel")}>取消任务</button>
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
      </header>

      <div className="music-result-content">
        {/* 沉浸试听区：封面在左，歌词在右 */}
        <div className={`music-stage${lyricsVisible ? "" : " is-lyrics-hidden"}`} style={tone}>
          <div className="music-stage-layout">
            <div className="music-stage-cover">
              {busy && task && !shown ? (
                <div className="music-workbench-cover is-large"><GenerationActivity status={task.status} size={72} /></div>
              ) : (
                <div className="music-workbench-cover is-large">
                  {coverUrl ? <img src={api.assetUrl(coverUrl)} alt="" /> : <div className="music-record"><Disc3 size={34} aria-hidden="true" /></div>}
                </div>
              )}
              <div className="music-stage-info">
                <h3>{shown ? shown.title || "未命名歌曲" : emptyTitle}</h3>
                {shown ? (
                  <p className="music-stage-meta">
                    <span>{versionLabel ? `请求版本 ${versionLabel}` : task?.model}</span>
                    {playingTrack && player.duration > 0 ? <span>{clock(player.duration)}</span> : shown.duration ? <span>{clock(shown.duration)}</span> : null}
                  </p>
                ) : !task ? <p className="music-stage-meta">生成完成后可在这里试听。</p> : null}
                {shown?.tags ? <p className="music-stage-tags" title={shown.tags}>{shown.tags}</p> : null}
              </div>
            </div>

            {lyricsVisible ? <div className="music-stage-lyrics">
              {shown ? (
                <MusicLyrics
                  key={shown.id}
                  lyrics={shown.lyrics}
                  timedLyrics={shown.timedLyrics}
                  currentTime={playingTrack ? player.position : undefined}
                  onSeek={playingTrack ? musicPlayer.seek : undefined}
                />
              ) : (
                <p className="music-no-lyrics is-placeholder">生成歌曲后在这里查看歌词</p>
              )}
            </div> : null}
          </div>
        </div>

        {busy && task ? (
          <div className="music-task-note" role="status">
            {shown ? <span className="music-task-dot" /> : null}
            <span>{statusLabels[task.status]}</span>
            {task.progress != null ? <progress value={task.progress} max={100} aria-label="生成进度" /> : null}
          </div>
        ) : null}
        {failed && task ? (
          <div className="music-task-note is-error" role="status">
            {task.errorMessage ? <span>{task.errorMessage}</span> : null}
            {timedOut ? <button type="button" className="secondary-button" disabled={Boolean(taskActionId)}
              onClick={() => void updateTask(task, "continue")}>继续查询</button> : null}
          </div>
        ) : null}
        {player.error ? <p className="music-play-error" role="status">{player.error}</p> : null}

        {/* 曲目列表：一次生成的两首各自成行 */}
        {task && tracks.length ? (
          <TrackList
            tracks={tracks}
            task={task}
            activeId={playingTrack?.id ?? shown?.id}
            playing={Boolean(playingTrack && player.playing)}
            favorites={favorites}
            covers={covers}
            downloadingId={downloadId}
            onPlay={playAsset}
            onToggleFavorite={onToggleFavorite}
            onDownload={(asset) => void download(asset)}
            onAddToQueue={(asset) => { musicPlayer.addToQueue(asset); onToast("success", "已加入播放队列"); }}
            onRegenerate={(asset) => onUseTrack({ mode: "cover", task, asset })}
          />
        ) : null}
      </div>
    </section>
  );
}
