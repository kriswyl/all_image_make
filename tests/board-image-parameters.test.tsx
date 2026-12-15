// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BoardInspector } from "../src/client/board/BoardInspector";
import { createEmptyBoardDoc, parseBoardDoc, type BoardDoc, type BoardView } from "../src/shared/board";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each(["image", "video"] as const)("画布 %s 参数下拉框在指针按下后仍可选择并保存尺寸", (kind) => {
  const host = document.createElement("div");
  host.className = "board-canvas";
  document.body.append(host);
  const root = createRoot(host);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this === host ? new DOMRect(0, 0, 900, 700) : new DOMRect(250, 350, 120, 42);
  });
  const base = { x: 0, y: 0, width: 300, height: 200, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
  const initial = parseBoardDoc({
    ...createEmptyBoardDoc(), nextRef: 2, nodes: [
      { ...base, id: "image", ref: "n1", type: kind, title: "图片", source: "upload", status: "empty", assetId: null, prompt: "窗边" },
    ], edges: [],
  });
  const noop = () => {};
  const assets = new Map();
  function Harness() {
    const [doc, setDoc] = useState<BoardDoc>(initial);
    const view: BoardView = { doc, id: "board", version: 1, title: "画布", threadId: "thread",
      viewport: { x: 0, y: 0, scale: 1 }, selection: ["image"], uiState: {}, canUndo: false, canRedo: false };
    return <BoardInspector view={view} node={doc.nodes[0]!} assets={assets}
      imageAliases={[{ alias: "gpt", model: "gpt-image-2.6-c", channelName: "测试", channelId: "channel", adapterType: "openai-images" }]}
      defaultImageAlias="gpt" videoAliases={[{ alias: "sd", model: "sd-2.5", channelName: "测试", channelId: "video", adapterType: "seedance-video" }]} defaultVideoAlias="sd" audioAliases={[]} defaultSpeechAlias="" defaultMusicAlias=""
      onUpdateNode={(id, patch) => setDoc((previous) => parseBoardDoc({
        ...previous, nodes: previous.nodes.map((node) => node.id === id ? { ...node, ...patch } : node),
      }))} onUpdateEdge={noop}
      onRemoveReference={noop} onLocateReference={noop} onGenerate={noop} onDeleteNode={noop} onPreview={noop} onPickImage={noop}
      onPickReference={noop} onRemoveAsset={noop} onStopTask={noop} onRetryTask={noop} onExtractFrame={noop}
      onCompareVersions={noop} onClose={noop} onApplyStyle={noop} onConnectReference={() => true} onUploadMediaIntoNode={noop} />;
  }
  try {
    act(() => root.render(<Harness />));
    const click = (selector: string) => act(() => document.querySelector<HTMLButtonElement>(selector)!.click());
    function choose(option: HTMLButtonElement) {
      act(() => { option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); });
      expect(option.isConnected).toBe(true);
      act(() => option.click());
    }
    click('button[aria-label^="生成参数："]');
    if (kind === "video") {
      const selector = 'button[aria-label="分辨率"]';
      click(selector);
      const option = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]')).find(item => item.textContent === "1080p");
      choose(option!);
      expect(document.querySelector(selector)?.textContent).toContain("1080p");
      act(() => { document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); });
      expect(document.querySelector(selector)).toBeNull();
      click('button[aria-label^="生成参数："]');
      expect(document.querySelector(selector)?.textContent).toContain("1080p");
      return;
    }
    expect(document.querySelector('[aria-label="复杂度"]')).toBeTruthy();
    expect(document.body.textContent).toContain("极高最高");
    click('button[aria-label="输出尺寸"]');
    const menu = document.querySelector('[role="listbox"]')!;
    expect(menu.textContent).toMatch(/方形.*横向.*纵向.*自定义/);
    const custom = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]')).find(item => item.textContent === "自定义");
    choose(custom!);
    expect(document.querySelector('input[aria-label="自定义输出尺寸"]')).toBeTruthy();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  }
});
