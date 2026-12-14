// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../src/client/api";
import { BoardNodeVersions } from "../src/client/board/BoardNodeVersions";
import { CanvasTray } from "../src/client/chat/CanvasTray";
import { StoryboardPreview } from "../src/client/chat/StoryboardPreview";
import { storyboardProjectDataSchema } from "../src/shared/storyboard-project";
import type { Asset, Task } from "../src/shared/types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.restoreAllMocks(); });

const raster: Asset = { id: "a", taskId: "task", fileName: "8k.png", mimeType: "image/png", byteSize: 100,
  createdAt: "2026-01-01T00:00:00Z", url: "/8k.png", thumbUrl: "/thumb.webp" };
const missing = { ...raster, id: "b", url: "/other.png", thumbUrl: null };
const vector = { ...raster, id: "c", mimeType: "image/svg+xml", url: "/vector.svg" };
const assets = [raster, missing, vector];
const sources = (container: Element) => Array.from(container.querySelectorAll("img"), image => image.getAttribute("src"));

it("附件栏只显示缩图与 SVG，无缩图仍可明确打开预览", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onPreview = vi.fn();
  try {
    act(() => root.render(<CanvasTray items={assets.map((asset, index) => ({ asset, index }))} onPreview={onPreview}
      onRemove={vi.fn()} onSetFirst={vi.fn()} onSetLast={vi.fn()} />));
    expect(sources(host)).toEqual([api.assetUrl("/thumb.webp"), api.assetUrl("/vector.svg")]);
    act(() => host.querySelectorAll<HTMLButtonElement>(".composer-attachment button:first-child")[1].click());
    expect(onPreview).toHaveBeenCalledWith(missing.id);
  } finally { act(() => root.unmount()); }
});

it("粗剪镜头条不请求原图，双击主画面后只加载当前原图，切镜释放", async () => {
  const data = storyboardProjectDataSchema.parse({ name: "分镜", characters: [], scenes: [],
    shots: assets.map(asset => ({ id: asset.id, prompt: "画面", duration: 3 })) });
  vi.spyOn(api, "storyboardPreview").mockResolvedValue([{ id: "board", title: "画布",
    shots: assets.map(image => ({ shotId: image.id, image, video: null, audio: null })) }]);
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () => root.render(<StoryboardPreview id="project" data={data} onClose={vi.fn()} />));
    const dialog = document.querySelector(".storydesk-preview")!;
    act(() => dialog.querySelector<HTMLButtonElement>("button[aria-pressed]")!.click());
    const strip = dialog.querySelector(".storydesk-preview-strip")!;
    expect(sources(strip)).toEqual([api.assetUrl("/thumb.webp"), api.assetUrl("/vector.svg")]);
    const image = dialog.querySelector<HTMLImageElement>(".storydesk-preview-stage img")!;
    expect(image.getAttribute("src")).toBe(api.assetUrl("/thumb.webp"));
    act(() => image.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(image.getAttribute("src")).toBe(api.assetUrl("/8k.png"));
    act(() => strip.querySelectorAll("button")[1].click());
    expect(sources(dialog)).toEqual(sources(strip));
    act(() => dialog.querySelector<HTMLButtonElement>(".storydesk-preview-stage button")!.click());
    expect(sources(dialog)).toContain(api.assetUrl("/other.png"));
    act(() => strip.querySelectorAll("button")[0].click());
    expect(sources(dialog)).not.toContain(api.assetUrl("/8k.png"));
  } finally { act(() => root.unmount()); }
});

it("版本比较的两侧独立按需加载原图", async () => {
  vi.spyOn(api, "boardNodeVersions").mockResolvedValue(assets.map(asset => ({ id: asset.id,
    createdAt: asset.createdAt, assets: [asset], model: "image", prompt: "版本" } as Task)));
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () => root.render(<BoardNodeVersions boardId="board" nodeId="node" onApply={vi.fn()} onClose={vi.fn()} />));
    const dialog = document.querySelector(".board-versions-dialog")!;
    expect(sources(dialog)).toEqual([api.assetUrl("/thumb.webp")]);
    act(() => dialog.querySelector("img")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(sources(dialog)).toEqual([api.assetUrl("/8k.png")]);
    act(() => dialog.querySelector<HTMLButtonElement>(".board-version-media button")!.click());
    expect(sources(dialog)).toEqual([api.assetUrl("/8k.png"), api.assetUrl("/other.png")]);
  } finally { act(() => root.unmount()); }
});
