// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../src/client/api";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("任务流按可见范围复用，断线只重建一个连接，最后一次退出才关闭", () => {
  vi.useFakeTimers();
  const sources: Source[] = [];
  class Source {
    static CLOSED = 2;
    readyState = 2;
    onerror = () => {};
    onopen = () => {};
    onmessage = (_event: { data: string }) => {};
    close = vi.fn();
    constructor() { sources.push(this); }
  }
  vi.stubGlobal("EventSource", Source);
  const handlers = () => ({onTask: vi.fn(), onOpen: vi.fn(), onError: vi.fn()});
  const a = handlers(), b = handlers(), library = handlers();
  const closeA = api.openTaskStream(a);
  const closeB = api.openTaskStream(b);
  const closeLibrary = api.openTaskStream(library, "library");
  expect(sources).toHaveLength(2);
  sources[0].onmessage({data: '{"id":"task"}'});
  expect(a.onTask).toHaveBeenCalledOnce();
  expect(b.onTask).toHaveBeenCalledOnce();
  expect(library.onTask).not.toHaveBeenCalled();
  closeA();
  expect(sources[0].close).not.toHaveBeenCalled();
  sources[0].onerror();
  sources[0].onerror();
  vi.advanceTimersByTime(1000);
  expect(sources).toHaveLength(3);
  sources[2].onopen();
  expect(b.onOpen).toHaveBeenCalledOnce();
  closeB();
  closeLibrary();
  expect(sources[2].close).toHaveBeenCalledOnce();
});

it("MJ 传输失败后复用凭证，成功后的主动新操作使用新凭证", async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError("disconnected"))
    .mockImplementation(async () => ({ok:true, json: async () => ({ok:true, data:{id:"result"}})}));
  vi.stubGlobal("fetch", fetch);
  const submit = () => api.midjourneyAction("parent","custom");
  await expect(submit()).rejects.toThrow("disconnected");
  await Promise.all([submit(), submit()]);
  await submit();
  expect(fetch).toHaveBeenCalledTimes(3);
  const keys = fetch.mock.calls.map(call => JSON.parse(call[1].body).operationKey);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toEqual(keys[0]);
  expect(keys[2]).not.toEqual(keys[0]);
});
