// @vitest-environment jsdom
import { act, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../src/client/api";
import { StreamingBubble } from "../src/client/chat/MessageBubble";
import { useConversationStream } from "../src/client/chat/useConversationStream";
import type { ChatMessage, ConversationStatus, ConversationView } from "../src/shared/agent-types";
import { BRAND } from "../src/shared/brand.generated";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it("随流式追加显示思考，回复开始后默认折叠并保留静态品牌标志", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const first = { text: "先阅读当前配置。", startedAt: 1000, finishedAt: null };
  const render = (thinking: NonNullable<Parameters<typeof StreamingBubble>[0]["thinking"]>, content = "") =>
    act(async () => root.render(<StreamingBubble thinking={thinking} content={content} plain />));
  const header = () => host.querySelector<HTMLButtonElement>(".chat-thinking-header")!;
  const body = () => host.querySelector<HTMLElement>(".chat-thinking-body")!;
  const logo = () => host.querySelector<HTMLElement>(".chatcanvas-thinking-logo")!;
  try {
    await render(first);
    expect(header().textContent).toBe("正在深入思考");
    expect(body().hidden).toBe(false);
    expect(logo().getAttribute("data-active")).toBe("true");
    if (BRAND.web.monochromeMark) {
      expect(logo().getAttribute("width")).toBe("22");
      expect(logo().getAttribute("height")).toBe("22");
      expect(logo().querySelector("mask image")?.getAttribute("href")).toBe(BRAND.web.mark);
      expect(logo().querySelectorAll(".chatcanvas-thinking-piece")).toHaveLength(2);
      expect(logo().querySelectorAll("clipPath")).toHaveLength(2);
    } else {
      // 非单色品牌（如航天AI）整体显示彩色 mark，不套语布的两片切割与渐变。
      expect(logo().classList.contains("chatcanvas-thinking-logo--color")).toBe(true);
      const img = logo().querySelector("img.chatcanvas-thinking-logo-img")!;
      expect(img.getAttribute("src")).toBe(BRAND.web.mark);
      expect(img.getAttribute("width")).toBe("22");
      expect(img.getAttribute("height")).toBe("22");
      expect(logo().querySelectorAll(".chatcanvas-thinking-piece")).toHaveLength(0);
      expect(logo().querySelectorAll("clipPath")).toHaveLength(0);
      expect(logo().querySelector(".chatcanvas-thinking-logo-halo")).not.toBeNull();
      const accent = BRAND.web.accent;
      expect(logo().style.getPropertyValue("--thinking-logo-glow-light")).toBe(accent?.light ?? "#1a5fb4");
      expect(logo().style.getPropertyValue("--thinking-logo-glow-dark")).toBe(accent?.dark ?? "#85bdf5");
    }
    expect(host.querySelector(".loading-indicator")).toBeNull();

    await act(async () => header().click());
    await render({ ...first, text: first.text + "再检查接口。" });
    expect(body().hidden).toBe(true);
    await act(async () => header().click());
    expect(body().textContent).toBe("先阅读当前配置。再检查接口。");

    await render({ ...first, finishedAt: 3700 }, "已完成。");
    expect(header().textContent).toBe("已思考 3 秒");
    expect(body().hidden).toBe(true);
    expect(logo().dataset.active).toBe("false");
    await act(async () => header().click());
    expect(body().hidden).toBe(false);
    expect(logo().dataset.active).toBe("false");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("现有 SSE 事件驱动思考展示，完成快照附在回复上，重试丢弃旧的临时思考", async () => {
  let stream!: Parameters<typeof api.openConversationStream>[1];
  vi.spyOn(api, "openConversationStream").mockImplementation((_id, handlers) => { stream = handlers; return () => {}; });
  const reload = async () => undefined;
  const toast = () => {};
  let ui!: ReturnType<typeof useConversationStream>;
  function Fixture() {
    const id = useRef("chat");
    const [, setView] = useState<ConversationView | null>(null);
    const [, setStatus] = useState<ConversationStatus>("idle");
    ui = useConversationStream({ activeId: "chat", activeIdRef: id, setView, setStatus, reloadView: reload, reloadList: reload, toast });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () => root.render(<Fixture />));
    const emit = (event: Parameters<typeof stream.onEvent>[0]) => act(async () => stream.onEvent(event));
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    await emit({ type: "reasoning", text: "已读取" });
    await emit({ type: "reasoning", text: "数据" });
    vi.setSystemTime(3200);
    await emit({ type: "text_token", text: "已检查" });
    expect(ui.thinking).toEqual({ startedAt: 1000, finishedAt: 3200, text: "已读取数据" });
    expect(ui.draft).toBe("已检查");

    await emit({ type: "message", message: { id: "reply", conversationId: "chat", role: "assistant" } as ChatMessage });
    expect(ui.thinking).toBeNull();
    expect(ui.draft).toBe("");
    expect(ui.completedThinking.get("reply")?.text).toBe("已读取数据");
    await emit({ type: "reasoning", text: "准备重试" });
    await emit({ type: "reset" });
    expect(ui.thinking).toBeNull();
    expect(ui.completedThinking.has("reply")).toBe(true);

    await emit({ type: "reasoning", text: "结束前的内容" });
    await emit({ type: "done", status: "idle" });
    expect(ui.thinking).toMatchObject({ text: "结束前的内容", finishedAt: 3200 });
    await emit({ type: "reasoning", text: "新的一轮" });
    expect(ui.thinking).toMatchObject({ text: "新的一轮", finishedAt: null });
  } finally { await act(async () => root.unmount()); }
});

it("首个可见回复之前保留品牌动效，协议字段和空白不算正文", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const active = () => host.querySelector(".chatcanvas-thinking-logo[data-active=true]");
  try {
    for (const content of ["", "{", '{"say":" ","tool":', '{"tool":"generate_image"}']) {
      await act(async () => root.render(<StreamingBubble content={content} />));
      expect(active()).not.toBeNull();
      expect(host.querySelector(".chat-caret")).toBeNull();
    }
    const thinking = { text: "读取完成", startedAt: 0, finishedAt: 1000 };
    await act(async () => root.render(<StreamingBubble thinking={thinking} content='{"say":' />));
    expect(active()).not.toBeNull();
    await act(async () => root.render(<StreamingBubble thinking={thinking} content='{"say":"你好' />));
    expect(active()).toBeNull();
    expect(host.textContent).toContain("你好");
    await act(async () => root.render(<StreamingBubble plain content="  " />));
    expect(active()).not.toBeNull();
    await act(async () => root.render(<StreamingBubble plain content="你好" />));
    expect(active()).toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});
