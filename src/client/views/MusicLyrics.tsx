/**
 * 歌词渲染。
 *
 * ## 三级降级，不伪造同步
 *
 * 1. 有 `timedLyrics`（渠道给的逐句时间戳）→ 逐句高亮 + 自动跟随 + 点击跳转。
 * 2. 只有纯文本 `lyrics` → 静态沉浸式歌词，按段落排版。
 * 3. 什么都没有 → 一句占位提示。
 *
 * **刻意不做的事**：按歌曲时长均分歌词去「猜」时间。Suno 返回的歌词没有
 * 时间戳，均分出来的同步是假的——前奏和间奏会被算进第一句或最后一句，
 * 高亮和唱词对不上，比完全不亮更糟。
 *
 * 时间轴一律以 `audio.currentTime` 为基准（由调用方传入），不在这里自己计时。
 */
import { useEffect, useMemo, useRef, type Ref } from "react";
import { X } from "lucide-react";
import { activeLineIndex, type TimedLyrics } from "../../shared/lyrics-timing";

const SECTION_LABELS = new Map([
  ["intro", "前奏"],
  ["verse", "主歌"],
  ["pre-chorus", "预副歌"],
  ["chorus", "副歌"],
  ["post-chorus", "后副歌"],
  ["hook", "记忆点"],
  ["refrain", "叠句"],
  ["bridge", "桥段"],
  ["interlude", "间奏"],
  ["instrumental", "器乐段"],
  ["breakdown", "过渡段"],
  ["solo", "独奏"],
  ["outro", "尾奏"],
]);
const LOCAL_SECTION_LABELS = new Set(SECTION_LABELS.values());

function sectionLabel(line: string) {
  const marker = /^\[([^\[\]]+)\]$/.exec(line.trim())?.[1];
  if (!marker) return;
  const [, name, number] = /^(.*?)(?:\s*(\d+))?$/.exec(marker.trim()) ?? [];
  const key = name?.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (!key) return;
  const label = SECTION_LABELS.get(key) ?? (LOCAL_SECTION_LABELS.has(key) ? key : undefined);
  if (label) return number ? label + " " + number : label;
}

interface PlainLine {
  text: string;
  section?: string;
  stanzaStart?: boolean;
}

/** 纯文本歌词按行拆开，段落标签单独记在它后面第一行上 */
function parsePlainLyrics(lyrics: string): PlainLine[] {
  const lines: PlainLine[] = [];
  let section: string | undefined;
  let stanzaStart = false;
  for (const raw of lyrics.split(/\r\n?|\n/)) {
    const label = sectionLabel(raw);
    if (label) { section = label; stanzaStart = true; continue; }
    if (!raw.trim()) { stanzaStart = true; continue; }
    lines.push({ text: raw, section, stanzaStart: stanzaStart && lines.length > 0 });
    stanzaStart = false;
  }
  return lines;
}

export function MusicLyrics({
  lyrics,
  timedLyrics,
  currentTime,
  onSeek,
}: {
  lyrics?: string | null;
  /** 渠道给的逐句时间轴；有它才做高亮，没有就是静态歌词 */
  timedLyrics?: TimedLyrics | null;
  /** 播放位置（秒）。只在有时间轴时用于高亮 */
  currentTime?: number;
  /** 点击某一句时跳到它的开始时间；不传则歌词不可点 */
  onSeek?: (seconds: number) => void;
}) {
  // 有时间轴就按时间轴渲染（它的文本已经是最终歌词），否则退回纯文本
  const timed = timedLyrics?.lines.length ? timedLyrics : null;
  const plain = useMemo(() => (timed ? [] : parsePlainLyrics(lyrics ?? "")), [timed, lyrics]);
  const active = useRef<HTMLParagraphElement>(null);

  const activeIndex = timed && currentTime != null ? activeLineIndex(timed.lines, currentTime) : -1;

  // 跟着当前句滚动，但只在容器内部滚，不要带动整个页面
  useEffect(() => {
    if (activeIndex < 0) return;
    const element = active.current;
    if (!element) return;
    const container = element.closest(".music-lyrics-text");
    if (!(container instanceof HTMLElement) || !container.clientHeight) return;
    const line = element.getBoundingClientRect();
    const viewport = container.getBoundingClientRect();
    const target = container.scrollTop + line.top - viewport.top - (container.clientHeight - line.height) / 2;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({ top: Math.max(0, target), behavior: reducedMotion ? "instant" : "smooth" });
  }, [activeIndex]);

  if (!timed && !plain.length) {
    return <p className="music-no-lyrics is-placeholder">这首歌没有可显示的歌词</p>;
  }

  return (
    <div
      className={`music-lyrics-text${timed ? " is-synced" : ""}`}
      role="region"
      aria-label="歌词正文"
      tabIndex={0}
    >
      <div className="music-lyrics-sheet">
        {timed
          ? timed.lines.map((line, index) => (
            <p
              key={index}
              ref={index === activeIndex ? active : undefined}
              className={`music-lyric-line${index === activeIndex ? " is-active" : ""}${index < activeIndex ? " is-past" : ""}${onSeek ? " is-clickable" : ""}`}
              onClick={onSeek ? () => onSeek(line.startS) : undefined}
            >
              {line.text}
            </p>
          ))
          : plain.map((line, index) => (
            <p key={index} className={`music-lyric-line${line.stanzaStart ? " is-stanza-start" : ""}`}>
              {line.section && line.section !== plain[index - 1]?.section ? (
                <span className="music-lyric-label">{line.section}</span>
              ) : null}
              {line.text}
            </p>
          ))}
      </div>
    </div>
  );
}

export function MusicLyricsDialog({ dialogRef, title, label, lyrics, timedLyrics, currentTime, onSeek }: {
  dialogRef: Ref<HTMLDialogElement>;
  title: string;
  label: string;
  lyrics?: string | null;
  timedLyrics?: TimedLyrics | null;
  currentTime?: number;
  onSeek?: (seconds: number) => void;
}) {
  return (
    <dialog ref={dialogRef} className="music-lyrics-dialog" aria-label={label}>
      <header>
        <h3>{title}</h3>
        <form method="dialog">
          <button className="icon-button" aria-label="关闭歌词"><X size={18} /></button>
        </form>
      </header>
      <MusicLyrics lyrics={lyrics} timedLyrics={timedLyrics} currentTime={currentTime} onSeek={onSeek} />
    </dialog>
  );
}
