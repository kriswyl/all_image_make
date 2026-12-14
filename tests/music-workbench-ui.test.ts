// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { musicPlayer } from "../src/client/music-player";
import { MusicFullscreen, MusicMiniPlayer } from "../src/client/views/MusicPlayerViews";
import { MusicProgress } from "../src/client/views/MusicProgress";
import { MusicLyrics } from "../src/client/views/MusicLyrics";
import { toneFrom } from "../src/client/views/useCoverTone";
import { MusicGenerateView } from "../src/client/MusicGenerateView";
import type { SunoSourceSelection } from "../src/shared/suno";
import type { Asset, Channel, Task } from "../src/shared/types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("带入翻唱歌词和混音源曲，并从源歌曲列表排除音效", () => {
  localStorage.clear();
  const channel = {
    id: "suno", name: "Suno", adapterType: "suno-music", enabled: true, hasKey: true,
    models: ["suno_damobi_music"], baseUrl: "https://example.test",
  } as Channel;
  const asset = (id: string, title: string, lyrics?: string): Asset => ({
    id, taskId: "music", title, lyrics, mimeType: "audio/mp4", remoteClipId: id,
    fileName: id + ".m4a", byteSize: 1, url: "/media/" + id, createdAt: "2026-01-01T00:00:00Z",
  });
  const first = asset("first", "第一首", "[Verse]\n原曲歌词");
  const second = asset("second", "第二首");
  const task: Task = {
    id: "music", channelId: channel.id, channelName: channel.name, model: channel.models[0]!, prompt: "测试",
    status: "succeeded", progress: 100, effectiveParameters: { mv: "chirp-hawk" }, attemptCount: 1,
    errorCode: null, errorMessage: null, assets: [first, second], createdAt: first.createdAt,
    startedAt: null, finishedAt: first.createdAt,
  };
  const sound = { ...task, id: "sound", effectiveParameters: { task: "sound" }, assets: [asset("rain", "雨声")] };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onSourceSelectionApplied = vi.fn();
  const render = (sourceSelection: SunoSourceSelection) => act(() => root.render(createElement(MusicGenerateView, {
    channels: [channel], tasks: [task, sound], activeTask: task, selectedChannelId: channel.id,
    selectedModel: task.model, sourceSelection, onSourceSelectionApplied,
    onChannelChange: vi.fn(), onModelChange: vi.fn(), onAddChannel: vi.fn(), onConfigureChannel: vi.fn(),
    onTask: vi.fn(), onSelectTask: vi.fn(), onToast: vi.fn(), onDiagnostics: vi.fn(),
  })));
  try {
    render({ mode: "cover", task, asset: first });
    expect(container.querySelector<HTMLTextAreaElement>("#music-prompt")?.value).toBe(first.lyrics);
    expect(container.querySelector(".song-option[aria-pressed=true]")?.textContent).toContain("第一首");
    expect(container.querySelector(".song-picker")?.textContent).not.toContain("雨声");
    render({ mode: "mashup", task, asset: first });
    render({ mode: "mashup", task, asset: second });
    expect(container.querySelector<HTMLTextAreaElement>("#music-prompt")?.value).toBe("");
    expect(container.querySelectorAll(".song-option[aria-pressed=true]")).toHaveLength(2);
    expect(onSourceSelectionApplied).toHaveBeenCalledTimes(3);
    const favorite = container.querySelector<HTMLButtonElement>('.music-track-row [aria-label="收藏"]')!;
    act(() => favorite.click());
    expect(favorite.getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem("vector-image:generation-draft:musicFavorites")).toContain("first");
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="隐藏歌词"]')!.click());
    expect(container.querySelector(".music-stage-lyrics")).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
  }
});


it("全屏、迷你共享一个音频实例，支持跳句、快捷键、隐藏和切歌", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  class FakeAudio extends EventTarget {
    paused = true;
    currentTime = 0;
    duration = 90;
    load() { this.currentTime = 0; }
    async play() { this.paused = false; this.dispatchEvent(new Event("play")); }
    pause() { this.paused = true; this.dispatchEvent(new Event("pause")); }
  }
  const audio = new FakeAudio();
  const factory = vi.fn(function () { return audio; });
  vi.stubGlobal("Audio", factory);
  const first = { id: "song1", title: "晚风", url: "/media/1", timedLyrics: { source: "generated", lines: [
    { text: "第一句", startS: 2, endS: 5 }, { text: "第二句", startS: 9, endS: 12 },
  ] } } as Asset;
  const second = { ...first, id: "song2", title: "雨后", url: "/media/2" };
  const close = vi.fn();
  try {
    musicPlayer.playTrack(first, [first, second]);
    musicPlayer.addToQueue(second);
    expect(musicPlayer.snapshot().queue).toHaveLength(2);
    act(() => root.render(createElement(MusicFullscreen, { onClose: close })));
    expect(host.querySelector(".music-lyric-line.is-active")).toBeNull();
    act(() => host.querySelectorAll<HTMLElement>(".music-lyric-line")[1]!.click());
    expect(audio.currentTime).toBe(9);
    expect(host.querySelector(".music-lyric-line.is-active")?.textContent).toBe("第二句");
    for (const key of ["ArrowRight", "Escape"]) act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key })); });
    expect(audio.currentTime).toBe(14);
    expect(close).toHaveBeenCalledOnce();
    act(() => root.render(createElement(MusicMiniPlayer, { onExpand: vi.fn() })));
    expect(audio.paused).toBe(false);
    expect(host.textContent).toContain("晚风");
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="下一首"]')!.click());
    expect(host.textContent).toContain("雨后");
    act(() => host.querySelector<HTMLButtonElement>('[aria-label^="隐藏迷你"]')!.click());
    expect(host.childElementCount).toBe(0);
    expect(audio.paused).toBe(false);
    expect(factory).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    musicPlayer.stopIfTrack("song1");
    musicPlayer.stopIfTrack("song2");
    vi.unstubAllGlobals();
    host.remove();
  }
});

it("进度拖动只在松开时提交，取消不跳转，键盘定位到末尾", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onSeek = vi.fn();
  try {
    act(() => root.render(createElement(MusicProgress, { position: 0, duration: 100, onSeek })));
    const slider = host.querySelector<HTMLElement>('[role="slider"]')!;
    slider.getBoundingClientRect = () => new DOMRect(10, 0, 200, 20);
    function pointer(target: EventTarget, type: string, clientX: number) {
      act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX })); });
    }
    pointer(slider, "pointerdown", 30);
    pointer(window, "pointermove", 80);
    expect(onSeek).not.toHaveBeenCalled();
    pointer(window, "pointerup", 110);
    expect(onSeek).toHaveBeenCalledWith(50);
    pointer(slider, "pointerdown", 60);
    pointer(window, "pointercancel", 0);
    expect(onSeek).toHaveBeenCalledOnce();
    act(() => { slider.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })); });
    expect(onSeek).toHaveBeenLastCalledWith(100);
  } finally { act(() => root.unmount()); }
});

it("无时间轴时歌词保持静态，封面颜色适应明暗主题", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    act(() => root.render(createElement(MusicLyrics, { lyrics: `晚风
雨后`, currentTime: 55 })));
    expect(host.querySelectorAll(".music-lyric-line")).toHaveLength(2);
    expect(host.querySelector(".is-active, .is-clickable, .is-synced")).toBeNull();
    expect(toneFrom([50, 80, 150], true).ink).not.toBe(toneFrom([50, 80, 150], false).ink);
  } finally { act(() => root.unmount()); }
});
