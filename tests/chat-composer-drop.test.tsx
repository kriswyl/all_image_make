// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Composer } from "../src/client/chat/Composer";
import { ASSET_DRAG_TYPE } from "../src/client/useFileDrop";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onAssetAttached = vi.fn();
const onSend = vi.fn();

beforeEach(() => {
  let previewCount = 0;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => `blob:preview-${++previewCount}`);
    static revokeObjectURL = vi.fn();
  });
  host = document.createElement("div");
  root = createRoot(host);
  onAssetAttached.mockClear();
  act(() => root.render(
    <StrictMode>
      <Composer conversationId="chat" running={false} onSend={onSend} onInterrupt={vi.fn()} onAssetAttached={onAssetAttached} />
    </StrictMode>,
  ));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

function drop(files: File[], assetIds = "") {
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: {
    files,
    types: [...(files.length ? ["Files"] : []), ...(assetIds ? [ASSET_DRAG_TYPE] : [])],
    getData: (type: string) => type === ASSET_DRAG_TYPE ? assetIds : "",
  } });
  act(() => host.querySelector(".composer-input")!.dispatchEvent(event));
}

it("拖入已有素材时只引用素材，不重复挂上浏览器给出的文件", () => {
  drop([new File(["png"], "thumb.png", { type: "image/png" })], "existing,existing");

  expect(onAssetAttached.mock.calls).toEqual([["existing"]]);
  expect(host.querySelector(".composer-attachment")).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it("同一张本地图只加入一次，移除后可以重新拖入", () => {
  const first = new File(["aaa"], "photo.png", { type: "image/png", lastModified: 1 });
  const repeated = new File(["aaa"], "photo.png", { type: "image/png", lastModified: 1 });
  const different = new File(["bbb"], "photo.png", { type: "image/png", lastModified: 2 });
  drop([first, repeated, different]);
  drop([repeated]);

  expect(host.querySelectorAll(".composer-attachment")).toHaveLength(2);
  expect(URL.createObjectURL).toHaveBeenCalledTimes(2);

  act(() => host.querySelector<HTMLButtonElement>(".composer-attachment-remove")!.click());
  drop([repeated]);
  expect(host.querySelectorAll(".composer-attachment")).toHaveLength(2);
  expect(URL.createObjectURL).toHaveBeenCalledTimes(3);
});

it("重复粘贴同一图片仅暂存一次，发送前不上传或引用素材", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const file = new File(["abc"], "image.png", { type: "image/png", lastModified: 1 });
  for (let i = 0; i < 2; i++) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [file], items: [{ kind: "file", getAsFile: () => file }] } });
    act(() => window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
  }
  expect(host.querySelectorAll(".composer-attachment")).toHaveLength(1);
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(onSend).not.toHaveBeenCalled();
  expect(onAssetAttached).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
