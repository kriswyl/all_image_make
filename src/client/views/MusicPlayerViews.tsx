/**
 * 全局播放器的三种形态。
 *
 * 三者都只是 `music-player.ts` 那个引擎的**视图**：读同一份状态，
 * 谁也不自己创建 `<audio>`。所以完整播放器和迷你播放器可以同时挂在页面上，
 * 不会出现两个音源。
 *
 * - `MusicPlayerBar`  音乐页底部的完整播放器
 * - `MusicMiniPlayer` 其他工作区右下角的悬浮迷你播放器
 * - `MusicFullscreen` 全屏模式：大封面 + 沉浸歌词
 */
import { useEffect, useRef } from "react";
import {
  ChevronDown, Disc3, Download, Heart, ListMusic, Maximize2, Minimize2,
  Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward,
  Volume2, VolumeX, X,
} from "lucide-react";
import { api } from "../api";
import { musicPlayer, useMusicPlayer } from "../music-player";
import { clock, MusicProgress } from "./MusicProgress";
import { MusicLyrics } from "./MusicLyrics";
import { useCoverTone } from "./useCoverTone";
import type { Asset } from "../../shared/types";

function Cover({ asset, size = "small" }: { asset: Asset | null; size?: "small" | "large" }) {
  return (
    <div className={`music-player-cover is-${size}`}>
      {asset?.thumbUrl
        ? <img src={api.assetUrl(asset.thumbUrl)} alt="" />
        : <Disc3 size={size === "large" ? 48 : 18} aria-hidden="true" />}
    </div>
  );
}

function RepeatButton() {
  const { repeat } = useMusicPlayer();
  const label = repeat === "one" ? "单曲循环" : repeat === "all" ? "列表循环" : "不循环";
  return (
    <button type="button" className={`icon-button${repeat !== "off" ? " is-on" : ""}`}
      aria-label={label} title={label} onClick={musicPlayer.cycleRepeat}>
      {repeat === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
    </button>
  );
}

function VolumeControl() {
  const { volume, muted } = useMusicPlayer();
  const shown = muted ? 0 : volume;
  return (
    <div className="music-player-volume">
      <button type="button" className="icon-button" aria-label={muted ? "取消静音" : "静音"}
        title={muted ? "取消静音" : "静音"} onClick={musicPlayer.toggleMute}>
        {shown ? <Volume2 size={16} /> : <VolumeX size={16} />}
      </button>
      <input type="range" min={0} max={1} step={0.01} value={shown}
        aria-label="音量" aria-valuetext={Math.round(shown * 100) + "%"}
        onChange={(event) => musicPlayer.setVolume(Number(event.target.value))} />
    </div>
  );
}

/** 完整播放器：音乐页底部 */
export function MusicPlayerBar({
  favorites, onToggleFavorite, onDownload, onOpenFullscreen, onOpenQueue, lyricsVisible, onToggleLyrics,
}: {
  favorites: Set<string>;
  onToggleFavorite: (asset: Asset) => void;
  onDownload: (asset: Asset) => void;
  onOpenFullscreen: () => void;
  onOpenQueue: () => void;
  lyricsVisible: boolean;
  onToggleLyrics: () => void;
}) {
  const player = useMusicPlayer();
  const track = player.track;
  const favorited = track ? favorites.has(track.id) : false;
  const playLabel = player.playing ? "暂停" : "播放";

  return (
    <footer className="music-player-bar" aria-label="音乐播放控制">
      <div className="music-player-left">
        <Cover asset={track} />
        <div className="music-player-title">
          <strong>{track?.title || "暂无歌曲"}</strong>
          <small>{track?.tags || ""}</small>
        </div>
        <button type="button" className={`icon-button${favorited ? " is-on" : ""}`} disabled={!track}
          aria-label={favorited ? "取消收藏" : "收藏"} aria-pressed={favorited} title={favorited ? "取消收藏" : "收藏"}
          onClick={() => track && onToggleFavorite(track)}>
          <Heart size={16} fill={favorited ? "currentColor" : "none"} />
        </button>
        <button type="button" className="icon-button" disabled={!track} aria-label="下载" title="下载"
          onClick={() => track && onDownload(track)}><Download size={16} /></button>
      </div>

      <div className="music-player-center">
        <div className="music-player-buttons">
          <button type="button" className={`icon-button${player.shuffle ? " is-on" : ""}`}
            aria-label="随机播放" aria-pressed={player.shuffle} title="随机播放" onClick={musicPlayer.toggleShuffle}>
            <Shuffle size={16} />
          </button>
          <button type="button" className="icon-button" aria-label="上一首" title="上一首" onClick={musicPlayer.previous}>
            <SkipBack size={17} />
          </button>
          <button type="button" className="music-play-button is-primary" aria-label={playLabel} title={playLabel}
            disabled={!track} onClick={musicPlayer.toggle}>
            {player.playing ? <Pause size={17} /> : <Play size={17} />}
          </button>
          <button type="button" className="icon-button" aria-label="下一首" title="下一首" onClick={musicPlayer.next}>
            <SkipForward size={17} />
          </button>
          <RepeatButton />
        </div>
        <div className="music-player-progress">
          <span className="music-play-time">{clock(player.position)}</span>
          <MusicProgress position={player.position} duration={player.duration} disabled={!track} onSeek={musicPlayer.seek} label="播放进度" />
          <span className="music-play-time">{clock(player.duration)}</span>
        </div>
      </div>

      <div className="music-player-right">
        <VolumeControl />
        <button type="button" className={`icon-button${lyricsVisible ? " is-on" : ""}`}
          aria-label={lyricsVisible ? "隐藏歌词" : "显示歌词"} aria-pressed={lyricsVisible}
          title={lyricsVisible ? "隐藏歌词" : "显示歌词"} onClick={onToggleLyrics}>
          <span className="music-player-lyric-glyph" aria-hidden="true">词</span>
        </button>
        <button type="button" className="icon-button" aria-label="播放队列" title="播放队列" onClick={onOpenQueue}>
          <ListMusic size={16} />
        </button>
        <button type="button" className="icon-button" disabled={!track} aria-label="全屏" title="全屏" onClick={onOpenFullscreen}>
          <Maximize2 size={16} />
        </button>
      </div>
    </footer>
  );
}

/**
 * 迷你播放器：切到其他工作区时的悬浮形态。
 *
 * 只在「有歌在播」且「用户没手动隐藏」时出现，不占正文空间。
 * 隐藏按钮只是收起 UI，**不停止播放**。
 */
export function MusicMiniPlayer({ onExpand }: { onExpand: () => void }) {
  const player = useMusicPlayer();
  if (!player.track || player.miniHidden) return null;
  const playLabel = player.playing ? "暂停" : "播放";

  return (
    <aside className="music-mini-player" aria-label="音乐播放（迷你）">
      <button type="button" className="music-mini-main" onClick={onExpand} title="回到音乐工作区">
        <Cover asset={player.track} />
        <span className="music-mini-title">
          <strong>{player.track.title || "未命名歌曲"}</strong>
          <small>{clock(player.position)} / {clock(player.duration)}</small>
        </span>
      </button>
      <div className="music-mini-actions">
        <button type="button" className="icon-button" aria-label={playLabel} title={playLabel} onClick={musicPlayer.toggle}>
          {player.playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button type="button" className="icon-button" aria-label="下一首" title="下一首" onClick={musicPlayer.next}>
          <SkipForward size={16} />
        </button>
        <button type="button" className="icon-button" aria-label="展开" title="展开" onClick={onExpand}>
          <ChevronDown size={16} />
        </button>
        <button type="button" className="icon-button" aria-label="隐藏迷你播放器（音乐继续播放）"
          title="隐藏（音乐继续播放）" onClick={() => musicPlayer.setMiniHidden(true)}>
          <X size={16} />
        </button>
      </div>
      {/* 进度条压在迷你播放器底部，不占额外空间 */}
      <div className="music-mini-progress" aria-hidden="true">
        <div style={{ transform: `scaleX(${player.duration > 0 ? Math.min(1, player.position / player.duration) : 0})` }} />
      </div>
    </aside>
  );
}

/** 全屏音乐模式：大封面 + 沉浸歌词 */
export function MusicFullscreen({ onClose }: { onClose: () => void }) {
  const player = useMusicPlayer();
  const track = player.track;
  const tone = useCoverTone(track?.thumbUrl ? api.assetUrl(track.thumbUrl) : null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  // Esc 退出；打开时锁住背景滚动，否则背景会跟着滚
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.stopPropagation(); close.current(); return; }
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.getAttribute("role") === "slider")) return;
      if (event.key === " ") { event.preventDefault(); musicPlayer.toggle(); }
      else if (event.key === "ArrowRight") { event.preventDefault(); musicPlayer.seek(musicPlayer.snapshot().position + 5); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); musicPlayer.seek(musicPlayer.snapshot().position - 5); }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  if (!track) return null;
  const playLabel = player.playing ? "暂停" : "播放";

  return (
    <div
      className="music-fullscreen"
      role="dialog"
      aria-modal="true"
      aria-label="全屏音乐模式"
      tabIndex={-1}
      ref={panel}
    >
      <button type="button" className="music-fullscreen-close icon-button" aria-label="退出全屏" title="退出全屏（Esc）" onClick={onClose}>
        <Minimize2 size={18} />
      </button>

      <div className="music-fullscreen-body" style={tone}>
        <div className="music-fullscreen-cover">
          <Cover asset={track} size="large" />
          <h2>{track.title || "未命名歌曲"}</h2>
          {track.tags ? <p>{track.tags}</p> : null}
        </div>
        <div className="music-fullscreen-lyrics">
          <MusicLyrics
            key={track.id}
            lyrics={track.lyrics}
            timedLyrics={track.timedLyrics}
            currentTime={player.position}
            onSeek={musicPlayer.seek}
          />
        </div>
      </div>

      <div className="music-fullscreen-controls">
        <div className="music-player-buttons">
          <button type="button" className={`icon-button${player.shuffle ? " is-on" : ""}`}
            aria-label="随机播放" aria-pressed={player.shuffle} onClick={musicPlayer.toggleShuffle}><Shuffle size={17} /></button>
          <button type="button" className="icon-button" aria-label="上一首" onClick={musicPlayer.previous}><SkipBack size={19} /></button>
          <button type="button" className="music-play-button is-primary" aria-label={playLabel} onClick={musicPlayer.toggle}>
            {player.playing ? <Pause size={19} /> : <Play size={19} />}
          </button>
          <button type="button" className="icon-button" aria-label="下一首" onClick={musicPlayer.next}><SkipForward size={19} /></button>
          <RepeatButton />
        </div>
        <div className="music-player-progress">
          <span className="music-play-time">{clock(player.position)}</span>
          <MusicProgress position={player.position} duration={player.duration} onSeek={musicPlayer.seek} label="播放进度（全屏）" />
          <span className="music-play-time">{clock(player.duration)}</span>
        </div>
      </div>
    </div>
  );
}

export function MusicQueue({ onClose }: { onClose: () => void }) {
  const { track, queue } = useMusicPlayer();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} className="music-queue" aria-label="播放队列" onCancel={onClose}>
      <header><strong>播放队列 · {queue.length}</strong>
        <button type="button" className="icon-button" aria-label="关闭队列" onClick={onClose}><X size={16} /></button>
      </header>
      {!queue.length && <p>从曲目列表加入歌曲</p>}
      {queue.map(item => (
        <div key={item.id}>
          <button type="button" className="music-queue-item" aria-current={track?.id === item.id}
            onClick={() => { musicPlayer.playTrack(item); onClose(); }}>{item.title || item.fileName}</button>
          <button type="button" className="icon-button" aria-label="移出队列" disabled={item.id === track?.id}
            onClick={() => musicPlayer.removeFromQueue(item.id)}><X size={14} /></button>
        </div>
      ))}
    </dialog>
  );
}
