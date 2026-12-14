/**
 * 自绘播放进度条。
 *
 * 原生 `<input type="range">` 的轨道、滑块和颜色都由浏览器画，和项目里
 * 其他自绘控件不是一套语言，而且没法在轨道上表达「已播 / 未播」的比例感。
 * 这里改成一个 `role="slider"` 的自绘轨道：
 *
 * - 轨道分两层：底轨（未播）+ 已播填充，播放位置一眼可读；
 * - 悬停时显示该位置的时间点，点击或拖拽跳转；
 * - 键盘仍然可用（←/→ 步进、Home/End 跳首尾），可访问性没有丢。
 *
 * 拖拽期间由组件自己接管位置，松开时才写回 `audio.currentTime`——
 * 否则 `timeupdate` 事件会在拖拽中途把滑块拽回去。
 */
import { useCallback, useEffect, useRef, useState } from "react";

export function clock(seconds: number) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  return Math.floor(safe / 60) + ":" + Math.floor(safe % 60).toString().padStart(2, "0");
}

/** 轨道高度很细，命中区域要放大，否则很难点中 */
const HIT_HEIGHT = 22;

export function MusicProgress({
  position,
  duration,
  disabled,
  onSeek,
  label = "播放进度",
}: {
  position: number;
  duration: number;
  disabled?: boolean;
  /** 松手或键盘步进时调用，参数是目标秒数 */
  onSeek: (seconds: number) => void;
  label?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  // 拖拽中的位置；null 表示没在拖拽，位置由外部 position 决定
  const [dragging, setDragging] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const playable = !disabled && duration > 0;
  const shown = dragging ?? Math.min(position, duration || position);
  const ratio = duration > 0 ? Math.min(1, Math.max(0, shown / duration)) : 0;
  const hoverRatio = hover !== null && duration > 0 ? Math.min(1, Math.max(0, hover / duration)) : null;

  /** 指针横坐标换算成秒数 */
  const secondsAt = useCallback((clientX: number) => {
    const element = track.current;
    if (!element || duration <= 0) return 0;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(duration, Math.max(0, ((clientX - rect.left) / rect.width) * duration));
  }, [duration]);

  // 拖拽要跟住指针，监听挂在 window 上——指针移出轨道也要继续跟随
  useEffect(() => {
    if (dragging === null) return;
    function onMove(event: PointerEvent) { setDragging(secondsAt(event.clientX)); }
    function onUp(event: PointerEvent) {
      const target = secondsAt(event.clientX);
      setDragging(null);
      onSeek(target);
    }
    function onCancel() { setDragging(null); }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [dragging, secondsAt, onSeek]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!playable) return;
    const step = duration > 120 ? 10 : 5;
    const current = dragging ?? position;
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next = Math.min(duration, current + step);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(0, current - step);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = duration;
    if (next === null) return;
    event.preventDefault();
    // 键盘步进时也要拦截冒泡：外层的播放器快捷键不认识 Home/End，
    // 但方向键会同时触发「快进快退」，这里已经在进度条上处理了就别再冒一层
    event.stopPropagation();
    onSeek(next);
  }

  return (
    <div
      ref={track}
      className={`music-progress${playable ? "" : " is-disabled"}${dragging !== null ? " is-dragging" : ""}`}
      role="slider"
      tabIndex={playable ? 0 : -1}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={`${clock(shown)} / ${clock(duration)}`}
      aria-disabled={!playable || undefined}
      style={{ height: HIT_HEIGHT }}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (!playable || event.button !== 0) return;
        // 阻止文本选择和默认拖拽行为，否则拖动时会选蓝一片
        event.preventDefault();
        event.currentTarget.focus();
        setDragging(secondsAt(event.clientX));
      }}
      onPointerMove={(event) => { if (playable) setHover(secondsAt(event.clientX)); }}
      onPointerLeave={() => setHover(null)}
    >
      <div className="music-progress-rail">
        <div className="music-progress-fill" style={{ transform: `scaleX(${ratio})` }} />
        {hoverRatio !== null && hoverRatio > ratio ? (
          <div className="music-progress-hover" style={{ transform: `scaleX(${hoverRatio})` }} />
        ) : null}
      </div>
      <div className="music-progress-thumb" style={{ insetInlineStart: `${ratio * 100}%` }} aria-hidden="true" />
      {hover !== null && playable ? (
        <span
          className="music-progress-tip"
          style={{ insetInlineStart: `${Math.min(1, Math.max(0, hover / duration)) * 100}%` }}
          aria-hidden="true"
        >
          {clock(hover)}
        </span>
      ) : null}
    </div>
  );
}
