// @vitest-environment jsdom
import { act, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../src/client/api";
import { useConversationStream } from "../src/client/chat/useConversationStream";
import type { ConversationStatus, ConversationView } from "../src/shared/agent-types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.restoreAllMocks());

it("切换会话后忽略旧流的正文、完成事件和重连回调", () => {
  const streams = new Map<string, Parameters<typeof api.openConversationStream>[1]>();
  const closed = vi.fn();
  vi.spyOn(api, "openConversationStream").mockImplementation((id, handlers) => {
    streams.set(id, handlers);
    handlers.onOpen?.();
    return () => closed(id);
  });
  const reloadView = vi.fn(async (_id: string) => undefined);
  const reloadList = vi.fn(async () => undefined);
  const toast = vi.fn();
  let current!: { draft: string; status: ConversationStatus };
  function Harness({ activeId }: { activeId: string }) {
    const activeIdRef = useRef(activeId);
    activeIdRef.current = activeId;
    const [, setView] = useState<ConversationView | null>(null);
    const [status, setStatus] = useState<ConversationStatus>("idle");
    const { draft } = useConversationStream({ activeId, activeIdRef, setView, setStatus, reloadView, reloadList, toast });
    current = { draft, status };
    return null;
  }
  const root = createRoot(document.createElement("div"));
  try {
    act(() => root.render(<Harness activeId="a" />));
    const old = streams.get("a")!;
    act(() => old.onEvent({ type: "text_token", text: "旧正文" }));
    expect(current.draft).toBe("旧正文");
    act(() => root.render(<Harness activeId="b" />));
    expect(closed).toHaveBeenCalledWith("a");
    const next = streams.get("b")!;
    act(() => {
      next.onEvent({ type: "status", status: "running" });
      next.onEvent({ type: "text_token", text: "新正文" });
      old.onEvent({ type: "text_token", text: "迟到正文" });
      old.onEvent({ type: "done", status: "idle" });
      old.onOpen?.();
    });
    expect(current).toEqual({ draft: "新正文", status: "running" });
    expect(reloadView.mock.calls).toEqual([["a"], ["b"]]);
    expect(reloadList).not.toHaveBeenCalled();
    act(() => next.onOpen?.());
    expect(reloadView.mock.calls).toEqual([["a"], ["b"], ["b"]]);
    act(() => next.onEvent({ type: "done", status: "idle" }));
    expect(current).toEqual({ draft: "", status: "idle" });
    expect(reloadView).toHaveBeenLastCalledWith("b");
    expect(reloadList).toHaveBeenCalledTimes(1);
  } finally { act(() => root.unmount()); }
});

it("长文本在一帧内合并，重置会取消待绘制内容", () => {
  let stream!: Parameters<typeof api.openConversationStream>[1];
  vi.spyOn(api, "openConversationStream").mockImplementation((_id, h) => { stream = h; h.onOpen?.(); return () => {}; });
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { frame = fn; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { frame = undefined; });
  const refresh = vi.fn(async () => undefined);
  const toast = vi.fn();
  let draft = "";
  let renders = 0;
  function Harness() {
    const activeIdRef = useRef("chat");
    const [, setView] = useState<ConversationView | null>(null);
    const [, setStatus] = useState<ConversationStatus>("idle");
    draft = useConversationStream({ activeId: "chat", activeIdRef, setView, setStatus, reloadView: refresh, reloadList: refresh, toast }).draft;
    renders++;
    return null;
  }
  const root = createRoot(document.createElement("div"));
  try {
    act(() => root.render(<Harness />));
    const initial = renders;
    for (let i = 0; i < 1000; i++) act(() => stream.onEvent({ type: "text_token", text: "长文本" }));
    expect(draft).toBe("长文本");
    act(() => frame?.(16));
    expect(draft).toBe("长文本".repeat(1000));
    expect(renders - initial).toBeLessThanOrEqual(3);
    act(() => {
      stream.onEvent({ type: "token", text: "discard" });
      stream.onEvent({ type: "token", text: "buffer" });
      stream.onEvent({ type: "reset" });
    });
    expect(frame).toBeUndefined();
    expect(draft).toBe("");
  } finally { act(() => root.unmount()); vi.unstubAllGlobals(); }
});
