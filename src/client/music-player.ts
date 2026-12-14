/**
 * 全局音频播放引擎。
 *
 * ## 为什么必须是全局的
 *
 * 音乐视图靠 `WorkspaceSurface` 隐藏而不卸载，所以「切走页面音乐还在播」这件事
 * 现在是**碰巧**成立的——它依赖组件没被卸载。一旦某个页面真的卸载了音乐视图，
 * 播放就断了。
 *
 * 这里的引擎把播放状态和音频实例从页面组件里彻底拿出来：
 * - 音频实例在模块级创建一次，任何页面、任何时候都复用它；
 * - 切页面不会重建实例，所以不会中断、不会重复播放、不会重置进度；
 * - 完整播放器、迷你播放器、全屏模式都只是这个引擎的**视图**，
 *   它们读同一份状态，谁也不自己 new 一个 `<audio>`。
 *
 * ## 状态怎么共享
 *
 * 用 `useSyncExternalStore` 订阅，和项目里 `theme.ts` 是同一套写法。
 * 引擎内部改状态 → 通知订阅者 → 所有视图重渲染。
 *
 * ## 进度记忆
 *
 * 每首歌的播放位置按 `trackId` 记在内存里，切回这首歌时从上次的位置继续。
 * 跨刷新不持久化——记住「听到一半」对刷新后的场景没什么意义，
 * 而持久化会引入「下次打开突然自动续播」的意外。
 */
import { useSyncExternalStore } from "react";
import { api } from "./api";
import type { Asset } from "../shared/types";

/** 循环模式：列表循环 / 单曲循环 / 不循环 */
export type RepeatMode = "off" | "all" | "one";

/** 播放器状态快照：所有视图读这一份 */
export interface PlayerState {
  /** 当前曲目；null 表示没有歌 */
  track: Asset | null;
  /** 播放队列（不含当前曲目之后的顺序由 next 决定） */
  queue: Asset[];
  playing: boolean;
  /** 当前播放位置（秒） */
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  /** 音频加载失败时的提示 */
  error: string;
  /** 迷你播放器被用户手动隐藏（不影响播放） */
  miniHidden: boolean;
}

const initialState: PlayerState = {
  track: null,
  queue: [],
  playing: false,
  position: 0,
  duration: 0,
  volume: 1,
  muted: false,
  shuffle: false,
  repeat: "off",
  error: "",
  miniHidden: false,
};

let state: PlayerState = initialState;
const listeners = new Set<() => void>();
/** 每首歌的播放位置记忆：切回来时从这里恢复 */
const positions = new Map<string, number>();
/** 音频元素在模块级创建一次——这是「切页面不断播」的关键 */
let audio: HTMLAudioElement | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function update(patch: Partial<PlayerState>) {
  state = { ...state, ...patch };
  emit();
}

function ensureAudio(): HTMLAudioElement | null {
  if (typeof document === "undefined") return null;
  if (audio) return audio;
  const element = new Audio();
  element.preload = "metadata";
  element.volume = state.volume;
  element.muted = state.muted;
  // 这些事件是唯一的信息来源：时间、时长、播放状态都从 audio 上读，
  // 不自己另存一份，免得两边的值不一致。
  element.addEventListener("timeupdate", () => update({ position: element.currentTime }));
  element.addEventListener("durationchange", () => {
    update({ duration: Number.isFinite(element.duration) ? element.duration : 0 });
  });
  element.addEventListener("play", () => update({ playing: true, error: "" }));
  element.addEventListener("pause", () => update({ playing: false }));
  element.addEventListener("ended", onEnded);
  element.addEventListener("error", () => {
    update({ playing: false, error: "音频加载失败，请重试或下载后播放" });
  });
  audio = element;
  return element;
}

/** 当前曲目播完：按循环/随机模式决定下一首 */
function onEnded() {
  const current = state.track;
  if (current) positions.set(current.id, 0);
  if (state.repeat === "one" && current) { seek(0); void play(); return; }
  if (hasNext()) { next(); return; }
  // 队列播完：停在最后一首的开头，不自动从头再来（repeat 为 off 时）
  update({ playing: false, position: 0 });
}

function trackUrl(asset: Asset) {
  return api.assetUrl(asset.url);
}

/** 切到指定曲目；同一首则不重置进度 */
function load(track: Asset, autoPlay: boolean) {
  const element = ensureAudio();
  if (!element) return;
  if (state.track?.id === track.id) {
    if (autoPlay && element.paused) void play();
    return;
  }
  // 换歌前把当前位置记下来
  if (state.track) positions.set(state.track.id, element.ended ? 0 : element.currentTime);
  const resume = positions.get(track.id) ?? 0;
  element.src = trackUrl(track);
  element.load();
  update({ track, position: resume, duration: 0, error: "" });
  // 恢复进度要等元数据加载完，否则 currentTime 会被浏览器忽略
  element.onloadedmetadata = () => {
    if (resume > 0) element.currentTime = Math.min(resume, element.duration || resume);
    element.onloadedmetadata = null;
  };
  if (autoPlay) void play();
}

async function play() {
  const element = ensureAudio();
  if (!element || !state.track) return;
  try {
    await element.play();
  } catch (error) {
    // 切歌瞬间打断上一次 play() 是正常的，不该弹错误
    if (error instanceof DOMException && error.name === "AbortError") return;
    update({ playing: false, error: "无法播放这首歌，请重试或下载后播放" });
  }
}

function pause() {
  audio?.pause();
}

function toggle() {
  if (!state.track) return;
  if (audio?.paused !== false) void play(); else pause();
}

function seek(seconds: number) {
  if (!Number.isFinite(seconds) || !state.track) return;
  const element = ensureAudio();
  if (!element) return;
  const max = Number.isFinite(element.duration) ? element.duration : state.duration;
  const target = max > 0 ? Math.min(max, Math.max(0, seconds)) : Math.max(0, seconds);
  element.currentTime = target;
  if (state.track) positions.set(state.track.id, target);
  update({ position: target });
}

/** 队列里的下一首（考虑随机）；没有则返回 null */
function peekNext(direction: 1 | -1): Asset | null {
  const list = state.queue;
  if (!list.length || !state.track) return null;
  const index = list.findIndex((item) => item.id === state.track!.id);
  if (index < 0) return null;
  if (state.shuffle && list.length > 1) {
    // 随机只在「有别的歌可播」时生效；只有一首时随机没意义
    const others = list.filter((item) => item.id !== state.track!.id);
    return others[Math.floor(Math.random() * others.length)] ?? null;
  }
  const nextIndex = index + direction;
  if (nextIndex >= 0 && nextIndex < list.length) return list[nextIndex]!;
  // 列表循环：到头/到尾绕回去
  return state.repeat === "all" ? list[nextIndex < 0 ? list.length - 1 : 0]! : null;
}

function hasNext() {
  return peekNext(1) !== null;
}

function next() {
  const target = peekNext(1);
  if (target) load(target, true);
}

function previous() {
  // 播放超过 3 秒时「上一首」先回到本曲开头，这是播放器的通用直觉
  if (state.position > 3) { seek(0); return; }
  const target = peekNext(-1);
  if (target) load(target, true);
}

function setVolume(volume: number) {
  const clamped = Math.min(1, Math.max(0, volume));
  if (audio) audio.volume = clamped;
  // 拖动音量滑块时自动解除静音，否则用户会困惑「明明有音量却没声音」
  update({ volume: clamped, muted: clamped === 0 ? state.muted : false });
  if (audio && clamped > 0) audio.muted = false;
}

function toggleMute() {
  const muted = !state.muted;
  if (audio) audio.muted = muted;
  update({ muted });
}

function toggleShuffle() {
  update({ shuffle: !state.shuffle });
}

function cycleRepeat() {
  const order: RepeatMode[] = ["off", "all", "one"];
  update({ repeat: order[(order.indexOf(state.repeat) + 1) % order.length]! });
}

/** 播放指定曲目；`queue` 不传时把当前队列保留 */
function playTrack(track: Asset, queue?: Asset[]) {
  if (queue) update({ queue });
  else addToQueue(track);
  load(track, true);
}

/** 加入队列末尾；已在队列里则不重复加 */
function addToQueue(track: Asset) {
  if (state.queue.some((item) => item.id === track.id)) return;
  update({ queue: [...state.queue, track] });
}

function removeFromQueue(trackId: string) {
  update({ queue: state.queue.filter((item) => item.id !== trackId) });
}

function setQueue(queue: Asset[]) {
  update({ queue });
}

function setMiniHidden(hidden: boolean) {
  update({ miniHidden: hidden });
}

/** 停止并清空（删除素材后用，避免播放器还指着已经不存在的文件） */
function stopIfTrack(trackId: string) {
  if (state.track?.id !== trackId) {
    removeFromQueue(trackId);
    return;
  }
  audio?.pause();
  positions.delete(trackId);
  update({ ...initialState, volume: state.volume, muted: state.muted, shuffle: state.shuffle, repeat: state.repeat, queue: state.queue.filter((item) => item.id !== trackId) });
}

function snapshot(): PlayerState {
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 订阅播放状态；任何视图（完整/迷你/全屏）都用这一个 hook */
export function useMusicPlayer(): PlayerState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** 播放引擎的命令面。全部是稳定引用，可以直接放进 useCallback 依赖或事件处理器。 */
export const musicPlayer = {
  snapshot,
  play,
  pause,
  toggle,
  seek,
  next,
  previous,
  hasNext,
  playTrack,
  addToQueue,
  removeFromQueue,
  setQueue,
  setVolume,
  toggleMute,
  toggleShuffle,
  cycleRepeat,
  setMiniHidden,
  stopIfTrack,
};
