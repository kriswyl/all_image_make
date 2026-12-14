// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { UserBubble } from "../src/client/chat/MessageBubble";
import { ToolCard } from "../src/client/chat/ToolCard";
import type { CanvasAsset, ChatMessage } from "../src/shared/agent-types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each([false, true])("同一对话工具结果显示 6 张图片（结果带 assetIds：%s）", explicit => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const preview = vi.fn();
  const ids = Array.from({ length: 6 }, (_, index) => `layer-${index}`);
  const makeEntry = (id: string, taskId: string): CanvasAsset => ({
    source: "generate", round: 1, prompt: "拆图",
    asset: { id, taskId, thumbUrl: `/small/${id}`, fileName: `${id}.png`, url: `/api/assets/${id}/file`, mimeType: "image/png", byteSize: 100, createdAt: "2026-12-08" },
  });
  const assets = [...ids.map(id => makeEntry(id, "layer-task")), makeEntry("unrelated", "another-task")];
  const message: ChatMessage = {
    id: "image-result", conversationId: "chat", seq: 1, role: "tool", status: "ok", toolName: "edit_image", content: "拆图成功",
    assetRefs: [], documents: [], createdAt: "2026-12-08T00:00:00Z", plan: null, confirm: null, toolArgs: null,
    taskId: "layer-task", assetId: ids[0]!, errorMessage: null,
    toolResult: { ok: true, summary: "拆图成功", assetId: ids[0]!, ...(explicit ? { assetIds: ids } : {}) },
  };
  try {
    act(() => root.render(<ToolCard message={message} result={null} assets={assets} onPreview={preview} />));
    expect(host.querySelectorAll('.tool-card-image-grid button')).toHaveLength(6);
    const thumb = host.querySelector<HTMLImageElement>('.tool-card-image-grid button[aria-label="查看第 6 张图片"] img')!;
    expect(thumb.getAttribute("src")).toBe("/small/layer-5");
    act(() => { thumb.dispatchEvent(new Event("error")); });
    expect(thumb.src).toMatch(/^data:image\//);
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="查看第 6 张图片"]')!.click());
    expect(preview).toHaveBeenCalledWith("layer-5");
    expect(host.querySelector('img[src*="unrelated"]')).toBeNull();
  } finally { act(() => root.unmount()); }
});

it("消息附件优先使用缩略图，失败后仍可点击查看原图", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const preview = vi.fn();
  const message: ChatMessage = {
    id: "upload-message", conversationId: "chat", seq: 1, role: "user", status: "ok", content: "",
    assetId: "upload", assetRefs: ["ref", "unknown"], documents: [], createdAt: "2026-12-08T00:00:00Z",
    plan: null, confirm: null, toolName: null, toolArgs: null, toolResult: null, taskId: null, errorMessage: null,
  };
  const asset = { id: "upload", taskId: "task", fileName: "upload.png", mimeType: "image/png", byteSize: 10,
    url: "/original/upload.png", thumbUrl: "/small/upload", createdAt: "2026-12-08" };
  try {
    act(() => root.render(<UserBubble message={message} asset={asset} onPreview={preview}
      lookupAsset={id => id === "ref" ? { ...asset, id, thumbUrl: "/small/ref" } : undefined} />));
    const images = [...host.querySelectorAll(".chat-bubble-thumb img")];
    expect(images.map(img => img.getAttribute("src"))).toEqual(["/small/upload", "/small/ref", "/api/assets/unknown/thumb"]);
    act(() => { for (const img of images) img.dispatchEvent(new Event("error")); });
    for (const img of images) expect(img.getAttribute("src")).toMatch(/^data:image\//);
    act(() => images[1]!.closest("button")!.click());
    expect(preview).toHaveBeenCalledWith("ref");
  } finally { act(() => root.unmount()); }
});

it.each(["paired", "legacy", "standalone"] as const)("查找能力卡片的详情只在展开时显示（%s）", (kind) => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const message: ChatMessage = {
    id: "call", conversationId: "chat", seq: 1, role: "assistant", status: "ok",
    toolName: "capability_search", toolArgs: { query: "文档" }, content: "",
    assetRefs: [], documents: [], createdAt: "2026-12-04T00:00:00Z",
    plan: null, toolResult: null, confirm: null, taskId: null, assetId: null, errorMessage: null,
  };
  const summary = "已开启 2 个能力：doc_list（查看文件）；doc_create（创建文件）。下一轮可以直接调用。";
  const result: ChatMessage = {
    ...message, id: "result", seq: 2, role: "tool", content: summary,
    toolResult: { ok: true, summary, ...(kind === "legacy" ? {} : { data: { capabilitySearch: { activated: ["doc_list", "doc_create"] } } }) },
  };
  try {
    act(() => root.render(<ToolCard message={kind === "standalone" ? result : message} result={result} />));
    const pill = host.querySelector<HTMLButtonElement>(".tool-pill")!;
    expect(pill.textContent).toContain(kind === "legacy" ? "查找完成" : "已开启 2 个能力");
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(host.textContent).not.toContain("doc_create");

    act(() => pill.click());
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelectorAll(".tool-card-result")).toHaveLength(1);
    expect(host.querySelector(".tool-card-result")?.textContent).toBe(summary);
    expect(host.querySelector(".tool-card-body")).toBeNull();

    act(() => pill.click());
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(host.textContent).not.toContain("doc_create");
  } finally {
    act(() => root.unmount());
  }
});

it.each([
  { toolName: "presentation_spec_update", status: "error", pairing: "paired", summary: "提供的页数原话不在当前用户消息中，未保存契约" },
  { toolName: "presentation_spec_update", status: "error", pairing: "standalone", summary: "提供的页数原话不在当前用户消息中，未保存契约" },
  { toolName: "view_images", status: "ok", pairing: "paired", summary: "已加载 #daa0、#722e、#8ec9、#e467、#02a9" },
  { toolName: "view_images", status: "ok", pairing: "standalone", summary: "已加载 #daa0、#722e、#8ec9、#e467、#02a9" },
] as const)("$toolName 只在展开时显示一份文本结果（$pairing）", ({ toolName, status, pairing, summary }) => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const message: ChatMessage = {
    id: "call", conversationId: "chat", seq: 1, role: "assistant", status: "ok",
    toolName, toolArgs: { intent: "update" }, content: "我先核对当前内容。",
    assetRefs: [], documents: [], createdAt: "2026-12-07T00:00:00Z",
    plan: null, toolResult: null, confirm: null, taskId: null, assetId: null, errorMessage: null,
  };
  const result: ChatMessage = {
    ...message, id: "result", seq: 2, role: "tool", status, content: pairing === "paired" ? summary : "",
    toolArgs: null, toolResult: { ok: status === "ok", summary },
  };
  try {
    const paired = pairing === "paired";
    act(() => root.render(<ToolCard message={paired ? message : result} result={paired ? result : null} />));
    const pill = host.querySelector<HTMLButtonElement>(".tool-pill")!;
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(pill.querySelector(".tool-pill-arg")?.textContent).toBe(summary);
    expect(host.querySelector(".tool-card-result")).toBeNull();
    expect(host.querySelector(".tool-card-say")?.textContent ?? null).toBe(paired ? message.content : null);

    act(() => pill.click());
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelectorAll(".tool-card-result")).toHaveLength(1);
    expect(host.querySelector(".tool-card-result")?.textContent).toBe(summary);
    expect(pill.textContent).not.toContain(summary);
    expect(host.querySelector(".tool-card-body")).toBeNull();
    expect(host.querySelector(".tool-card-foot")).toBeNull();

    act(() => pill.click());
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector(".tool-card-result")).toBeNull();
  } finally {
    act(() => root.unmount());
  }
});

it("没有结果说明或可展开参数的卡片只显示工具状态", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const result: ChatMessage = {
    id: "empty", conversationId: "chat", seq: 1, role: "tool", status: "ok", toolName: "view_images",
    toolArgs: null, content: "  ", assetRefs: [], documents: [], createdAt: "2026-12-07T00:00:00Z",
    plan: null, toolResult: { ok: true, summary: "" }, confirm: null, taskId: null, assetId: null, errorMessage: null,
  };
  try {
    act(() => root.render(<ToolCard message={result} result={null} />));
    const pill = host.querySelector<HTMLButtonElement>(".tool-pill")!;
    expect(pill.disabled).toBe(true);
    expect(pill.getAttribute("aria-expanded")).toBeNull();
    expect(pill.querySelector(".tool-pill-chevron")).toBeNull();
    expect(host.querySelector(".tool-card-body")).toBeNull();
  } finally {
    act(() => root.unmount());
  }
});

it("联网工具卡显示进度，展开后可以打开实际来源并查看切换原因", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const message: ChatMessage = {
    id: "search", conversationId: "chat", seq: 1, role: "assistant", status: "pending",
    toolName: "web_search", toolArgs: { query: "模型参考图限制" }, content: "正在搜索网页 · Firecrawl Keyless",
    assetRefs: [], documents: [], createdAt: "2026-11-20T00:00:00Z",
    plan: null, toolResult: null, confirm: null, taskId: null, assetId: null, errorMessage: null,
  };
  try {
    act(() => root.render(<ToolCard message={message} result={null} />));
    expect(host.textContent).toContain("正在搜索网页 · Firecrawl Keyless");
    const result: ChatMessage = { ...message, id: "result", seq: 2, role: "tool", status: "ok",
      content: "找到 1 条搜索结果，尚未读取原文",
      toolResult: { ok: true, summary: "找到 1 条搜索结果，尚未读取原文", data: { web: {
        provider: "tavily", attempts: [{ provider: "firecrawl", error: "HTTP 429" }],
        sources: [{ url: "https://docs.example.com/video", title: "模型文档", snippet: "参考图参数" }],
      } } },
    };
    act(() => root.render(<ToolCard message={{ ...message, content: "", status: "ok" }} result={result} />));
    act(() => host.querySelector<HTMLButtonElement>(".tool-pill")!.click());
    expect(host.textContent).toContain("联网服务 · Tavily");
    expect(host.textContent).toContain("Firecrawl Keyless · HTTP 429");
    expect(host.textContent).toContain("尚未读取原文");
    const citation = host.querySelector(".tool-card-web-sources a");
    expect(citation?.getAttribute("href")).toBe("https://docs.example.com/video");
    expect(citation?.textContent).toBe("模型文档");
  } finally {
    act(() => root.unmount());
  }
});
