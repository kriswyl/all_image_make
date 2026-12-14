// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "../src/client/api";
import { BoardNodeView, type BoardNodeViewProps } from "../src/client/board/BoardNodeView";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("文本节点提供明确的编辑入口并能保存编辑后的内容", () => {
  const container = document.createElement("div"); document.body.appendChild(container);
  const root = createRoot(container);
  const commit = vi.fn();
  const props = {
    node: { id: "n1", ref: "n1", type: "text", title: "文本", text: "原文本" }, asset: null,
    editing: false, upstream: { textCount: 0, imageCount: 0 },
    onSelect: vi.fn(), onStartEdit: vi.fn(), onCommitText: commit, onCancelEdit: vi.fn(),
    onUpdateNode: vi.fn(), onPreview: vi.fn(), onPickImage: vi.fn(), onRemoveAsset: vi.fn(), onDelete: vi.fn(), onGenerate: vi.fn(), onStopTask: vi.fn(), onRetryTask: vi.fn(),
  } as unknown as BoardNodeViewProps;
  act(() => root.render(React.createElement(BoardNodeView, props)));
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="编辑文本"]')!.click());
  expect(props.onSelect).toHaveBeenCalled();
  expect(props.onStartEdit).toHaveBeenCalled();
  act(() => root.render(React.createElement(BoardNodeView, { ...props, editing: true })));
  const editor = container.querySelector<HTMLTextAreaElement>(".board-text-editor")!;
  expect(document.activeElement).toBe(editor);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editor, "修改后的文本");
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })));
  expect(commit).toHaveBeenCalledWith("修改后的文本");
  act(() => root.unmount()); container.remove();
});

it("图片节点显示原图分辨率，切换主图后更新分辨率", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onImageLoad = vi.fn();
  const props = {
    node: { id: "primary", ref: "n1", type: "image", title: "图片", naturalWidth: 1920, naturalHeight: 1080 },
    asset: { id: "landscape", url: "/original.png", thumbUrl: "/thumb.jpg" },
    editing: false, onImageLoad,
  } as unknown as BoardNodeViewProps;
  try {
    act(() => root.render(React.createElement(BoardNodeView, props)));
    const image = container.querySelector("img")!;
    expect(image.src).toContain("/thumb.jpg");
    Object.defineProperties(image, { naturalWidth: { value: 512 }, naturalHeight: { value: 288 } });
    act(() => image.dispatchEvent(new Event("load")));
    expect(onImageLoad).not.toHaveBeenCalled();
    act(() => image.dispatchEvent(new Event("error")));
    expect(image.src).toContain("/thumb.jpg");
    expect(container.querySelector(".board-image-resolution")?.textContent).toBe("1920 × 1080");
    act(() => root.render(React.createElement(BoardNodeView, {
      ...props, node: { ...props.node, naturalWidth: 1080, naturalHeight: 1920 } as BoardNodeViewProps["node"],
      asset: { ...props.asset!, id: "portrait" },
    })));
    expect(container.querySelector(".board-image-resolution")?.textContent).toBe("1080 × 1920");
  } finally {
    act(() => root.unmount());
  }
});

it("大图预览离屏降级，隐藏释放图片，尺寸只采用当前可见素材的元数据", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onImageLoad = vi.fn();
  const onPreview = vi.fn();
  let finish!: (size: { width: number; height: number }) => void;
  const dimensions = vi.spyOn(api, "assetDimensions").mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue({ width: 7680, height: 4320 });
  const props = {
    node: { id: "node", type: "image", title: "图片" },
    asset: { id: "a", mimeType: "image/png", url: "/8k.png", thumbUrl: "/small.webp", previewUrl: "/medium.webp" },
    editing: false, onImageLoad, onPreview,
  } as unknown as BoardNodeViewProps;
  const render = (imageDisplay: BoardNodeViewProps["imageDisplay"], asset = props.asset) =>
    root.render(React.createElement(BoardNodeView, { ...props, imageDisplay, asset }));
  try {
    act(() => render("preview"));
    const preview = container.querySelector("img")!;
    expect(preview.src).toContain("/medium.webp");
    Object.defineProperties(preview, { naturalWidth: { value: 2048 }, naturalHeight: { value: 1152 } });
    act(() => preview.dispatchEvent(new Event("load")));
    act(() => render("offscreen"));
    expect(container.querySelector("img")?.src).toContain("/small.webp");
    expect(dimensions.mock.calls[0][1]?.aborted).toBe(true);
    await act(async () => finish({ width: 999, height: 999 }));
    expect(onImageLoad).not.toHaveBeenCalled();
    act(() => render("hidden"));
    expect(container.querySelector("img")).toBeNull();
    const missing = { ...props.asset!, id: "b", thumbUrl: null };
    await act(async () => render("thumbnail", missing));
    expect(container.querySelector("img")).toBeNull();
    expect(onImageLoad).toHaveBeenCalledWith("b", 7680, 4320);
    act(() => container.querySelector(".board-image-body")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(onPreview).toHaveBeenCalledWith(missing);
    const svg = { ...props.asset!, id: "c", mimeType: "image/svg+xml", url: "/vector.svg" };
    act(() => render("preview", svg));
    expect(container.querySelector("img")?.src).toContain("/vector.svg");
    act(() => render("offscreen", svg));
    expect(container.querySelector("img")).toBeNull();
    expect(dimensions).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
    dimensions.mockRestore();
  }
});
