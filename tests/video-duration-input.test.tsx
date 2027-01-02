// @vitest-environment jsdom
/**
 * 视频时长输入框回归测试：复现并锁定「边敲边夹导致输 10 变 20 / 清空弹回」的修复契约。
 */
import React, { act } from "react";

(globalThis as unknown as Record<string, boolean>).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../src/client/api", () => ({
  isTauriRuntime: () => false,
  api: { assetUrl: (url: string) => url },
}));

import { VideoParamsPanel } from "../src/client/video/VideoParamsPanel";
import { videoCaps } from "../src/shared/video-capabilities";
import type { VideoDraft } from "../src/shared/video-draft";

let host: HTMLDivElement;
let root: Root;

const baseDraft: VideoDraft = {
  prompt: "", negativePrompt: "", duration: 2, resolution: "480P",
  aspectRatio: "16:9", ratio: "adaptive", audio: false, promptExtend: false,
  watermark: false, seed: "", timeoutSeconds: 300, raw: "", orientation: "image",
  multiShot: false, inlineAudio: false,
};

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.querySelectorAll(".vstudio-panel").forEach((el) => el.remove());
});

function Harness({ initialDuration, onPatch }: { initialDuration: number; onPatch: (patch: Partial<VideoDraft>) => void }) {
  const [duration, setDuration] = React.useState(initialDuration);
  const draft: VideoDraft = { ...baseDraft, duration };
  return (
    <VideoParamsPanel
      open
      anchor={document.body}
      onClose={() => {}}
      adapter="wan-video"
      model="wan2.5-t2v-preview"
      spec={null}
      caps={{ ...videoCaps("wan-video", "wan2.5-t2v-preview"), durations: { min: 2, max: 30, fixed: null, default: 2 } }}
      draft={draft}
      onChange={(patch) => {
        if (patch.duration !== undefined) setDuration(patch.duration);
        onPatch(patch);
      }}
    />
  );
}

function renderPanel(duration: number) {
  const onChange = vi.fn();
  act(() => {
    root.render(<Harness initialDuration={duration} onPatch={onChange} />);
  });
  const input = document.querySelector<HTMLInputElement>('.vstudio-duration-input input[aria-label="视频时长秒数"]');
  expect(input).toBeTruthy();
  return { input: input!, onChange };
}

const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;

function typeOneChar(input: HTMLInputElement, ch: string) {
  // 模拟真实键盘：在当前显示字符串末尾追加一个字符（若被组件改写，下一次读到的就是改写后的值）
  const next = input.value + ch;
  act(() => {
    nativeValueSetter.call(input, next);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("初始 2 时清空再逐键输入 1、0：中途不被强夹回 2，最终得到 10", () => {
  const { input, onChange } = renderPanel(2);

  // 用户清空 2（旧版 Number("")=0 会被立即夹回 2）
  act(() => {
    nativeValueSetter.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(input.value).toBe("");

  typeOneChar(input, "1");
  expect(input.value).toBe("1"); // 不被强改成 2
  typeOneChar(input, "0");
  expect(input.value).toBe("10");
  expect(onChange).toHaveBeenLastCalledWith({ duration: 10 });

  act(() => input.blur());
  expect(input.value).toBe("10");
});

it("聚焦自动全选：选中 2 后直接敲 1、0 覆盖成 10 而不是 20", () => {
  const { input, onChange } = renderPanel(2);
  const selectSpy = vi.spyOn(input, "select");
  act(() => input.focus());
  expect(selectSpy).toHaveBeenCalled();

  // 模拟选中状态下键盘逐字输入（浏览器第一次 input 前会替换掉选区）
  act(() => {
    nativeValueSetter.call(input, "1");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(input.value).toBe("1");
  typeOneChar(input, "0");
  expect(input.value).toBe("10");
  expect(onChange).toHaveBeenLastCalledWith({ duration: 10 });
});

it("清空后直接失焦恢复原有效值；超上限值在失焦时才夹紧到 max", () => {
  const { input, onChange } = renderPanel(8);
  act(() => input.focus());

  act(() => {
    nativeValueSetter.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(input.value).toBe("");
  act(() => input.blur());
  expect(input.value).toBe("8");
  expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ duration: 0 }));

  act(() => input.focus());
  act(() => {
    nativeValueSetter.call(input, "99");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(input.value).toBe("99"); // 编辑中不突然改写光标前的字
  act(() => input.blur());
  expect(input.value).toBe("30");
  expect(onChange).toHaveBeenLastCalledWith({ duration: 30 });
});

it("保持原生 type=number 拦截非数字输入，回车立即提交合法值", () => {
  const { input, onChange } = renderPanel(5);
  expect(input.type).toBe("number");
  // HTML number 输入规范：非数字字符串赋值会被原生清洗为空串
  act(() => {
    nativeValueSetter.call(input, "a5");
    expect(input.value).toBe("");
  });
  // 恢复初始有效值后敲 12 并按 Enter
  act(() => input.focus());
  fireDigits(input, "12");
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(input.value).toBe("12");
  expect(onChange).toHaveBeenLastCalledWith({ duration: 12 });
});

function fireDigits(input: HTMLInputElement, digits: string) {
  act(() => {
    nativeValueSetter.call(input, digits);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
