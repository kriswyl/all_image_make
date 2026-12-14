/**
 * 歌词时间轴的渠道适配层（降级策略的第二级）。
 *
 * ## 为什么单独一层
 *
 * 生成响应里通常只有纯文本歌词（第一级已经处理了「响应里直接带时间戳」的情况）。
 * 要拿到逐句时间，得**另外**调一次渠道的对齐接口。而各家音乐模型的这个接口
 * 路径、参数、响应格式都不一样，所以把它收在这一层：
 * 上层只问「这首歌能拿到时间轴吗」，不关心是哪家、怎么调。
 *
 * 将来接别的音乐生成模型，只需要在这里加一个 provider。
 *
 * ## 现状
 *
 * 语布当前用的是自家中转（`api.tiantoken.com`），它的对齐接口路径和响应格式
 * **尚未确认**。所以这里先只声明能力形状，`lyricsAlignSpec` 返回 null 表示
 * 「这家渠道没接对齐能力」——上层会降级到静态歌词，不会去瞎猜一个端点。
 *
 * 确认接口后，在 `lyricsAlignSpec` 里补上对应的 spec 即可，
 * 上层和前端都不用改。
 */
import type { DbChannel } from "./db.js";
import { buildTimedLyrics, type TimedLyrics } from "../shared/lyrics-timing.js";
import { applyAuth } from "./adapters.js";
import { joinEndpoint, safeFetch } from "./security.js";

/**
 * 一个渠道的对齐接口描述。
 *
 * 描述成数据而不是写死代码，是因为各家的差异只在「路径 / 参数名 / 取哪一段响应」
 * 这三处，流程本身是一样的：POST 拿 JSON，在里面找到片段数组。
 */
interface LyricsAlignSpec {
  /** 相对渠道 baseUrl 的路径 */
  path: string;
  /** 请求体；`{ taskId }` / `{ audioId }` 会被替换成真实值 */
  body: (taskId: string, audioId: string) => Record<string, unknown>;
  /** 从响应里取出对齐片段数组；各家嵌套层级不同 */
  extract: (payload: unknown) => unknown;
}

/**
 * 各渠道的对齐接口表。
 *
 * 语布自家中转（`suno-music`）的对齐接口**待确认**，所以这里暂时是空的。
 * 确认后按下面的形状补一条即可，例如：
 *
 * ```ts
 * "suno-music": {
 *   path: "/api/lyrics/timeline",
 *   body: (taskId, audioId) => ({ taskId, audioId }),
 *   extract: (payload) => payload,          // 响应本身就是数组
 * },
 * ```
 */
const LYRICS_ALIGN_SPECS: Record<string, LyricsAlignSpec> = {};

/** 这个渠道接了歌词对齐吗？没接就返回 null，上层降级成静态歌词 */
export function lyricsAlignSpec(adapterType: string): LyricsAlignSpec | null {
  return Object.hasOwn(LYRICS_ALIGN_SPECS, adapterType) ? LYRICS_ALIGN_SPECS[adapterType]! : null;
}

/** 对齐请求超时：这是一次附加请求，不该拖住主流程 */
const ALIGN_TIMEOUT_MS = 20_000;

/**
 * 向渠道要一首歌的歌词时间轴。
 *
 * 任何失败（渠道不支持、接口报错、格式不认识、超时）都返回 null，
 * 由调用方降级成静态歌词。**不抛错**——时间轴是锦上添花，
 * 不能因为它拿不到就让整首歌不可用。
 */
export async function fetchTimedLyrics(
  channel: DbChannel,
  key: string,
  taskId: string,
  audioId: string,
): Promise<TimedLyrics | null> {
  const spec = lyricsAlignSpec(channel.adapterType);
  if (!spec || !audioId) return null;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const url = applyAuth(joinEndpoint(channel.baseUrl, spec.path), headers, channel, key);

  try {
    const response = await safeFetch(
      url,
      {
        method: "POST",
        headers,
        body: JSON.stringify(spec.body(taskId, audioId)),
        signal: AbortSignal.timeout(ALIGN_TIMEOUT_MS),
      },
      { allowPrivateNetwork: channel.allowPrivateNetwork },
    );
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    return buildTimedLyrics(spec.extract(payload), "aligned");
  } catch {
    // 对齐是附加能力：网络问题、渠道没这个接口、返回的不是 JSON，都当没有
    return null;
  }
}
