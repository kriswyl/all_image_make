// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { WorkspaceSurface } from "../src/client/WorkspaceSurface";
import { HistoryView } from "../src/client/views/HistoryView";
import { api } from "../src/client/api";
import type { Task } from "../src/shared/types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("素材管理只在侧栏收起时显示页内分类与设置", async () => {
  const pages = vi.spyOn(api, "libraryPage").mockResolvedValue({ items: [], hasMore: false });
  const reveal = vi.spyOn(api, "revealMedia").mockResolvedValue({ opened: "fixture" });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const props: React.ComponentProps<typeof HistoryView> = {
    channels: [], tasks: [], references: {} as never,
    onRefresh: vi.fn(), onDelete: vi.fn(), onDeleteSelected: vi.fn(), onClear: vi.fn(),
    onOpenAssetSettings: vi.fn(), onDiagnostics: vi.fn(), onImageTask: vi.fn(), onToast: vi.fn(),
  };
  const render = (controlsInSidebar: boolean) => act(async () => {
    root.render(React.createElement(HistoryView, { ...props, controlsInSidebar }));
  });
  const buttons = () => [...container.querySelectorAll("button")].map(button => button.textContent);
  try {
    await render(true);
    expect(container.querySelector(".filter-tabs")).toBeNull();
    expect(buttons()).toEqual(expect.arrayContaining(["清空记录", "清理失效"]));
    expect(buttons()).not.toContain("素材目录");
    expect(buttons()).not.toContain("设置");
    const search = container.querySelector('[aria-label="搜索素材和记录"]');
    expect(search).not.toBeNull();
    const more = container.querySelector<HTMLButtonElement>('[aria-label="更多素材操作"]')!;
    await act(async () => more.click());
    const openDirectory = container.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
    expect(openDirectory.textContent).toBe("打开素材目录");
    await act(async () => openDirectory.click());
    expect(reveal).toHaveBeenCalledOnce();
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more);

    await render(false);
    expect(container.querySelectorAll(".filter-tabs")).toHaveLength(2);
    expect(buttons()).toEqual(expect.arrayContaining(["素材", "生成记录", "图片", "设置"]));
    expect(container.querySelectorAll('[aria-label="更多素材操作"]')).toHaveLength(1);
    expect(container.querySelector('[aria-label="搜索素材和记录"]')).toBe(search);
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "设置")!.click());
    expect(props.onOpenAssetSettings).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    container.remove();
    pages.mockRestore();
    reveal.mockRestore();
  }
});

it("删除素材后刷新已加载的所有分页，列表不会被清空", async () => {
  const tasks = Array.from({ length: 120 }, (_, index) => ({
    id: `task-${index}`, origin: "upload", prompt: `素材 ${index}`, model: "", channelName: "", status: "succeeded", createdAt: "2026-01-01T00:00:00Z",
    assets: [{ id: `asset-${index}`, title: `素材 ${index}`, fileName: `${index}.png`, mimeType: "image/png", url: `/asset/${index}`, createdAt: "2026-01-01T00:00:00Z" }],
  })) as Task[];
  let available = [...tasks];
  const pages = vi.spyOn(api, "libraryPage").mockImplementation(async ({ offset = 0 }) => ({ items: available.slice(offset, offset + 60), hasMore: offset + 60 < available.length }));
  vi.spyOn(api, "deleteLibraryAsset").mockImplementation(async (id) => { available = available.filter((task) => task.assets[0]?.id !== id); return { deleted: true }; });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const container = document.createElement("div"); document.body.appendChild(container);
  const root = createRoot(container);
  let currentTasks: Task[] = [];
  const render = () => root.render(React.createElement(HistoryView, {
    channels: [], tasks: currentTasks, references: {} as never,
    onRefresh: () => { currentTasks = [...currentTasks]; render(); },
    onDelete: vi.fn(), onDeleteSelected: vi.fn(), onClear: vi.fn(), onOpenAssetSettings: vi.fn(), onDiagnostics: vi.fn(), onImageTask: vi.fn(), onToast: vi.fn(),
  }));
  await act(async () => { render(); await new Promise((resolve) => setTimeout(resolve, 10)); });
  await act(async () => { [...container.querySelectorAll("button")].find((button) => button.textContent === "素材")!.click(); await new Promise((resolve) => setTimeout(resolve, 10)); });
  await act(async () => { [...container.querySelectorAll("button")].find((button) => button.textContent === "加载更多")!.click(); });
  expect(container.querySelectorAll(".library-card-wrap")).toHaveLength(120);
  await act(async () => { (container.querySelectorAll<HTMLButtonElement>(".library-card-delete")[100]!).click(); });
  expect(container.querySelectorAll(".library-card-wrap")).toHaveLength(119);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(container.querySelectorAll(".library-card-wrap")).toHaveLength(119);
  expect(pages.mock.calls.some(([options]) => options.offset === 60)).toBe(true);
  act(() => root.unmount()); container.remove(); vi.restoreAllMocks();
});

it("后台释放历史行，返回时恢复勾选、半选和滚动位置", async () => {
  vi.useFakeTimers();
  const items = ["a", "b"].map(id => ({ id, prompt: id, channelName: "频道", model: "m", assets: [],
    status: "succeeded", createdAt: "2026-01-01T00:00:00Z" } as unknown as Task));
  const pages = vi.spyOn(api, "libraryPage").mockResolvedValue({ items, hasMore: false });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const noop = vi.fn();
  const render = (active: boolean) => act(async () => root.render(React.createElement(WorkspaceSurface, {
    active, view: "history", children: React.createElement(HistoryView, {
      channels: [], tasks: items, references: {} as never, onRefresh: noop, onDelete: noop,
      onDeleteSelected: noop, onClear: noop, onOpenAssetSettings: noop, onDiagnostics: noop, onImageTask: noop, onToast: noop,
    }),
  })));
  try {
    await render(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    const surface = host.querySelector<HTMLElement>(".workspace-surface")!;
    act(() => host.querySelector<HTMLInputElement>("tbody input")!.click());
    surface.scrollTop = 650;
    surface.dispatchEvent(new Event("scroll"));
    await render(false);
    expect(host.querySelector("tbody")).toBeNull();
    surface.scrollTop = 0;
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(pages).toHaveBeenCalledOnce();
    await render(true);
    expect(surface.scrollTop).toBe(650);
    expect(host.querySelector<HTMLInputElement>("tbody input")?.checked).toBe(true);
    expect(host.querySelector<HTMLInputElement>("thead input")?.indeterminate).toBe(true);
    pages.mockImplementationOnce(() => new Promise(() => {}));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(pages).toHaveBeenCalledTimes(2);
    await render(false);
    expect(pages.mock.calls[1][1]?.aborted).toBe(true);
  } finally {
    act(() => root.unmount());
    host.remove();
    pages.mockRestore();
    vi.useRealTimers();
  }
});

it("长记录表按实际高度占位，跨页全选和离屏勾选不依赖已挂载的行", async () => {
  vi.useFakeTimers();
  const items = Array.from({ length: 120 }, (_, i) => ({ id: String(i), prompt: String(i), channelName: "频道",
    model: "m", assets: [], status: "succeeded", createdAt: "2026-01-01T00:00:00Z" } as unknown as Task));
  const pages = vi.spyOn(api, "libraryPage").mockImplementation(async ({ offset = 0 }) =>
    ({ items: offset ? [items[59], ...items.slice(60)] : items.slice(0, 60), hasMore: offset === 0 }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const noop = vi.fn();
  const render = (active: boolean) => act(async () => root.render(React.createElement(WorkspaceSurface, {
    active, view: "history", children: React.createElement(HistoryView, {
      channels: [], tasks: items, references: {} as never, onRefresh: noop, onDelete: noop,
      onDeleteSelected: noop, onClear: noop, onOpenAssetSettings: noop, onDiagnostics: noop, onImageTask: noop, onToast: noop,
    }),
  })));
  try {
    await render(true);
    const surface = host.querySelector<HTMLElement>(".workspace-surface")!;
    Object.defineProperty(surface, "clientHeight", { value: 300 });
    let width = 900;
    const geometry = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, this.tagName === "TBODY" ? -surface.scrollTop : 0, width, this instanceof HTMLTableRowElement && this.sectionRowIndex % 2 ? 80 : width / 10 - 20);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "加载更多")!.click(); });
    const row = (index: number) => host.querySelectorAll<HTMLTableRowElement>("tbody tr")[index];
    const checkbox = (index: number) => row(index).querySelector("input")!;
    expect(host.querySelectorAll("tbody tr")).toHaveLength(120);
    expect(row(51).style.height).toBe("80px");
    act(() => host.querySelector<HTMLInputElement>("thead input")!.click());
    const scrollTo = (top: number) => act(() => {
      surface.scrollTop = top;
      surface.dispatchEvent(new Event("scroll"));
    });
    scrollTo(3800);
    expect(checkbox(51).checked).toBe(true);
    act(() => checkbox(51).click());
    scrollTo(0);
    expect(row(51).querySelector("input")).toBeNull();
    await render(false);
    expect(host.querySelector("tbody")).toBeNull();
    width = 1000;
    await render(true);
    expect(row(50).style.height).toBe("80px");
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(host.querySelectorAll("tbody tr")).toHaveLength(120);
    scrollTo(4100);
    expect(checkbox(51).checked).toBe(false);
    expect(checkbox(52).checked).toBe(true);
    expect(host.querySelector<HTMLInputElement>("thead input")!.indeterminate).toBe(true);
    act(() => surface.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })));
    expect(host.querySelectorAll("tbody input")).toHaveLength(120);
    geometry.mockRestore();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
