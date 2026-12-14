// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { AssistantBubble, StreamingBubble } from "../src/client/chat/MessageBubble";
import { resolveKind } from "../src/client/chat/rich/RichContentRenderer";
import { parseCsv } from "../src/client/chat/rich/DataTable";
import { normalizeLanguage, sniffLanguage } from "../src/client/chat/rich/highlight";
import type { ChatMessage } from "../src/shared/agent-types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.restoreAllMocks());

function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  return { container, root: createRoot(container) };
}

function renderMessage(container: HTMLElement, root: ReturnType<typeof createRoot>, content: string) {
  act(() => root.render(React.createElement(AssistantBubble, { message: { content, status: "ok" } as ChatMessage })));
  return container;
}

it("通用代码块提供复制、下载、换行和展开，复制拿到的是纯源码", async () => {
  const { container, root } = mount();
  const copy = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copy } });
  const code = "const a = 1;\nconst b = 2;";
  renderMessage(container, root, `\`\`\`ts\n${code}\n\`\`\``);

  expect(container.querySelector(".rc-toolbar-label")?.textContent).toBe("TypeScript");
  await act(async () => {
    container.querySelector<HTMLButtonElement>('[aria-label="复制"]')!.click();
  });
  expect(copy).toHaveBeenCalledWith(code);
  // 换行切换和下载都该在工具栏上
  expect(container.querySelector('[aria-label="自动换行"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="下载代码"]')).not.toBeNull();
  act(() => root.unmount());
  container.remove();
});

it("超长代码默认折叠，并给出展开全部的入口", () => {
  const { container, root } = mount();
  const long = Array.from({ length: 40 }, (_, index) => `line ${index}`).join("\n");
  renderMessage(container, root, `\`\`\`js\n${long}\n\`\`\``);
  expect(container.querySelector(".rc-code")?.classList.contains("is-collapsed")).toBe(true);
  const expand = container.querySelector<HTMLButtonElement>(".rc-code-expand")!;
  expect(expand.textContent).toContain("展开全部 40 行");
  act(() => expand.click());
  expect(container.querySelector(".rc-code")?.classList.contains("is-collapsed")).toBe(false);
  act(() => root.unmount());
  container.remove();
});

it("HTML 走前端 srcDoc 沙箱，且不带 allow-same-origin", () => {
  const { container, root } = mount();
  const html = "<!DOCTYPE html>\n<html><body>你好</body></html>";
  renderMessage(container, root, `\`\`\`html\n${html}\n\`\`\``);
  // 预览默认停在代码视图，切过去才出 iframe
  expect(container.querySelector("iframe")).toBeNull();
  act(() => container.querySelector<HTMLButtonElement>(".rc-segmented-item")!.click());
  const frame = container.querySelector("iframe")!;
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  // 探针插在 </body> 之前：原内容原样保留，只是中间多了一段量高度的脚本
  const srcDoc = frame.getAttribute("srcdoc")!;
  expect(srcDoc).toContain("你好");
  expect(srcDoc).toContain("rc-html-height");
  expect(srcDoc.indexOf("rc-html-height")).toBeLessThan(srcDoc.indexOf("</body>"));
  act(() => root.unmount());
  container.remove();
});

it("沙箱不给 same-origin，高度只能靠 postMessage 回报，且只认自己那个 iframe", () => {
  const { container, root } = mount();
  const html = "<!DOCTYPE html>\n<html><body><div style=\"height:400px\"></div></body></html>";
  renderMessage(container, root, `\`\`\`html\n${html}\n\`\`\``);
  act(() => container.querySelector<HTMLButtonElement>(".rc-segmented-item")!.click());
  const frame = container.querySelector("iframe")!;
  const initial = frame.style.height;

  // 冒充来自这个 iframe 的高度上报：容器应该跟着长高
  const source = frame.contentWindow;
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: { type: "rc-html-height", height: 400 }, source }));
  });
  expect(frame.style.height).toBe("416px");

  // 别的窗口发来的同标记消息不能改高度
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: { type: "rc-html-height", height: 999 }, source: window }));
  });
  expect(frame.style.height).toBe("416px");

  // 非数字、错标记一律忽略
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: { type: "rc-html-height", height: "tall" }, source }));
    window.dispatchEvent(new MessageEvent("message", { data: { type: "other", height: 999 }, source }));
  });
  expect(frame.style.height).toBe("416px");

  // 超过上限要封顶，避免把整条消息顶出屏幕
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: { type: "rc-html-height", height: 5000 }, source }));
  });
  expect(frame.style.height).toBe("640px");
  expect(initial).not.toBe("416px");
  act(() => root.unmount());
  container.remove();
});

it("流式生成期间只显示源码，预览分段是禁用的", () => {
  const { container, root } = mount();
  // 截断到一半的 JSON：不该被当成完整 JSON 渲染
  const partial = '{ "name": "语布", "items": [1, 2';
  act(() => root.render(React.createElement(StreamingBubble, { content: `\`\`\`json\n${partial}\n\`\`\``, plain: true })));
  const previewTab = container.querySelector<HTMLButtonElement>(".rc-segmented-item")!;
  expect(previewTab.disabled).toBe(true);
  expect(container.querySelector(".rc-json")).toBeNull();
  expect(container.querySelector(".rc-code-plain, .rc-code-html")).not.toBeNull();
  act(() => root.unmount());
  container.remove();
});

it("内容完整后预览可用，切换不会改变外框结构", () => {
  const { container, root } = mount();
  const json = '{ "name": "语布", "count": 2 }';
  renderMessage(container, root, `\`\`\`json\n${json}\n\`\`\``);
  const previewTab = container.querySelector<HTMLButtonElement>(".rc-segmented-item")!;
  expect(previewTab.disabled).toBe(false);
  // 外壳始终是同一个 .rc-artifact，切视图只是换里面的内容
  act(() => previewTab.click());
  expect(container.querySelector(".rc-artifact")).not.toBeNull();
  expect(container.querySelector(".rc-json")).not.toBeNull();
  expect(container.querySelector(".rc-json-string")?.textContent).toBe('"语布"');
  act(() => container.querySelectorAll<HTMLButtonElement>(".rc-segmented-item")[1]!.click());
  expect(container.querySelector(".rc-artifact")).not.toBeNull();
  expect(container.querySelector(".rc-json")).toBeNull();
  act(() => root.unmount());
  container.remove();
});

it("独立工作区用浮层打开，按 Esc 关闭", () => {
  const { container, root } = mount();
  renderMessage(container, root, "```csv\n名称,数量\n苹果,3\n香蕉,5\n```");
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="在独立工作区打开"]')!.click());
  const modal = document.querySelector(".rc-modal")!;
  expect(modal).not.toBeNull();
  expect(modal.querySelector(".rc-table")).not.toBeNull();
  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.querySelector(".rc-modal")).toBeNull();
  act(() => root.unmount());
  container.remove();
});

it("分发：语言标记优先，没有标记时按内容特征猜", () => {
  expect(resolveKind("svg", "anything")).toBe("svg");
  expect(resolveKind("python", "print(1)")).toBe("code");
  // 没写语言标记，靠内容认出来
  expect(resolveKind("", "<svg width=\"10\"></svg>")).toBe("svg");
  expect(resolveKind("", "<!DOCTYPE html>\n<html></html>")).toBe("html");
  expect(resolveKind("", "flowchart TD\nA-->B")).toBe("mermaid");
  expect(resolveKind("", '{ "a": 1 }')).toBe("json");
  expect(resolveKind("", "名称,数量\n苹果,3")).toBe("csv");
  expect(resolveKind("", "just some prose")).toBe("code");
  // 截断的 JSON 不能当 JSON
  expect(resolveKind("", '{ "a": ')).toBe("code");
});

it("语言别名归一，sniff 不误判", () => {
  expect(normalizeLanguage("JS")).toBe("javascript");
  expect(normalizeLanguage("yml")).toBe("yaml");
  expect(normalizeLanguage("sh")).toBe("shell");
  expect(normalizeLanguage(undefined)).toBe("text");
  expect(sniffLanguage("")).toBe("text");
});

it("CSV 解析支持引号内的逗号、换行和转义引号", () => {
  expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  expect(parseCsv('a,b\n"含,逗号",2')).toEqual([["a", "b"], ["含,逗号", "2"]]);
  expect(parseCsv('a,b\n"含""引号",2')).toEqual([["a", "b"], ['含"引号', "2"]]);
  expect(parseCsv('a,b\n"跨\n行",2')).toEqual([["a", "b"], ["跨\n行", "2"]]);
  // 结尾换行不该产生空行
  expect(parseCsv("a,b\n1,2\n")).toEqual([["a", "b"], ["1", "2"]]);
});
