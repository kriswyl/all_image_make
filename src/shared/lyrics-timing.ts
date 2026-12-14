/**
 * 歌词时间轴。
 *
 * ## 为什么单独一个文件
 *
 * 时间戳歌词要同时被三处用到：服务端解析渠道响应、数据库存取、前端渲染。
 * 放在 `shared/` 是为了让这三处共用同一份结构定义。
 *
 * ## 逐句还是逐字
 *
 * Suno 系的对齐接口返回的是**逐词**（或逐片段）时间戳，一句歌词常被拆成
 * 好几段。这里统一收敛成**逐句**：一句的时间取它第一个片段的 `startS`。
 *
 * 之所以不保留逐字：逐字高亮对时间精度要求极高，而文档明确写了
 * 「生成的逐词时间戳本身有偏差」（重唱、和声、说唱、长音都会漂）。
 * 逐句高亮能容忍几百毫秒的误差，逐字不能——宁可少做，不做假的。
 *
 * `words` 字段仍然保留原始片段，给未来要做逐字高亮时用，不必重新取数。
 */

/** 一个对齐片段：Suno 系接口返回的最小单位，一个词或一段结构标记 */
export interface AlignedWord {
  /** 片段文本；可能自带换行（一句结束带 `\n`，段落间带 `\n\n`） */
  word: string;
  /** 起始时间（秒） */
  startS: number;
  /** 结束时间（秒） */
  endS: number;
  /** 渠道是否认为这一片段对齐成功；失败的要丢弃，否则会带偏整句的时间 */
  success?: boolean;
}

/** 一句歌词及其时间范围 */
export interface TimedLyricLine {
  /** 这一句的文本（已去掉结构标记和纯空白） */
  text: string;
  /** 起始时间（秒）；取该句第一个有效片段的 startS */
  startS: number;
  /** 结束时间（秒）；取该句最后一个有效片段的 endS */
  endS: number;
  /** 这一句的原始对齐片段，逐字高亮时用 */
  words?: AlignedWord[];
}

/** 一首歌的时间轴歌词 */
export interface TimedLyrics {
  /**
   * 时间轴来自哪里。
   * - `generated`：生成接口的响应里直接带时间戳
   * - `aligned`：事后调渠道的对齐接口拿到的
   * 两者前端行为一致，留着只是为了排查问题时能分清。
   */
  source: "generated" | "aligned";
  lines: TimedLyricLine[];
}

/**
 * 结构标记与器乐描述。
 *
 * 对齐接口会把 `[Verse]`、`[Intro]`、`Instrumental: soft piano` 这类内容
 * 连同时间戳一起返回。它们不是歌词，展示时必须滤掉，否则用户会看到
 * 「[Verse]」在屏幕上跟着滚动。
 */
const MARKER = /^\[[^\]]*\]$/;
const INSTRUMENTAL = /^Instrumental\s*:/i;

function isMarker(text: string) {
  return MARKER.test(text) || INSTRUMENTAL.test(text);
}

/**
 * 把渠道返回的对齐片段收敛成逐句时间轴。
 *
 * 片段的 `word` 自带换行：一句结束带 `\n`，段落之间带 `\n\n`。
 * 所以做法是先把所有片段按顺序拼起来，再按 `\n` 切行，
 * 每行的时间取它第一个片段的开始时间。
 *
 * 滤掉三类内容：纯空白、结构标记（`[Verse]`）、器乐描述。
 * 时间戳非数字的片段也丢掉——渠道偶尔会返回 `null`，不能让它污染时间轴。
 */
export function buildTimedLyrics(segments: unknown, source: TimedLyrics["source"]): TimedLyrics | null {
  if (!Array.isArray(segments) || !segments.length) return null;

  const lines: TimedLyricLine[] = [];
  let current: { text: string; words: AlignedWord[] } | null = null;

  function flush() {
    if (!current) return;
    const text = current.text.trim();
    // 只保留有实际文字、且不是结构标记的行
    if (text && !isMarker(text)) {
      const first = current.words[0]!;
      const last = current.words[current.words.length - 1]!;
      lines.push({ text, startS: first.startS, endS: last.endS, words: current.words });
    }
    current = null;
  }

  for (const raw of segments) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    // 兼容两种字段命名：startS/start_s、endS/end_s、palign/p_align
    const startS = typeof item.startS === "number" ? item.startS : typeof item.start_s === "number" ? item.start_s : null;
    const endS = typeof item.endS === "number" ? item.endS : typeof item.end_s === "number" ? item.end_s : null;
    const word = typeof item.word === "string" ? item.word : "";
    if (startS === null || endS === null || !Number.isFinite(startS) || !Number.isFinite(endS)) continue;
    // 渠道明确标记对齐失败的片段不带进来
    if (item.success === false || startS < 0 || endS < startS) continue;
    if (!word && typeof item.text === "string") {
      flush();
      const text = item.text.trim();
      if (text && !isMarker(text)) lines.push({ text, startS, endS });
      continue;
    }

    const parts = word.split("\n");
    parts.forEach((part, index) => {
      // 第一个分段之前的内容接在当前行后面；之后每段都另起一行
      if (index > 0) flush();
      if (!part) return;
      current ??= { text: "", words: [] };
      current.text += part;
      current.words.push({ word: part, startS, endS, success: item.success !== false });
    });
  }
  flush();

  // 一句都没收敛出来（纯器乐、或者响应格式不对）就当没有时间轴
  lines.sort((a, b) => a.startS - b.startS);
  return lines.length ? { source, lines } : null;
}

/**
 * 找到当前时间对应的那一句。
 *
 * 找不到时返回 -1：前奏阶段时间早于第一句、或间奏阶段落在两句之间，
 * 这两种情况都不该高亮任何一句——高亮错了比不高亮更糟。
 */
export function activeLineIndex(lines: TimedLyricLine[], time: number): number {
  if (!lines.length) return -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    // 倒着找：只要「这一句已经开始」且「下一句还没开始」就是它。
    // 这样间奏期间（两句之间的空档）会停在上一句，而不是跳到下一句。
    if (time >= lines[index]!.startS) return index;
  }
  return -1;
}
