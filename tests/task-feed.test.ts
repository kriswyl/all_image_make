import { afterEach, expect, it, vi } from "vitest";
import { createTaskFeed } from "../src/client/hooks/task-feed";
import type { api } from "../src/client/api";
import type { Task } from "../src/shared/types";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("20 个视频共享一个订阅，跨画布去重、限流、拒绝迟到响应并释放连接", async () => {
  vi.stubGlobal("EventSource", class {});
  const waiting = new Map<string, (task: Task) => void>();
  let peak = 0;
  let stream!: Parameters<typeof api.openTaskStream>[0];
  const close = vi.fn();
  const openTaskStream = vi.fn((handlers: typeof stream) => { stream = handlers; return close; });
  const task = vi.fn((id: string) => new Promise<Task>(resolve => {
    waiting.set(id, resolve);
    peak = Math.max(peak, waiting.size);
  }));
  const subscribe = createTaskFeed({ task, openTaskStream });
  const ids = new Set(Array.from({ length: 20 }, (_, i) => String(i)));
  const received = vi.fn();
  const board = vi.fn();
  const first = subscribe({ ids, receive: received });
  const second = subscribe({ ids, receive: board });
  expect(openTaskStream).toHaveBeenCalledTimes(1);
  stream.onOpen();
  stream.onTask({ id: "2", status: "succeeded" } as Task);
  while (waiting.size) {
    for (const [id, resolve] of waiting) {
      waiting.delete(id);
      resolve({ id, status: "running" } as Task);
    }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  first.dispose();
  expect(close).not.toHaveBeenCalled();
  second.dispose();
  expect(close).toHaveBeenCalledOnce();
  expect(peak).toBe(4);
  expect(task).toHaveBeenCalledTimes(20);
  for (const listener of [received, board]) {
    expect(listener).toHaveBeenCalledTimes(20);
    expect(listener.mock.calls.filter(([t]) => t.id === "2")).toEqual([[{ id: "2", status: "succeeded" }]]);
  }
});

it("断线补查、新增任务和 404 只通知当前订阅者，重连后停止高频轮询", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", class {});
  let stream!: Parameters<typeof api.openTaskStream>[0];
  const task = vi.fn(async (id: string) => {
    if (id === "gone") throw { status: 404 };
    return { id, status: "running" } as Task;
  });
  const subscribe = createTaskFeed({ task, openTaskStream: h => { stream = h; return () => {}; } });
  const missing = vi.fn();
  const listener = subscribe({ ids: new Set(["first"]), receive: vi.fn(), missing });
  await vi.advanceTimersByTimeAsync(1);
  listener.update(new Set(["first", "gone"]));
  await vi.advanceTimersByTimeAsync(1);
  expect(missing).toHaveBeenCalledWith("gone");
  listener.update(new Set(["first"]));
  stream.onError();
  await vi.advanceTimersByTimeAsync(2000);
  expect(task).toHaveBeenCalledTimes(3);
  stream.onOpen();
  await vi.advanceTimersByTimeAsync(4000);
  expect(task).toHaveBeenCalledTimes(4);
  listener.dispose();
  await vi.advanceTimersByTimeAsync(60000);
  expect(task).toHaveBeenCalledTimes(4);
});
