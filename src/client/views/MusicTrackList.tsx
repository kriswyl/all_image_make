/**
 * 曲目列表：把一次生成的两首歌（或更多）当独立曲目管理。
 *
 * 之前是顶部两个同名 Tab，切歌要靠点 Tab——两首歌常常同名，用户分不清
 * 点的是哪首。现在每首一行，带封面、版本、模型、时长和状态，
 * 当前播放的那首有浅色底和动态频谱标识。
 *
 * 每行右侧是操作：收藏、下载、加入队列、重新生成。
 */
import { Pause, Download, Heart, ListPlus, RefreshCw } from "lucide-react";
import type { Asset, Task } from "../../shared/types";
import { api } from "../api";
import { LoadingIndicator } from "../ui/LoadingIndicator";
import { isSunoSong, sunoResultLabel, sunoTrackInfo } from "../../shared/suno";

import { clock } from "./MusicProgress";

export interface TrackRowProps {
  asset: Asset;
  task: Task;
  /** 这是第几首（1 起），用来在标题重复时区分 */
  index: number;
  active: boolean;
  playing: boolean;
  favorited: boolean;
  /** 这首歌的封面（缩略图失败时为空） */
  coverUrl?: string | null;
  onPlay: () => void;
  onToggleFavorite: () => void;
  onDownload: () => void;
  onAddToQueue: () => void;
  onRegenerate: () => void;
  downloading?: boolean;
}

export function TrackRow({
  asset, task, index, active, playing, favorited, coverUrl,
  onPlay, onToggleFavorite, onDownload, onAddToQueue, onRegenerate, downloading,
}: TrackRowProps) {
  const info = sunoTrackInfo(task, asset.remoteClipId);
  const model = sunoResultLabel(info) ?? task.model;
  const title = asset.title || `歌曲 ${index}`;
  // 版本编号：同一次生成的两首按顺序编号，让用户能说清「第二首」
  const version = `v${index}`;

  return (
    <div className={`music-track-row${active ? " is-active" : ""}`}>
      <button
        type="button"
        className="music-track-row-main"
        onClick={onPlay}
        aria-current={active ? "true" : undefined}
        aria-label={`${active && playing ? "暂停" : "播放"} ${title}`}
      >
        <span className="music-track-row-cover">
          {coverUrl ? <img src={api.assetUrl(coverUrl)} alt="" loading="lazy" /> : <span className="music-track-row-fallback" />}
          {active && playing ? <Pause size={18} className="music-playing-mark" aria-hidden="true" /> : null}
        </span>
        <span className="music-track-row-text">
          <span className="music-track-row-title">{title}</span>
          <span className="music-track-row-meta">
            <span className="music-track-row-version">{version}</span>
            <span>{model}</span>
            {asset.duration ? <span>{clock(asset.duration)}</span> : null}
          </span>
        </span>
      </button>
      <div className="music-track-row-actions">
        <button type="button" className={`icon-button${favorited ? " is-on" : ""}`} aria-label={favorited ? "取消收藏" : "收藏"}
          aria-pressed={favorited} title={favorited ? "取消收藏" : "收藏"} onClick={onToggleFavorite}>
          <Heart size={15} fill={favorited ? "currentColor" : "none"} />
        </button>
        <button type="button" className="icon-button" aria-label="下载" title="下载" onClick={onDownload} disabled={downloading}>
          {downloading ? <LoadingIndicator variant="dots" size={20} /> : <Download size={15} />}
        </button>
        <button type="button" className="icon-button" aria-label="加入播放队列" title="加入播放队列" onClick={onAddToQueue}>
          <ListPlus size={15} />
        </button>
        {isSunoSong(task, asset) ? (
          <button type="button" className="icon-button" aria-label="重新生成" title="重新生成" onClick={onRegenerate}>
            <RefreshCw size={15} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * 曲目列表容器。
 *
 * 收藏状态放在组件外（父级持有），这里只负责渲染和事件转发，
 * 这样切歌、删除素材时收藏不会丢。
 */
export function TrackList({ tracks, task, activeId, playing, favorites, covers, downloadingId, onPlay, onToggleFavorite, onDownload, onAddToQueue, onRegenerate }: {
  tracks: Asset[];
  task: Task;
  activeId?: string;
  playing: boolean;
  favorites: Set<string>;
  covers: Map<string, string | null>;
  downloadingId?: string;
  onPlay: (asset: Asset) => void;
  onToggleFavorite: (asset: Asset) => void;
  onDownload: (asset: Asset) => void;
  onAddToQueue: (asset: Asset) => void;
  onRegenerate: (asset: Asset) => void;
}) {
  return (
    <div className="music-track-list" role="list" aria-label="本次生成的曲目">
      {tracks.map((asset, index) => (
        <div key={asset.id} role="listitem">
          <TrackRow
            asset={asset}
            task={task}
            index={index + 1}
            active={asset.id === activeId}
            playing={playing}
            favorited={favorites.has(asset.id)}
            coverUrl={covers.get(asset.id)}
            downloading={downloadingId === asset.id}
            onPlay={() => onPlay(asset)}
            onToggleFavorite={() => onToggleFavorite(asset)}
            onDownload={() => onDownload(asset)}
            onAddToQueue={() => onAddToQueue(asset)}
            onRegenerate={() => onRegenerate(asset)}
          />
        </div>
      ))}
    </div>
  );
}
