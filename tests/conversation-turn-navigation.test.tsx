// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ConversationTurnNavigation } from "../src/client/chat/ConversationTurnNavigation";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it("高亮跟随滚动，支持跳转、键盘和窄屏导航列表", async () => {
  vi.useFakeTimers();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const turns = [{ id: "first", text: "第一问", reply: "这是第一轮回答的摘要" }, { id: "second", text: "第二问" }, { id: "third", text: "第三问" }];
  const pause = vi.fn();
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(1600);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.matches(".chat-turn-nav-marker")) {
      const index = Array.from(this.parentElement!.children).indexOf(this);
      return new DOMRect(0, 20 + index * 18, 40, 18);
    }
    const index = turns.findIndex(turn => turn.id === this.dataset.chatTurnId);
    const thread = host.querySelector<HTMLDivElement>(".fixture-thread")!;
    return new DOMRect(0, index < 0 ? 0 : 22 + index * 520 - thread.scrollTop, 200, index < 0 ? 400 : 40);
  });
  function Fixture() {
    const threadRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    return <><div className="fixture-thread" ref={threadRef}><div ref={contentRef}>{turns.map(turn => (
      <div key={turn.id} data-chat-turn-id={turn.id} tabIndex={-1}>{turn.text}</div>
    ))}</div></div><ConversationTurnNavigation turns={turns} threadRef={threadRef} contentRef={contentRef} onNavigate={pause} /></>;
  }
  const markers = () => Array.from(host.querySelectorAll<HTMLButtonElement>(".chat-turn-nav-marker"));
  const active = () => host.querySelector(".chat-turn-nav-marker[aria-current=location]");
  const flushFrame = () => act(async () => { await vi.advanceTimersByTimeAsync(40); });
  try {
    await act(async () => root.render(<Fixture />));
    await flushFrame();
    expect(active()).toBe(markers()[0]);

    const thread = host.querySelector<HTMLDivElement>(".fixture-thread")!;
    thread.scrollTop = 570;
    thread.dispatchEvent(new Event("scroll"));
    await flushFrame();
    expect(active()).toBe(markers()[1]);
    const pointer = new MouseEvent("pointermove", { bubbles: true, clientY: 48 });
    Object.defineProperty(pointer, "pointerType", { value: "mouse" });
    await act(async () => { markers()[1]!.dispatchEvent(pointer); });
    await flushFrame();
    expect(parseInt(markers()[0]!.style.getPropertyValue("--turn-hover-length"), 10)).toBeGreaterThan(0);
    expect(parseInt(markers()[1]!.style.getPropertyValue("--turn-hover-length"), 10)).toBeGreaterThan(0);
    expect(host.querySelector<HTMLElement>(".chat-turn-nav")?.style.getPropertyValue("--turn-pointer-preview-y")).toBe("32px");

    await act(async () => markers()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
    expect(document.activeElement).toBe(markers()[0]);
    expect(host.querySelector(".chat-turn-nav-preview strong")?.textContent).toBe("第一问");
    expect(host.querySelector(".chat-turn-nav-preview p")?.textContent).toBe("这是第一轮回答的摘要");
    await act(async () => markers()[0]!.click());
    expect(thread.scrollTop).toBe(0);
    expect(document.activeElement?.getAttribute("data-chat-turn-id")).toBe("first");
    expect(pause).toHaveBeenCalledOnce();
    expect(markers()[1]!.style.getPropertyValue("--turn-hover-length")).toBe("");

    const toggle = host.querySelector<HTMLButtonElement>(".chat-turn-nav-toggle")!;
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const compact = host.querySelectorAll<HTMLButtonElement>(".chat-turn-nav-panel button");
    await act(async () => compact[2]!.click());
    expect(thread.scrollTop).toBe(1040);
    expect(host.querySelector(".chat-turn-nav-panel")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
