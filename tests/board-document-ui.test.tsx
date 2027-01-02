// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError, api } from "../src/client/api";
import { useBoard } from "../src/client/board/useBoard";
import { BoardCanvas } from "../src/client/board/BoardCanvas";
import { BoardMaterialDialog } from "../src/client/board/BoardMaterialDialog";
import { BoardWorkspace } from "../src/client/board/BoardWorkspace";
import { useBoardDocument } from "../src/client/board/useBoardDocument";
import { WorkspaceSurface } from "../src/client/WorkspaceSurface";
import { createEmptyBoardDoc, DEFAULT_BOARD_VIEWPORT, directUpstreamImages, type BoardView } from "../src/shared/board";
import type { Asset, Task } from "../src/shared/types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function board(id: string, version = 1): BoardView {
  return {
    id, version, title: id, doc: createEmptyBoardDoc(), viewport: DEFAULT_BOARD_VIEWPORT,
    selection: [], uiState: {}, threadId: `thread-${id}`, canUndo: false, canRedo: false,
  };
}

it.each([["image", false], ["video", false], ["image", true]] as const)("画布 %s 配置节点选图后保存连线（项目内 %s）", async (mode, withinProject) => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return this.matches(".board-canvas") ? new DOMRect(0, 0, 1000, 800) : new DOMRect(400, 400, 120, 30);
  });
  const initial = board("reference");
  if (withinProject) initial.projectId = "project";
  const time = new Date().toISOString();
  initial.viewport = { x: 12, y: 12, scale: 1 };
  initial.selection = ["config"];
  initial.doc.nextRef = 2;
  initial.doc.nodes = [{ type: "config", id: "config", ref: "n1", title: "配置节点", mode,
    x: 300, y: 150, width: 330, height: 240, createdAt: time, updatedAt: time,
    prompt: "测试", count: 1, useUpstreamText: true, status: "idle" }];
  const asset: Asset = { id: "reference-image", taskId: "upload", fileName: "fixture.png", mimeType: "image/png",
    url: "/fixture.png", byteSize: 100, createdAt: time, title: "测试参考图" };
  vi.spyOn(api, "boards").mockResolvedValue([{ id: initial.id, title: initial.title, threadId: initial.threadId,
    nodeCount: 1, edgeCount: 0, updatedAt: "" }]);
  vi.spyOn(api, "board").mockResolvedValue(initial);
  vi.spyOn(api, "boardAssets").mockResolvedValue([]);
  const publicPage = vi.spyOn(api, "libraryPage").mockResolvedValue({ items: [{ assets: [asset] } as Task], hasMore: false });
  const projectPage = vi.spyOn(api, "boardProjectAssets").mockResolvedValue({ items: [asset], hasMore: false });
  vi.spyOn(api, "capabilities").mockResolvedValue({ manifest: "", aliases: [] });
  vi.spyOn(api, "settings").mockResolvedValue({
    assetsDir: "", defaultAssetsDir: "", documentsDir: "", defaultDocumentsDir: "",
    geminiImageSize: "1K", imageConfirmPolicy: "batch_only",
    defaultImageAlias: "", defaultVideoAlias: "", defaultMusicAlias: "", defaultSpeechAlias: "", defaultAudioAlias: "",
  });
  vi.spyOn(api, "openConversationStream").mockReturnValue(() => {});
  vi.spyOn(api, "brains").mockResolvedValue([]);
  vi.spyOn(api, "conversation").mockResolvedValue({
    id: initial.threadId, title: initial.title, kind: "board", boardId: initial.id,
    brainChannelId: "", brainModel: "", status: "idle", running: false,
    videoConfirmPolicy: "always", visionEnabled: true, verbatimPrompt: false,
    autoContinueCount: 0, taskCount: 0, createdAt: time, updatedAt: time,
    contextSummary: null, messages: [], canvasAssetIds: [], canvasImages: [], sessionImages: [], mediaAssets: [], storyboardCount: 0,
    usage: { contextTokens: 0, promptTokens: 0, completionTokens: 0, reasoningTokens: 0, calls: 0 },
  });
  const linkAsset = vi.spyOn(api, "linkBoardAsset").mockResolvedValue(asset);
  const saveBoard = vi.spyOn(api, "saveBoard").mockImplementation(async (_id, input) => ({ ...initial, version: 2, doc: input.doc }));
  const network = vi.fn().mockRejectedValue(new Error("测试未配置的网络请求"));
  vi.stubGlobal("fetch", network);
  const dimensions = vi.spyOn(api, "assetDimensions").mockResolvedValue({ width: 7680, height: 4320 });
  const host = document.createElement("div");
  const root = createRoot(host);
  document.body.append(host);
  const onToast = vi.fn();
  const noop = () => {};
  async function clickButton(name: string) {
    const button = [...document.querySelectorAll("button")].find((item) =>
      item.textContent?.trim() === name || item.getAttribute("aria-label") === name);
    expect(button, name).toBeDefined();
    await act(async () => { button!.click(); });
  }
  try {
    await act(async () => {
      root.render(<BoardWorkspace sidebarHost={null} sidebarOpen={false} onOpenMenu={noop} onBoardSelected={noop} onToast={onToast} />);
    });
    const previousCalls = vi.mocked(api.capabilities).mock.calls.length;
    await act(async () => {
      root.render(<BoardWorkspace channels={[]} sidebarHost={null} sidebarOpen={false} onOpenMenu={noop} onBoardSelected={noop} onToast={onToast} />);
    });
    expect(api.capabilities).toHaveBeenCalledTimes(previousCalls + 1);
    await clickButton(mode === "image" ? "添加输入" : "参考内容");
    await clickButton("本地上传或资源库");
    if (withinProject) {
      expect(document.querySelector(".board-material-sources")?.textContent).toContain("项目素材");
    } else await clickButton("公共素材");
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    if (withinProject) {
      expect(projectPage).toHaveBeenCalledWith(initial.id, { offset: 0, query: "", kind: "image" });
      expect(publicPage).not.toHaveBeenCalled();
      expect(document.querySelector('[aria-label="从画布移除所选素材"]')).toBeNull();
    }
    await clickButton("测试参考图");
    await clickButton("添加引用");
    await act(async () => { await vi.advanceTimersByTimeAsync(450); });
    expect(linkAsset).toHaveBeenCalledWith(initial.id, asset.id);
    expect(onToast).not.toHaveBeenCalledWith("error", expect.any(String));
    expect(document.querySelector(".board-material-dialog")).toBeNull();
    const savedDoc = saveBoard.mock.calls.at(-1)?.[1].doc;
    expect(savedDoc?.nodes).toHaveLength(2);
    expect(directUpstreamImages(savedDoc!, "config")).toMatchObject([{ type: "image", assetId: asset.id }]);
    expect(dimensions).toHaveBeenCalledWith(asset.id, expect.any(AbortSignal));
    expect(network).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it.each(["保存", "插入"])("项目素材%s期间切板不刷新或写入新画布", async step => {
  vi.useFakeTimers();
  const container = document.createElement("div");
  const root = createRoot(container);
  const view = { ...board("a"), projectId: "project" };
  const asset: Asset = { id: "asset", taskId: "task", fileName: "shot.png", mimeType: "image/png",
    url: "/shot.png", byteSize: 100, createdAt: new Date().toISOString() };
  vi.spyOn(api, "boardProjectAssets").mockResolvedValue({ items: [asset], hasMore: false });
  let current = "a";
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const insert = vi.spyOn(api, "addAssetsToBoard").mockImplementation(async () => {
    await wait;
    return { board: view, added: [{ assetId: asset.id, nodeRef: "n1" }], skipped: 0 };
  });
  const reload = vi.fn(), setAssets = vi.fn(), close = vi.fn();
  const controller = { view, reload, ensureSaved: async () => { if (step === "保存") await wait; return true; } } as unknown as ReturnType<typeof useBoard>;
  try {
    await act(async () => root.render(<BoardMaterialDialog board={controller} currentId="a" isCurrentBoard={id => current === id}
      boardAssets={[]} assetSearch="" setAssetSearch={vi.fn()} assetType="all" setAssetType={vi.fn()} setAssets={setAssets}
      targetNodeId={null} onPreview={vi.fn()} previewOpen={false} onClose={close} onToast={vi.fn()} />));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(container.querySelector(".board-material-cover img")).toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>(".board-material-tile")!.click());
    await act(async () => container.querySelector<HTMLButtonElement>(".board-material-footer .board-material-primary")!.click());
    current = "b";
    await act(async () => release());
    if (step === "保存") expect(insert).not.toHaveBeenCalled();
    else expect(insert).toHaveBeenCalledWith("a", [{ assetId: asset.id }], "project");
    expect(reload).not.toHaveBeenCalled();
    expect(setAssets).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  } finally { act(() => root.unmount()); }
});

async function mountBoard(initialId: string) {
  const root = createRoot(document.createElement("div"));
  const toast = vi.fn();
  let state!: ReturnType<typeof useBoardDocument>;
  function Harness({ id }: { id: string }) {
    state = useBoardDocument(id, toast);
    return null;
  }
  const show = (id: string) => act(async () => { root.render(<Harness id={id} />); });
  await show(initialId);
  return { show, get state() { return state; }, toast, unmount: () => act(() => root.unmount()) };
}

it("重新打开画布时找回已同步的视频并保留原节点位置", async () => {
  vi.useFakeTimers();
  const initial = board("recover");
  const at = new Date().toISOString();
  initial.doc.nextRef = 3;
  initial.doc.nodes = [
    { id: "config", ref: "n1", type: "config", title: "配置", x: 0, y: 0, width: 320, height: 200, createdAt: at, updatedAt: at,
      mode: "video", prompt: "原提示词", count: 1, useUpstreamText: true, status: "failed", lastTaskId: "old-task" },
    { id: "video", ref: "n2", type: "video", title: "视频", x: 320, y: 20, width: 320, height: 200, createdAt: at, updatedAt: at,
      source: "generated", status: "failed", assetId: null, taskId: "old-task" },
  ];
  vi.spyOn(api, "board").mockResolvedValue(initial);
  vi.spyOn(api, "task").mockResolvedValue({ id: "old-task", status: "succeeded", assets: [
    { id: "video-asset", taskId: "old-task", fileName: "result.mp4", mimeType: "video/mp4", url: "/sample.mp4", byteSize: 42, createdAt: at },
  ] } as Task);
  const save = vi.spyOn(api, "saveBoard").mockImplementation(async (_id, input) => ({ ...initial, version: 2, doc: input.doc }));
  const toast = vi.fn();
  const root = createRoot(document.createElement("div"));
  function Harness() { useBoard(initial.id, toast); return null; }
  try {
    await act(async () => { root.render(<Harness />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(save.mock.calls[0]?.[1].doc.nodes).toMatchObject([
      { id: "config", status: "succeeded", prompt: "原提示词" },
      { id: "video", status: "succeeded", taskId: "old-task", assetId: "video-asset", x: 320, y: 20 },
    ]);
  } finally { act(() => root.unmount()); }
});

it("保存期间继续编辑，后续保存使用已确认的版本和最新文档", async () => {
  vi.useFakeTimers();
  const initial = board("a");
  vi.spyOn(api, "board").mockResolvedValue(initial);
  let finishFirst!: (value: BoardView) => void;
  const save = vi.spyOn(api, "saveBoard")
    .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
    .mockImplementation(async (_id, input) => ({ ...initial, version: 3, doc: input.doc }));
  const ui = await mountBoard("a");
  try {
    act(() => ui.state.applyLocal(doc => ({ ...doc, nextRef: 2 }), "first"));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    act(() => ui.state.applyLocal(doc => ({ ...doc, nextRef: 3 }), "second"));
    await act(async () => { finishFirst({ ...initial, version: 2, doc: { ...initial.doc, nextRef: 2 } }); });
    expect(ui.state.view?.doc.nextRef).toBe(3);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(save).toHaveBeenNthCalledWith(2, "a", { baseVersion: 2, doc: { ...initial.doc, nextRef: 3 }, reason: "second" });
    expect(ui.state.view?.version).toBe(3);
  } finally { ui.unmount(); }
});

it("生成提交期间继续编辑，回包合并结果节点并接着保存本地修改", async () => {
  vi.useFakeTimers();
  const initial = board("submit");
  const base = { x: 0, y: 0, width: 300, height: 200, title: "", createdAt: "", updatedAt: "" };
  initial.doc.nodes = [{ ...base, id: "text", ref: "n1", type: "text", text: "原文" },
    { ...base, id: "image", ref: "n2", type: "image", assetId: null, source: "generated", status: "empty" }];
  initial.doc.nextRef = 3;
  vi.spyOn(api, "board").mockResolvedValue(initial);
  let finish!: (result: Awaited<ReturnType<typeof api.generateBoardNode>>) => void;
  vi.spyOn(api, "generateBoardNode").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const save = vi.spyOn(api, "saveBoard").mockImplementation(async (_id, input) => ({ ...initial, version: 3, doc: input.doc }));
  const root = createRoot(document.createElement("div"));
  const toast = vi.fn();
  let state!: ReturnType<typeof useBoard>;
  function Harness() { state = useBoard(initial.id, toast); return null; }
  try {
    await act(async () => root.render(<Harness />));
    let request!: ReturnType<typeof state.generate>;
    await act(async () => { request = state.generate("image"); });
    expect(state.submitting).toBe(true);
    act(() => {
      state.updateNode("text", { text: "新文本" });
      state.addNode("text", { x: 80, y: 80 });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(450); });
    expect(save).not.toHaveBeenCalled();
    const remote = { ...initial, version: 2, doc: { ...initial.doc, nextRef: 4,
      nodes: [...initial.doc.nodes, { ...base, id: "result", ref: "n3", type: "image" as const, assetId: null, status: "empty" as const, source: "generated" as const }] } };
    await act(async () => {
      finish({ board: remote, kind: "image", task: null, resultNodeIds: ["result"], configNodeId: "image", prompt: "", modelAlias: "", referenceCount: 0 });
      await request;
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(state.view?.doc.nodes[0]).toMatchObject({ text: "新文本" });
    expect(state.view?.doc.nodes.map((node) => node.ref)).toEqual(["n1", "n2", "n3", "n4"]);
    expect(save).toHaveBeenCalledWith(initial.id, expect.objectContaining({ baseVersion: 2 }));
  } finally { act(() => root.unmount()); }
});

it("切板后旧保存响应不覆盖新板，版本冲突使用服务端快照", async () => {
  vi.useFakeTimers();
  vi.spyOn(api, "board").mockImplementation(async id => board(id));
  let finishFirst!: (value: BoardView) => void;
  const latest = { ...board("b", 4), title: "别处更新" };
  const save = vi.spyOn(api, "saveBoard")
    .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
    .mockRejectedValueOnce(new ApiError("版本冲突", 409, "BOARD_VERSION_CONFLICT", { board: latest }));
  const ui = await mountBoard("a");
  try {
    act(() => ui.state.applyLocal(doc => ({ ...doc, nextRef: 2 }), "old"));
    await ui.show("b");
    expect(save).toHaveBeenCalledWith("a", expect.objectContaining({ baseVersion: 1 }));
    await act(async () => { finishFirst(board("a", 2)); });
    expect(ui.state.view?.id).toBe("b");
    act(() => ui.state.applyLocal(doc => ({ ...doc, nextRef: 2 }), "conflicting"));
    await act(async () => { await ui.state.flush(); });
    expect(ui.state.view).toEqual(latest);
    expect(ui.toast).toHaveBeenCalledWith("error", "无限画布已在别处更新，已重新加载");
  } finally { ui.unmount(); }
});

it.each([false, true])("切板仍保存旧板的后续编辑，旧板首次保存需要重试：%s", async (retry) => {
  vi.useFakeTimers();
  const saved = new Map([["a", board("a")], ["b", board("b")]]);
  vi.spyOn(api, "board").mockImplementation(async id => saved.get(id)!);
  let releaseFirst!: () => void;
  const firstRequest = new Promise<void>(resolve => { releaseFirst = resolve; });
  let firstA = true;
  const save = vi.spyOn(api, "saveBoard").mockImplementation(async (id, input) => {
    if (id === "a" && firstA) {
      firstA = false;
      await firstRequest;
      if (retry) throw new ApiError("服务重启", 503, "UNAVAILABLE");
    }
    const current = saved.get(id)!;
    expect(input.baseVersion).toBe(current.version);
    const next = { ...current, version: current.version + 1, doc: input.doc };
    saved.set(id, next);
    return next;
  });
  const ui = await mountBoard("a");
  try {
    act(() => ui.state.applyLocal(doc => ({ ...doc, nextRef: 2 }), "first"));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    act(() => ui.state.applyLocal(doc => ({ ...doc, nextRef: 3 }), "second"));
    await ui.show("b");
    act(() => ui.state.applyLocal(doc => ({ ...doc, nextRef: 7 }), "new-board"));
    await act(async () => { await ui.state.flush(); });
    expect(saved.get("b")?.doc.nextRef).toBe(7);

    await ui.show("a");
    expect(ui.state.view?.doc.nextRef).toBe(3);
    await ui.show("b");
    await act(async () => { releaseFirst(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(retry ? 2_000 : 0); });
    expect(save).toHaveBeenLastCalledWith("a", expect.objectContaining({
      baseVersion: retry ? 1 : 2, doc: expect.objectContaining({ nextRef: 3 }), reason: "second",
    }));
    expect(ui.state.view).toMatchObject({ id: "b", doc: { nextRef: 7 } });
    await ui.show("a");
    expect(ui.state.view).toMatchObject({ id: "a", doc: { nextRef: 3 } });
  } finally { ui.unmount(); }
});

it("助手增量及同板刷新保留当前缩放和选区，只移除已删除节点的选中状态", async () => {
  vi.useFakeTimers();
  const initial = board("a");
  initial.doc.nextRef = 3;
  const text = { type: "text" as const, title: "节点", text: "内容", x: 40, y: 50,
    width: 200, height: 120, createdAt: "", updatedAt: "" };
  initial.doc.nodes = [{ ...text, id: "keep", ref: "n1" }, { ...text, id: "remove", ref: "n2" }];
  const read = vi.spyOn(api, "board").mockResolvedValue(initial);
  const saveSelection = vi.spyOn(api, "saveBoardSelection").mockResolvedValue({ saved: true });
  vi.spyOn(api, "saveBoardViewport").mockResolvedValue(initial);
  const ui = await mountBoard("a");
  const viewport = { x: 150, y: 230, scale: 1.8 };
  try {
    act(() => {
      ui.state.setViewport(viewport);
      ui.state.setSelection(["keep", "remove"]);
      expect(ui.state.applyDelta({
        boardId: "a", baseVersion: 1, version: 2, nextRef: 3, nodes: [], edges: [], groups: [],
        removedNodeIds: ["remove"], removedEdgeIds: [], removedGroupIds: [],
      })).toBe(true);
    });
    expect(ui.state.viewport).toEqual(viewport);
    expect(ui.state.selection).toEqual(["keep"]);
    read.mockResolvedValue({ ...initial, version: 3, doc: { ...initial.doc, nodes: [initial.doc.nodes[0]!] } });
    await act(async () => { await ui.state.reload(); });
    expect(ui.state.view?.version).toBe(3);
    expect(ui.state.viewport).toEqual(viewport);
    expect(ui.state.selection).toEqual(["keep"]);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(saveSelection).toHaveBeenCalledExactlyOnceWith("a", ["keep"]);
  } finally { ui.unmount(); }
});

it("上传图片期间切板，素材仍属于原画布，当前画布不生成节点或触发保存", async () => {
  vi.useFakeTimers();
  vi.spyOn(api, "board").mockImplementation(async id => board(id));
  let finishUpload!: (asset: Asset) => void;
  const upload = vi.spyOn(api, "uploadBoardAsset").mockImplementation(() => new Promise(resolve => { finishUpload = resolve; }));
  const save = vi.spyOn(api, "saveBoard").mockImplementation(async (id, input) => ({ ...board(id), doc: input.doc }));
  const root = createRoot(document.createElement("div"));
  const toast = vi.fn();
  let state!: ReturnType<typeof useBoard>;
  function Harness({ id }: { id: string }) { state = useBoard(id, toast); return null; }
  const show = (id: string) => act(async () => root.render(<Harness id={id} />));
  const file = new File(["image"], "参考图.png", { type: "image/png" });
  try {
    await show("a");
    let pending!: ReturnType<typeof state.uploadAsset>;
    act(() => { pending = state.uploadAsset(file); });
    expect(upload).toHaveBeenCalledExactlyOnceWith("a", file);
    await show("b");
    await act(async () => {
      finishUpload({ id: "a-image", taskId: "upload", fileName: "a.png", url: "/a.png",
        mimeType: "image/png", byteSize: file.size, createdAt: "" });
      expect(await pending).toBeNull();
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(state.view).toMatchObject({ id: "b", doc: { nodes: [] } });
    expect(save).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("success", "图片已上传到原画布的素材库");
  } finally { act(() => root.unmount()); }
});

it.each(["导入模板", "恢复历史"] as const)("%s 的旧画布响应不会覆盖切换后的画布", async (action) => {
  vi.spyOn(api, "board").mockImplementation(async id => board(id));
  let finish!: (value: BoardView) => void;
  const response = new Promise<BoardView>(resolve => { finish = resolve; });
  const importTemplate = vi.spyOn(api, "importTemplateToBoard")
    .mockImplementation(async () => ({ board: await response, addedNodes: 1 }));
  const restoreVersion = vi.spyOn(api, "restoreBoardVersion").mockReturnValue(response);
  const root = createRoot(document.createElement("div"));
  const toast = vi.fn();
  let state!: ReturnType<typeof useBoard>;
  function Harness({ id }: { id: string }) {
    state = useBoard(id, toast);
    return null;
  }
  const show = (id: string) => act(async () => { root.render(<Harness id={id} />); });

  try {
    await show("a");
    let pending!: Promise<number | null | void>;
    await act(async () => {
      pending = action === "导入模板" ? state.importTemplate("template") : state.restoreVersion(2);
    });
    if (action === "导入模板") expect(importTemplate).toHaveBeenCalledWith("a", "template");
    else expect(restoreVersion).toHaveBeenCalledWith("a", 2, 1);
    await show("b");
    await act(async () => {
      finish(board("a", 3));
      await pending;
    });
    expect(state.view?.id).toBe("b");
    expect(state.view?.version).toBe(1);
  } finally { act(() => root.unmount()); }
});

it("多图任务的前一张结果卡已删除时，剩余卡仍接收自己的图片", async () => {
  const initial = board("a");
  initial.doc.nodes = [{
    id: "second", ref: "n2", type: "image", x: 420, y: 80, width: 240, height: 240,
    title: "结果 2", createdAt: "", updatedAt: "", source: "generated", status: "loading",
    assetId: null, taskId: "batch", resultIndex: 1,
  }];
  vi.spyOn(api, "board").mockResolvedValue(initial);
  vi.spyOn(api, "task").mockResolvedValue({
    id: "batch", status: "succeeded", assets: [
      { id: "first-image", mimeType: "image/png" }, { id: "second-image", mimeType: "image/png" },
    ],
  } as Task);
  vi.spyOn(api, "saveBoard").mockImplementation(async (_id, input) => ({ ...initial, version: 2, doc: input.doc }));
  const root = createRoot(document.createElement("div"));
  let state!: ReturnType<typeof useBoard>;
  const toast = vi.fn();
  function Harness() {
    state = useBoard("a", toast);
    return null;
  }
  try {
    await act(async () => { root.render(<Harness />); });
    expect(state.view?.doc.nodes[0]).toMatchObject({ id: "second", status: "succeeded", assetId: "second-image" });
  } finally {
    act(() => root.unmount());
  }
});

it("生图配置节点汇总不同请求的结果，不会用单张失败覆盖成功图片", async () => {
  const initial = board("a");
  const base = { x: 0, y: 0, width: 240, height: 240, createdAt: "", updatedAt: "" };
  initial.doc.nodes = [
    { ...base, id: "config", ref: "n1", title: "批量", type: "config", mode: "image",
      prompt: "测试", count: 2, useUpstreamText: true, status: "loading",
      lastTaskId: "request-a", imageBatchResultIds: ["a", "b"] },
    { ...base, id: "a", ref: "n2", title: "结果 1", type: "image", source: "generated",
      status: "loading", assetId: null, taskId: "request-a", resultIndex: 0 },
    { ...base, id: "b", ref: "n3", title: "结果 2", type: "image", source: "generated",
      status: "loading", assetId: null, taskId: "request-b", resultIndex: 0 },
  ];
  vi.spyOn(api, "board").mockResolvedValue(initial);
  vi.spyOn(api, "task").mockImplementation(async (id) => (id === "request-a"
    ? { id, status: "failed", errorMessage: "渠道拒绝此张", assets: [] }
    : { id, status: "succeeded", assets: [{ id: "second-image", mimeType: "image/png" }] }) as unknown as Task);
  vi.spyOn(api, "saveBoard").mockImplementation(async (_id, input) => ({ ...initial, version: 2, doc: input.doc }));
  const root = createRoot(document.createElement("div"));
  const toast = vi.fn();
  let state!: ReturnType<typeof useBoard>;
  function Harness() { state = useBoard("a", toast); return null; }
  try {
    await act(async () => { root.render(<Harness />); });
    expect(state.view?.doc.nodes).toMatchObject([
      { status: "failed", error: expect.stringContaining("1 张失败") },
      { status: "failed", error: "渠道拒绝此张", assetId: null },
      { status: "succeeded", assetId: "second-image" },
    ]);
  } finally { act(() => root.unmount()); }
});

it.each(["transitionend", "transitioncancel"])("侧栏滑动预留右侧节点，%s 后更新小地图", async (eventName) => {
  let resize!: () => void;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {} disconnect() {}
  });
  let width = 600;
  vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
  const initial = board("a");
  initial.doc.nodes = [880, 1140].map((x, i) => ({
    id: `node${i}`, ref: `n${i + 1}`, x, y: 100, width: 200, height: 200, title: "图片",
    type: "image" as const, source: "upload" as const, status: "empty" as const, assetId: null, createdAt: "", updatedAt: "",
  }));
  vi.spyOn(api, "board").mockResolvedValue(initial);
  const host = document.createElement("div");
  host.className = "workspace";
  let sliding = false;
  Object.defineProperty(host, "getAnimations", { value: () => sliding ? [{ transitionProperty: "margin-left", playState: "running" }] : [] });
  document.body.append(host);
  const root = createRoot(host);
  const noop = () => {};
  function Harness() {
    const state = useBoard("a", noop);
    return <BoardCanvas board={state} assets={new Map()} onPickImage={noop} onUploadMediaIntoNode={noop}
      onUploadFiles={noop} onPreviewAsset={noop} onDeleteNode={noop} onCompareVersions={noop}
      onExtractFrame={noop} renderNodeSettings={() => null} />;
  }
  try {
    await act(async () => { root.render(<Harness />); });
    const reserved = () => host.querySelector('[data-board-node-id="node0"]');
    const far = () => host.querySelector('[data-board-node-id="node1"]');
    const mapWidth = () => Number(host.querySelector(".board-minimap-view")?.getAttribute("width"));
    const card = reserved();
    const before = mapWidth();
    expect(card).toBeTruthy();
    expect(far()).toBeNull();
    sliding = true;
    width = 880;
    act(resize);
    expect(mapWidth()).toBe(before);
    expect(far()).toBeNull();
    sliding = false;
    act(() => { host.dispatchEvent(Object.assign(new Event(eventName), { propertyName: "margin-left" })); });
    expect(mapWidth()).toBeGreaterThan(before);
    expect(reserved()).toBe(card);
    expect(far()).toBeTruthy();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("图组双击展开、可改变排列及主图，并保持每张图片各自的连线", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return this.matches(".board-canvas") ? new DOMRect(0, 0, 1000, 800) : new DOMRect(400, 340, 48, 23);
  });
  const initial = board("a");
  const base = { y: 80, width: 240, height: 240, createdAt: "", updatedAt: "" };
  initial.doc.nodes = [
    { ...base, x: 0, id: "primary", ref: "n1", title: "主卡", type: "image", source: "generated",
      status: "succeeded", assetId: "first", taskId: "task-first", naturalWidth: 1024, naturalHeight: 1024,
      imageResultGroup: { memberIds: ["alternate"], expanded: false } },
    { ...base, x: 280, id: "alternate", ref: "n2", title: "结果 2", type: "image", source: "generated",
      status: "succeeded", assetId: "second", taskId: "task-second", naturalWidth: 1920, naturalHeight: 1080 },
    { ...base, x: 310, id: "target", ref: "n3", title: "已有卡", type: "image",
      source: "upload", status: "empty", assetId: null },
  ];
  initial.doc.edges = [
    { id: "edge", source: "primary", target: "target", kind: "input", role: "reference" },
    { id: "alternate-link", source: "alternate", target: "target", kind: "input", role: "reference" },
  ];
  vi.spyOn(api, "board").mockResolvedValue(initial);
  vi.spyOn(api, "saveBoard").mockImplementation(async (_id, input) => ({ ...initial, version: 2, doc: input.doc }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const toast = vi.fn();
  const noop = () => {};
  const preview = vi.fn();
  const assets = new Map(["first", "second"].map((id) => [id, { id, url: `/${id}.png`, thumbUrl: `/thumb/${id}.webp`, fileName: `${id}.png`, mimeType: "image/png" } as Asset]));
  let state!: ReturnType<typeof useBoard>;
  function Harness() {
    state = useBoard("a", toast);
    return <BoardCanvas board={state} assets={assets} onPickImage={noop} onUploadMediaIntoNode={noop}
      onUploadFiles={noop} onPreviewAsset={preview} onDeleteNode={noop} onCompareVersions={noop}
      onExtractFrame={noop} renderNodeSettings={() => null} />;
  }
  try {
    await act(async () => { root.render(<Harness />); });
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query.includes("reduced-motion"),
      addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList);
    const selector = (id: string) => host.querySelector<HTMLElement>(`[data-board-node-id="${id}"]`);
    const wire = () => host.querySelector('[data-board-edge-id="alternate-link"] .board-edge-line')?.getAttribute("d");
    const foldedWire = wire();
    expect(foldedWire).toBeTruthy();
    const stackPhoto = selector("alternate")!;
    const stackedImage = stackPhoto.querySelector("img");
    expect(stackPhoto.hasAttribute("inert")).toBe(true);
    expect(stackPhoto.style.transform).toContain("rotate(8deg) scale(0.95)");
    expect(stackedImage?.getAttribute("src")).toContain("/thumb/second.webp");
    expect(selector("primary")?.querySelector("img")?.getAttribute("src")).toContain("/thumb/first.webp");
    const expand = () => host.querySelector<HTMLButtonElement>('[aria-label^="展开 2 张图片"]')!.click();
    const doubleClickImage = (id: string) => selector(id)?.querySelector(".board-image-body")
      ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    act(() => selector("primary")?.querySelector<HTMLButtonElement>(".board-image-body")?.click());
    expect(state.selection).toEqual(["primary"]);
    act(() => doubleClickImage("primary"));
    expect(state.selection).toEqual([]);
    expect(preview).not.toHaveBeenCalled();
    const alternate = selector("alternate")!;
    expect(alternate.querySelector("img")).toBe(stackedImage);
    expect(alternate.hasAttribute("inert")).toBe(false);
    expect(alternate.style.transform).toBe("");
    act(() => doubleClickImage("alternate"));
    expect(preview).toHaveBeenCalledWith(assets.get("second"));
    expect(parseFloat(alternate.style.left)).toBe(-254);
    expect(alternate.style.top).toBe(selector("primary")!.style.top);
    expect(wire()).not.toBe(foldedWire);
    expect(host.querySelector(".board-image-group-boundary")).toBeNull();
    expect(alternate.querySelector(".board-image-card-labels")?.textContent).toContain("1920 × 1080");
    const layout = host.querySelector<HTMLButtonElement>('[aria-label="图片排列方式，当前横排"]')!;
    const menu = () => document.querySelector<HTMLElement>('[role="region"][aria-label="图片排列方式"]');
    act(() => layout.click());
    expect(menu()?.querySelector('[aria-pressed="true"]')?.textContent).toBe("横排");
    expect(menu()?.querySelectorAll("button")).toHaveLength(2);
    act(() => menu()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(layout);
    act(() => layout.click());
    const vertical = [...menu()!.querySelectorAll("button")].find((button) => button.textContent === "竖排")!;
    act(() => vertical.click());
    expect(menu()).toBeNull();
    expect(layout.textContent).toBe("竖排");
    expect(alternate.style.left).toBe(selector("primary")!.style.left);
    expect(parseFloat(alternate.style.top)).toBe(334);
    act(() => host.querySelector<HTMLButtonElement>(".board-image-group-title")!.click());
    expect(host.querySelector(".board-image-group-boundary")).toBeTruthy();
    act(() => alternate.querySelector<HTMLButtonElement>('[aria-label="设为主图"]')!.click());
    expect(alternate.style.top).toBe("80px");
    expect(wire()).toBe(foldedWire);
    expect(directUpstreamImages(state.view!.doc, "target")).toMatchObject([
      { id: "primary", assetId: "first", taskId: "task-first" },
      { id: "alternate", assetId: "second", taskId: "task-second" },
    ]);
    expect(state.view!.doc.edges).toEqual(initial.doc.edges);
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="收起图片结果"]')!.click());
    expect(selector("primary")?.hasAttribute("inert")).toBe(true);
    expect(selector("primary")?.style.transform).toContain("rotate(8deg) scale(0.95)");
    expect(selector("alternate")?.querySelector("img")?.getAttribute("src")).toContain("/thumb/second.webp");
    expect(wire()).toBeTruthy();
    act(expand);
    expect(selector("primary")?.style.top).toBe("334px");
    const dragTitle = host.querySelector<HTMLElement>("[data-image-group-drag]")!;
    for (const element of [dragTitle.parentElement!, host.querySelector(".board-canvas")!]) {
      Object.defineProperty(element, "hasPointerCapture", { value: () => false });
    }
    const pointer = (type: string, clientX: number, clientY: number) => {
      const event = Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY }), { pointerId: 1 });
      act(() => { dragTitle.dispatchEvent(event); });
    };
    pointer("pointerdown", 100, 100);
    pointer("pointermove", 125, 120);
    pointer("pointerup", 125, 120);
    expect(state.selection).toEqual(["primary", "alternate"]);
    expect(state.view!.doc.nodes.map(({ x, y }) => [x, y])).toEqual([[25, 100], [25, 354], [310, 80]]);
    expect(alternate.style.top).toBe("100px");
    act(() => alternate.querySelector<HTMLButtonElement>(".board-image-body")!.click());
    expect(state.selection).toEqual(["alternate"]);
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
    let tick!: FrameRequestCallback;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { tick = callback; return 1; });
    const primary = selector("primary")!;
    const path = () => host.querySelector('[data-board-edge-id="edge"] .board-edge-line')?.getAttribute("d");
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="收起图片结果"]')!.click());
    expect(primary.classList.contains("is-result-moving")).toBe(true);
    const startPath = path();
    act(() => tick(performance.now() + 60));
    const midway = path();
    expect(midway).not.toBe(startPath);
    act(() => tick(performance.now() + 320));
    expect(primary.classList.contains("is-result-moving")).toBe(false);
    expect(path()).not.toBe(midway);
    expect(path()).toBe(wire());
    expect(state.view?.doc.edges).toEqual(initial.doc.edges);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("右键菜单按实际尺寸避让边缘，63% 缩放时仍按原始点击坐标添加图片", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const initial = board("context");
  initial.viewport = { x: 30, y: 15, scale: 0.63 };
  vi.spyOn(api, "board").mockResolvedValue(initial);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const noop = () => {};
  const addNode = vi.fn();
  function Harness({ active }: { active: boolean }) {
    const state = useBoard(initial.id, noop);
    return <WorkspaceSurface view="board" active={active}>
      <BoardCanvas board={{ ...state, addNode }} assets={new Map()} onPickImage={noop} onUploadMediaIntoNode={noop}
        onUploadFiles={noop} onPreviewAsset={noop} onDeleteNode={noop} onCompareVersions={noop}
        onExtractFrame={noop} renderNodeSettings={() => null} />
    </WorkspaceSurface>;
  }
  try {
    await act(async () => root.render(<Harness active />));
    const canvas = host.querySelector<HTMLElement>(".board-canvas")!;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return this === canvas ? new DOMRect(20, 50, 1000, 710) : new DOMRect(0, 0, 184, 521);
    });
    const open = () => act(() => {
      canvas.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 995, clientY: 695 }));
    });
    open();
    const menu = document.body.querySelector<HTMLElement>(":scope > .board-canvas-popup")!;
    expect(menu.style.left).toBe(`${window.innerWidth - 184 - 8}px`);
    expect(menu.style.top).toBe(`${window.innerHeight - 521 - 8}px`);
    act(() => {
      const image = menu.querySelectorAll("button")[1];
      image.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      image.click();
    });
    expect(addNode).toHaveBeenCalledWith("image", { x: 1500, y: 1000 });
    expect(menu.isConnected).toBe(false);
    open();
    await act(async () => root.render(<Harness active={false} />));
    expect(document.querySelector(".board-canvas-popup")).toBeNull();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("只有可见画布接收未被处理的系统图片粘贴", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(api, "board").mockResolvedValue(board("paste"));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const upload = vi.fn();
  const noop = () => {};
  const assets = new Map<string, Asset>();
  function Harness({ active }: { active: boolean }) {
    const state = useBoard("paste", noop);
    return <WorkspaceSurface view="board" active={active}>
      <BoardCanvas board={state} assets={assets} onPickImage={noop} onUploadMediaIntoNode={noop}
        onUploadFiles={upload} onPreviewAsset={noop} onDeleteNode={noop} onCompareVersions={noop}
        onExtractFrame={noop} renderNodeSettings={() => null} />
    </WorkspaceSurface>;
  }
  const screenshot = new File(["image"], "截图.png", { type: "image/png" });
  function paste(target: EventTarget, handled = false) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [screenshot] } });
    if (handled) event.preventDefault();
    act(() => { target.dispatchEvent(event); });
    return event.defaultPrevented;
  }
  try {
    await act(async () => root.render(<Harness active />));
    expect(paste(document.body)).toBe(true);
    expect(upload).toHaveBeenCalledExactlyOnceWith([screenshot], expect.any(Object));
    paste(document.body, true);
    act(() => root.render(<Harness active={false} />));
    expect(paste(document.body)).toBe(false);
    expect(upload).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("画布在同一帧累积触控板捏合，保持光标锚点并按最终视口保存", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const initial = board("zoom");
  initial.viewport = { x: 30, y: 15, scale: 1 };
  vi.spyOn(api, "board").mockResolvedValue(initial);
  const saveViewport = vi.spyOn(api, "saveBoardViewport").mockResolvedValue(initial);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const noop = () => {};
  const assets = new Map<string, Asset>();
  let state!: ReturnType<typeof useBoard>;
  function Harness({ active }: { active: boolean }) {
    state = useBoard(initial.id, noop);
    return <WorkspaceSurface view="board" active={active}>
      <BoardCanvas board={state} assets={assets} onPickImage={noop} onUploadMediaIntoNode={noop}
        onUploadFiles={noop} onPreviewAsset={noop} onDeleteNode={noop} onCompareVersions={noop}
        onExtractFrame={noop} renderNodeSettings={() => null} />
    </WorkspaceSurface>;
  }
  const wheel = (deltaY: number, ctrlKey: boolean, deltaMode: number = WheelEvent.DOM_DELTA_PIXEL) =>
    new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: 320, clientY: 250, deltaY, deltaMode, ctrlKey });
  const webkitGesture = (type: string, scale: number) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    clientX: 320, clientY: 250, scale,
  });
  try {
    await act(async () => root.render(<Harness active />));
    const canvas = host.querySelector<HTMLElement>(".board-canvas")!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 50, 800, 600));
    const first = wheel(-100 * Math.log(1.1), true);
    act(() => {
      canvas.dispatchEvent(first);
      canvas.dispatchEvent(wheel(-100 * Math.log(1.1), true));
    });
    expect(first.defaultPrevented).toBe(true);
    expect(state.viewport).toEqual(initial.viewport);
    act(() => vi.advanceTimersByTime(17));
    expect(state.viewport.scale).toBeCloseTo(1.21);
    expect((300 - state.viewport.x) / state.viewport.scale).toBeCloseTo(270);
    expect((200 - state.viewport.y) / state.viewport.scale).toBeCloseTo(185);

    act(() => canvas.dispatchEvent(wheel(3, false, WheelEvent.DOM_DELTA_LINE)));
    act(() => vi.advanceTimersByTime(17));
    const afterWheel = 1.21 * Math.exp(-48 * 0.0012);
    expect(state.viewport.scale).toBeCloseTo(afterWheel);

    act(() => {
      canvas.dispatchEvent(webkitGesture("gesturestart", 1));
      canvas.dispatchEvent(webkitGesture("gesturechange", 1.1));
      canvas.dispatchEvent(webkitGesture("gesturechange", 1.2));
      canvas.dispatchEvent(webkitGesture("gestureend", 1.2));
      vi.advanceTimersByTime(17);
    });
    expect(state.viewport.scale).toBeCloseTo(afterWheel * 1.2);
    act(() => canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "-", bubbles: true, cancelable: true })));
    expect(state.viewport.scale).toBeCloseTo(afterWheel * 1.2 / 1.18);
    await act(async () => vi.advanceTimersByTimeAsync(630));
    expect(saveViewport).toHaveBeenCalledExactlyOnceWith(initial.id, state.viewport);

    act(() => canvas.dispatchEvent(wheel(-10, true)));
    act(() => root.render(<Harness active={false} />));
    act(() => vi.advanceTimersByTime(17));
    expect(state.viewport.scale).toBeCloseTo(afterWheel * 1.2 / 1.18);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("视口移动时保留跨屏和已选连线，返回后恢复离屏连线", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  const initial = board("viewport");
  initial.viewport = { x: 10, y: 10, scale: 1 };
  initial.doc.nextRef = 5;
  initial.doc.nodes = [-3000, 3000, 5000, 5500].map((x, i) => ({
    id: "card" + i, ref: "n" + (i + 1), x, y: 200, width: 240, height: 160,
    title: "测试", createdAt: "", updatedAt: "",
    ...(i % 2 ? { type: "config" as const, mode: "image" as const, prompt: "", count: 1, useUpstreamText: true, status: "idle" as const }
      : { type: "text" as const, text: "提示词" }),
  }));
  initial.doc.edges = [
    { id: "cross", source: "card0", target: "card1", kind: "input", role: "text" },
    { id: "far", source: "card2", target: "card3", kind: "input", role: "text" },
  ];
  vi.spyOn(api, "board").mockResolvedValue(initial);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const toast = vi.fn();
  const noop = () => {};
  let state!: ReturnType<typeof useBoard>;
  function Harness() {
    state = useBoard(initial.id, toast);
    return <BoardCanvas board={state} assets={new Map()} onPickImage={noop} onUploadMediaIntoNode={noop}
      onUploadFiles={noop} onPreviewAsset={noop} onDeleteNode={noop} onCompareVersions={noop}
      onExtractFrame={noop} renderNodeSettings={() => null} />;
  }
  const wire = (id: string) => host.querySelector(`[data-board-edge-id="${id}"]`);
  try {
    await act(async () => { root.render(<Harness />); });
    expect(host.querySelectorAll("[data-board-node-id]")).toHaveLength(0);
    expect(wire("cross")).toBeTruthy();
    expect(wire("far")).toBeNull();
    act(() => state.setViewport({ x: -4900, y: 0, scale: 1 }));
    expect(wire("cross")).toBeNull();
    const far = wire("far")!;
    act(() => { far.querySelector(".board-edge-hit")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); });
    act(() => state.setViewport(initial.viewport));
    expect(wire("far")?.classList.contains("is-selected")).toBe(true);
    expect(wire("cross")).toBeTruthy();
    expect(state.view?.doc.edges).toHaveLength(2);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("节点拖拽、缩放尺寸和平移途中改变视口，连线取消不会创建输入", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const initial = board("drag-zoom");
  initial.viewport = { x: 10, y: 10, scale: 1 };
  const base = { x: 0, y: 0, width: 240, height: 200, title: "节点", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
  initial.doc.nodes = [
    { ...base, id: "text", ref: "n1", type: "text", text: "场景" },
    { ...base, x: 400, id: "video", ref: "n2", type: "config", mode: "video",
      prompt: "", count: 1, useUpstreamText: true, status: "idle" },
  ];
  initial.doc.nextRef = 3;
  vi.spyOn(api, "board").mockResolvedValue(initial);
  vi.spyOn(api, "saveBoard").mockImplementation(async (_id, input) => ({ ...initial, version: 2, doc: input.doc }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const noop = () => {};
  let state!: ReturnType<typeof useBoard>;
  function Harness() {
    state = useBoard(initial.id, noop);
    return <BoardCanvas board={state} assets={new Map()} onPickImage={noop} onUploadMediaIntoNode={noop}
      onUploadFiles={noop} onPreviewAsset={noop} onDeleteNode={noop} onCompareVersions={noop}
      onExtractFrame={noop} renderNodeSettings={() => null} />;
  }
  try {
    await act(async () => { root.render(<Harness />); });
    const canvas = host.querySelector(".board-canvas")!;
    const text = host.querySelector('[data-board-node-id="text"]')!;
    const handle = text.querySelector("[data-board-resize]")!;
    const port = text.querySelector("[data-board-port]")!;
    for (const el of [canvas, text, handle, port]) Object.assign(el, { hasPointerCapture: () => false });
    const drag = async (el: Element, button = 0) => {
      act(() => state.setViewport(initial.viewport));
      boardPointer(el, "pointerdown", 60, 60, button);
      boardPointer(el, "pointermove", 100, 60, button);
      if (button === 1) await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
      const { x, y } = state.viewport;
      act(() => state.setViewport({ x: 2 * x - 100, y: 2 * y - 60, scale: 2 }));
      boardPointer(el, "pointermove", 104, 60, button);
      boardPointer(el, "pointerup", 104, 60, button);
    };
    await drag(text);
    expect(state.view?.doc.nodes[0]).toMatchObject({ x: 42, y: 0 });
    await drag(handle);
    expect(state.view?.doc.nodes[0]).toMatchObject({ width: 282, height: 200 });
    await drag(canvas, 1);
    expect(state.viewport).toEqual({ x: 4, y: -40, scale: 2 });
    const target = host.querySelector('[data-board-node-id="video"]');
    expect(target).toBeTruthy();
    const hit = vi.fn(() => target);
    Object.defineProperty(document, "elementFromPoint", { value: hit, configurable: true });
    boardPointer(port, "pointerdown", 10, 10);
    boardPointer(port, "pointercancel", 410, 10);
    expect(hit).not.toHaveBeenCalled();
    expect(state.view?.doc.edges).toHaveLength(0);
    boardPointer(port, "pointerdown", 10, 10);
    boardPointer(port, "pointerup", 410, 10);
    expect(hit).toHaveBeenCalledOnce();
    expect(state.view?.doc.edges).toMatchObject([{ source: "text", target: "video", role: "text" }]);
    await drag(host.querySelector(".board-edge-hit")!, 1);
    expect(state.viewport).toEqual({ x: 4, y: -40, scale: 2 });
  } finally {
    Reflect.deleteProperty(document, "elementFromPoint");
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

function boardPointer(element: Element, type: string, clientX: number, clientY: number, button = 0) {
  act(() => {
    element.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY, button }), { pointerId: 1 }));
  });
}
