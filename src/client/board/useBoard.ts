/**
 * 无限画布的前端状态：文档、视口、选中、防抖保存、撤销重做。
 *
 * 服务端是版本的唯一真相；这里只做乐观更新。保存冲突不重放本地改动——
 * Agent 或另一个窗口可能已经改过同一块板，硬盖上去会丢东西。
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { ApiError, api } from "../api";
import { useBoardDocument } from "./useBoardDocument";
import {
  allocateNodeRef, boardGroups, BOARD_CONFIG_NODE_SIZE, BOARD_LIMITS, parseBoardDoc,
  type BoardAudioKind, type BoardDelta, type BoardDoc, type BoardEdge, type BoardEdgeKind, type BoardEdgeRole,
  type BoardGroup, type BoardNode, type BoardNodeType, type BoardView, type BoardViewport, type BoardVideoMode,
} from "../../shared/board";
import { applyStyleSuffix, stripStyleSuffix } from "../../shared/style-presets";
import { promoteBoardImageResult, setBoardImageResultsExpanded } from "../../shared/board-image-results";
import type { Asset, Task } from "../../shared/types";

type Toast = (kind: "success" | "error", message: string) => void;

function now() {
  return new Date().toISOString();
}

function syncImageBatchStatus(nodes: BoardNode[]): BoardNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes.map((node) => {
    if (node.type !== "config" || node.mode !== "image" || !node.imageBatchResultIds) return node;
    const images = node.imageBatchResultIds.map((id) => byId.get(id)).filter((item) => item?.type === "image");
    const failed = images.filter((image) => image.status === "failed").length;
    const cancelled = images.filter((image) => image.status === "cancelled").length;
    const success = images.filter((image) => image.status === "succeeded").length;
    const status = images.some((image) => image.status === "loading") ? "loading"
      : failed ? "failed" : cancelled ? "cancelled" : success ? "succeeded" : "idle";
    const error = failed || cancelled
      ? [failed ? `${failed} 张失败` : "", cancelled ? `${cancelled} 张已停止` : "", "可在对应结果卡片上重试"].filter(Boolean).join("；")
      : undefined;
    return status === node.status && error === node.error ? node : { ...node, status, error, updatedAt: now() };
  });
}

function newId(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

function defaultNode(type: BoardNodeType, ref: string, position: { x: number; y: number }): BoardNode {
  const base = {
    id: newId("node"),
    ref,
    x: Math.round(position.x),
    y: Math.round(position.y),
    createdAt: now(),
    updatedAt: now(),
  };
  if (type === "text") {
    return { ...base, type, width: 300, height: 170, title: "文本", text: "" };
  }
  if (type === "image") {
    return {
      ...base, type, width: 300, height: 310, title: "图片",
      assetId: null, source: "upload", status: "empty",
      prompt: "", useUpstreamText: true,
    };
  }
  if (type === "video") {
    return {
      ...base, type, width: 320, height: 320, title: "视频",
      assetId: null, source: "upload", status: "empty",
      prompt: "", useUpstreamText: true,
    };
  }
  if (type === "audio") {
    return {
      ...base, type, width: 320, height: 220, title: "音频",
      assetId: null, source: "generated", status: "empty",
      prompt: "", useUpstreamText: true, audioKind: "speech",
    };
  }
  return {
    ...base, ...BOARD_CONFIG_NODE_SIZE, type: "config", title: "配置节点",
    mode: "image", prompt: "", useUpstreamText: true, count: 1, status: "idle",
  };
}

export interface UseBoardResult {
  view: BoardView | null;
  loading: boolean;
  saving: boolean;
  /** 服务暂时不可用，正在后台重试保存（saving 已经结束，但改动还在本地） */
  retrying: boolean;
  submitting: boolean;
  selection: string[];
  viewport: BoardViewport;
  reload: () => Promise<void>;
  /** 合并 Agent 的增量；版本对不上 / 有本地未保存改动时返回 false，调用方应 reload */
  applyDelta: (delta: BoardDelta) => boolean;
  setSelection: (ids: string[]) => void;
  setViewport: ReturnType<typeof useBoardDocument>["setViewport"];
  addNode: (type: BoardNodeType, position: { x: number; y: number }) => BoardNode | null;
  addImageNode: (asset: Asset, position?: { x: number; y: number }, title?: string, referenceTargetId?: string) => BoardNode | null;
  updateNode: (nodeId: string, patch: Partial<BoardNode>) => void;
  updateNodeSilently: (nodeId: string, patch: Partial<BoardNode>) => void;
  choosePrimaryImage: (primaryId: string, memberId: string) => void;
  setImageResultsExpanded: (primaryId: string, expanded: boolean) => BoardDoc | undefined;
  /** 套用/清除风格模板；不传 nodeIds 就是整块画布。一次改完，不逐节点触发保存 */
  applyStyle: (style: { id: string; prompt: string } | null, nodeIds?: string[]) => void;
  removeNodes: (nodeIds: string[]) => void;
  duplicateNodes: (nodeIds: string[]) => string[];
  autoLayout: () => void;
  moveNodes: (updates: Array<{ id: string; x: number; y: number }>) => void;
  addEdge: (source: string, target: string, kind: BoardEdgeKind, role?: BoardEdgeRole) => boolean;
  updateEdge: (edgeId: string, patch: { role?: BoardEdgeRole | undefined }) => boolean;
  removeEdges: (edgeIds: string[]) => void;
  createGroup: (nodeIds: string[], title?: string) => BoardGroup | null;
  updateGroup: (groupId: string, patch: { title?: string; collapsed?: boolean }) => void;
  ungroup: (groupId: string) => void;
  generate: (nodeId: string, overrides?: {
    prompt?: string;
    model?: string;
    size?: string;
    imageSize?: string;
    quality?: string;
    negativePrompt?: string;
    aspectRatio?: string;
    seed?: number;
    style?: "auto" | "vivid" | "natural";
    background?: "auto" | "opaque" | "transparent";
    outputFormat?: "png" | "jpeg" | "webp" | "gif";
    moderation?: "auto" | "low";
    count?: number;
    videoMode?: BoardVideoMode;
    durationSeconds?: number;
    resolution?: string;
    audio?: boolean;
    promptExtend?: boolean;
    watermark?: boolean;
    audioKind?: BoardAudioKind;
    voice?: string;
    ttsStyle?: string;
    instrumental?: boolean;
    musicTitle?: string;
    musicTags?: string;
    musicNegativeTags?: string;
    timeoutSeconds?: number;
  }, expectedChannelId?: string) => Promise<{ taskId: string | null; taskIds?: string[]; kind: "image" | "video" | "text" | "audio"; resultNodeIds: string[] } | null>;
  cancelTask: (taskId: string) => Promise<void>;
  retryTask: (taskId: string) => Promise<{ taskId: string; resultNodeIds: string[] } | null>;
  uploadAsset: (file: File, position?: { x: number; y: number }) => Promise<Asset | null>;
  removeAsset: (assetId: string) => Promise<void>;
  rename: (title: string) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  restoreVersion: (version: number) => Promise<void>;
  importTemplate: (templateId: string, values?: Record<string, { text?: string; assetId?: string }>) => Promise<number | null>;
  flush: () => Promise<void>;
  ensureSaved: () => Promise<boolean>;
  updateDocumentOnServer: (update: (id: string, version: number) => Promise<BoardView>) => Promise<boolean>;
}

export function useBoard(
  boardId: string | null,
  onToast: Toast,
): UseBoardResult {
  const {
    view, loading, saving, retrying, submitting, selection, viewport,
    viewRef, boardIdRef, selectionRef, toastRef,
    reload, applyDelta, setView, setSelection, setViewport,
    applyLocal, updateLocalDocument, adoptSavedView, beginSubmission, flush, ensureSaved,
  } = useBoardDocument(boardId, onToast);
  const reconcilingRef = useRef(false);
  const submittingBoardsRef = useRef(new Set<string>());

  const addNode = useCallback((type: BoardNodeType, position: { x: number; y: number }) => {
    const current = viewRef.current;
    if (!current) return null;
    if (current.doc.nodes.length >= BOARD_LIMITS.maxNodes) {
      toastRef.current("error", `一块无限画布最多 ${BOARD_LIMITS.maxNodes} 个节点`);
      return null;
    }
    const { ref, nextRef } = allocateNodeRef(current.doc);
    const node = defaultNode(type, ref, position);
    applyLocal((doc) => ({
      ...doc,
      nextRef,
      nodes: [...doc.nodes, node],
    }), `add:${type}`);
    return node;
  }, [applyLocal]);

  const addImageNode = useCallback((asset: Asset, position?: { x: number; y: number }, title?: string, referenceTargetId?: string) => {
    const current = viewRef.current;
    if (!current) return null;
    if (current.doc.nodes.length >= BOARD_LIMITS.maxNodes) {
      toastRef.current("error", `一块无限画布最多 ${BOARD_LIMITS.maxNodes} 个节点`);
      return null;
    }
    const { ref, nextRef } = allocateNodeRef(current.doc);
    const base = defaultNode("image", ref, position ?? {
      x: 160 + (current.doc.nodes.length % 6) * 36,
      y: 160 + (current.doc.nodes.length % 6) * 36,
    });
    const node: BoardNode = {
      ...base,
      type: "image",
      title: (title || asset.fileName.replace(/\.[^.]+$/, "") || "图片").slice(0, 80),
      assetId: asset.id,
      source: "upload",
      status: "succeeded",
      naturalWidth: undefined,
      naturalHeight: undefined,
    } as BoardNode;
    const nextDoc = { ...current.doc, nextRef, nodes: [...current.doc.nodes, node] };
    if (referenceTargetId) {
      nextDoc.edges = [...nextDoc.edges, { id: newId("edge"), source: node.id, target: referenceTargetId, kind: "input" }];
      try {
        parseBoardDoc(nextDoc);
      } catch (error) {
        toastRef.current("error", error instanceof Error ? error.message : "无法添加引用");
        return null;
      }
    }
    applyLocal(() => nextDoc, referenceTargetId ? "add:image-reference" : "add:image");
    return node;
  }, [applyLocal]);

  const applyStyle = useCallback((style: { id: string; prompt: string } | null, nodeIds?: string[]) => {
    applyLocal((doc) => ({
      ...doc,
      nodes: doc.nodes.map((node) => {
        if (!("prompt" in node)) return node;
        if (nodeIds && !nodeIds.includes(node.id)) return node;
        const prompt = node.prompt ?? "";
        const next = style
          ? applyStyleSuffix(prompt, { prompt: style.prompt }, node.styleSuffix)
          : stripStyleSuffix(prompt, node.styleSuffix);
        if (next === prompt && !style) return node;
        return {
          ...node,
          prompt: next,
          styleSuffix: style?.prompt,
          stylePresetId: style?.id,
          updatedAt: now(),
        } as BoardNode;
      }),
    }), "style");
  }, [applyLocal]);

  const updateNode = useCallback((nodeId: string, patch: Partial<BoardNode>) => {
    applyLocal((doc) => ({
      ...doc,
      nodes: doc.nodes.map((node) => node.id === nodeId
        ? { ...node, ...patch, id: node.id, ref: node.ref, type: node.type, updatedAt: now() } as BoardNode
        : node),
    }), "update");
  }, [applyLocal]);

  /** 拖拽过程中的临时位置：不写历史、不触发保存 */
  const updateNodeSilently = useCallback((nodeId: string, patch: Partial<BoardNode>) => {
    updateLocalDocument((doc) => ({
      ...doc,
      nodes: doc.nodes.map((node) => node.id === nodeId
        ? { ...node, ...patch, id: node.id, ref: node.ref, type: node.type } as BoardNode
        : node),
    }));
  }, [updateLocalDocument]);

  const removeNodes = useCallback((nodeIds: string[]) => {
    const ids = new Set(nodeIds);
    if (!ids.size) return;
    applyLocal((doc) => ({
      ...doc,
      nodes: syncImageBatchStatus(doc.nodes.filter((node) => !ids.has(node.id)).map((node) => {
        if (node.type !== "image" || !node.imageResultGroup) return node;
        const memberIds = node.imageResultGroup.memberIds.filter((id) => !ids.has(id));
        if (memberIds.length === node.imageResultGroup.memberIds.length) return node;
        return { ...node, imageResultGroup: memberIds.length ? { ...node.imageResultGroup, memberIds } : undefined };
      })),
      edges: doc.edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target)),
      // 分组只剩空壳时一起删掉，避免留下指向已删节点的分组
      groups: boardGroups(doc)
        .map((group) => ({ ...group, nodeIds: group.nodeIds.filter((nodeId) => !ids.has(nodeId)) }))
        .filter((group) => group.nodeIds.length > 0),
    }), "delete", true);
    setSelection(selectionRef.current.filter((id) => !ids.has(id)));
  }, [applyLocal, setSelection]);

  const choosePrimaryImage = useCallback((primaryId: string, memberId: string) => {
    const current = viewRef.current?.doc;
    if (!current) return;
    const next = promoteBoardImageResult(current, primaryId, memberId);
    if (next === current) return;
    applyLocal(() => next, "image:primary", true);
    setSelection([primaryId]);
  }, [applyLocal, setSelection]);

  const setImageResultsExpanded = useCallback((primaryId: string, expanded: boolean) => {
    const current = viewRef.current?.doc;
    if (!current) return undefined;
    const next = setBoardImageResultsExpanded(current, primaryId, expanded);
    if (next !== current) applyLocal(() => next, expanded ? "image:expand" : "image:collapse");
    return next;
  }, [applyLocal]);

  const createGroup = useCallback((nodeIds: string[], title?: string) => {
    const current = viewRef.current;
    if (!current) return null;
    const nodeIdsSet = new Set(current.doc.nodes.map((node) => node.id));
    const picked = [...new Set(nodeIds)].filter((id) => nodeIdsSet.has(id));
    if (picked.length < 2) {
      toastRef.current("error", "至少选中两个节点才能编组");
      return null;
    }
    const existing = boardGroups(current.doc)
      .map((group) => ({ ...group, nodeIds: group.nodeIds.filter((id) => !picked.includes(id)) }))
      .filter((group) => group.nodeIds.length > 0);
    if (existing.length >= BOARD_LIMITS.maxGroups) {
      toastRef.current("error", `一块无限画布最多 ${BOARD_LIMITS.maxGroups} 个分组`);
      return null;
    }
    const group: BoardGroup = {
      id: newId("group"),
      title: (title || `分组 ${existing.length + 1}`).slice(0, 80),
      nodeIds: picked,
      collapsed: false,
    };
    applyLocal((doc) => ({ ...doc, groups: [...existing, group] }), "group:create", true);
    return group;
  }, [applyLocal]);

  const updateGroup = useCallback((groupId: string, patch: { title?: string; collapsed?: boolean }) => {
    applyLocal((doc) => ({
      ...doc,
      groups: boardGroups(doc).map((group) => group.id === groupId ? { ...group, ...patch } : group),
    }), "group:update", true);
  }, [applyLocal]);

  const ungroup = useCallback((groupId: string) => {
    applyLocal((doc) => ({
      ...doc,
      groups: boardGroups(doc).filter((group) => group.id !== groupId),
    }), "group:delete", true);
  }, [applyLocal]);

  /** 复制一批节点（含它们之间的连线）；生成状态和任务 id 不复制，避免两个节点抢同一个任务 */
  const duplicateNodes = useCallback((nodeIds: string[]) => {
    const current = viewRef.current;
    if (!current) return [];
    const wanted = new Set(nodeIds);
    const sourceNodes = current.doc.nodes.filter((node) => wanted.has(node.id));
    if (!sourceNodes.length) return [];
    const room = BOARD_LIMITS.maxNodes - current.doc.nodes.length;
    if (room <= 0) {
      toastRef.current("error", `一块无限画布最多 ${BOARD_LIMITS.maxNodes} 个节点`);
      return [];
    }
    const picked = sourceNodes.slice(0, room);
    const at = now();
    let nextRef = current.doc.nextRef;
    const idMap = new Map<string, string>();
    const allocatedNodes: BoardNode[] = [];
    const clones: BoardNode[] = picked.map((node) => {
      const allocated = allocateNodeRef({ nodes: [...current.doc.nodes, ...allocatedNodes], nextRef });
      nextRef = allocated.nextRef;
      const id = newId("node");
      idMap.set(node.id, id);
      const base = structuredClone(node);
      const clone = {
        ...base,
        id,
        ref: allocated.ref,
        x: base.x + 48,
        y: base.y + 48,
        createdAt: at,
        updatedAt: at,
      } as BoardNode;
      let result: BoardNode = clone;
      if (clone.type === "image" || clone.type === "video") {
        result = { ...clone, taskId: undefined, status: clone.assetId ? "succeeded" : "empty", error: undefined } as BoardNode;
        if (result.type === "image") result.imageResultGroup = undefined;
      } else if (clone.type === "config") {
        result = { ...clone, lastTaskId: undefined, imageBatchResultIds: undefined, status: "idle", error: undefined } as BoardNode;
      }
      allocatedNodes.push(result);
      return result;
    });
    const clonedEdges = current.doc.edges
      .filter((edge) => idMap.has(edge.source) && idMap.has(edge.target))
      .map((edge) => ({
        ...edge,
        id: newId("edge"),
        source: idMap.get(edge.source)!,
        target: idMap.get(edge.target)!,
      }));
    // 整组都被复制时，把分组关系也带过去；只复制部分成员时不建半截分组
    const clonedGroups: BoardGroup[] = boardGroups(current.doc)
      .filter((group) => group.nodeIds.every((nodeId) => idMap.has(nodeId)))
      .map((group) => ({
        id: newId("group"),
        title: `${group.title} 副本`.slice(0, 80),
        nodeIds: group.nodeIds.map((nodeId) => idMap.get(nodeId)!),
        collapsed: group.collapsed,
      }));
    applyLocal((doc) => ({
      ...doc,
      nextRef,
      nodes: [...doc.nodes, ...clones],
      edges: [...doc.edges, ...clonedEdges],
      groups: [...boardGroups(doc), ...clonedGroups],
    }), "duplicate", true);
    const ids = clones.map((node) => node.id);
    setSelection(ids);
    return ids;
  }, [applyLocal, setSelection]);

  /** 按依赖层级从左到右排列：根节点在最左，配置节点在中间，结果节点在右边 */
  const autoLayout = useCallback(() => {
    const current = viewRef.current;
    if (!current || current.doc.nodes.length < 2) return;
    const doc = current.doc;
    const depth = new Map<string, number>(doc.nodes.map((node) => [node.id, 0]));
    // 图里可能有被删了一半的边 / 未来导入的环；迭代 n 轮就停，不会死循环
    for (let round = 0; round < doc.nodes.length; round += 1) {
      let changed = false;
      for (const edge of doc.edges) {
        const from = depth.get(edge.source);
        const to = depth.get(edge.target);
        if (from === undefined || to === undefined) continue;
        if (to < from + 1) {
          depth.set(edge.target, from + 1);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const columns = new Map<number, BoardNode[]>();
    for (const node of doc.nodes) {
      const level = depth.get(node.id) ?? 0;
      const bucket = columns.get(level);
      if (bucket) bucket.push(node);
      else columns.set(level, [node]);
    }
    const levels = [...columns.keys()].sort((left, right) => left - right);
    const startX = Math.min(...doc.nodes.map((node) => node.x));
    const startY = Math.min(...doc.nodes.map((node) => node.y));
    const positions = new Map<string, { x: number; y: number }>();
    let cursorX = startX;
    for (const level of levels) {
      const nodes = columns.get(level)!;
      nodes.sort((left, right) => left.y - right.y || left.x - right.x);
      let cursorY = startY;
      const columnWidth = Math.max(...nodes.map((node) => node.width));
      for (const node of nodes) {
        positions.set(node.id, { x: Math.round(cursorX), y: Math.round(cursorY) });
        cursorY += node.height + 40;
      }
      cursorX += columnWidth + 90;
    }
    applyLocal((latest) => ({
      ...latest,
      nodes: latest.nodes.map((node) => {
        const position = positions.get(node.id);
        return position ? { ...node, ...position, updatedAt: now() } : node;
      }),
    }), "auto-layout", true);
  }, [applyLocal]);

  const moveNodes = useCallback((updates: Array<{ id: string; x: number; y: number }>) => {
    if (!updates.length) return;
    const byId = new Map(updates.map((item) => [item.id, item]));
    applyLocal((doc) => ({
      ...doc,
      nodes: doc.nodes.map((node) => {
        const update = byId.get(node.id);
        return update ? { ...node, x: update.x, y: update.y, updatedAt: now() } : node;
      }),
    }), "move", true);
  }, [applyLocal]);

  const addEdge = useCallback((source: string, target: string, kind: BoardEdgeKind, role?: BoardEdgeRole) => {
    const current = viewRef.current;
    if (!current) return false;
    if (source === target) return false;
    if (current.doc.edges.some((edge) => edge.source === source && edge.target === target && edge.kind === kind)) return false;
    const edge: BoardEdge = {
      id: newId("edge"),
      source,
      target,
      kind,
      ...(role ? { role } : {}),
    };
    // 先在本地校验一次环 / 类型 / 重复，避免服务端拒绝后整份文档被重载、把未保存的改动一起冲掉
    try {
      parseBoardDoc({ ...current.doc, edges: [...current.doc.edges, edge] });
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "这条连线不合法");
      return false;
    }
    applyLocal((doc) => ({ ...doc, edges: [...doc.edges, edge] }), "connect", true);
    return true;
  }, [applyLocal]);

  const updateEdge = useCallback((edgeId: string, patch: { role?: BoardEdgeRole | undefined }) => {
    const current = viewRef.current;
    if (!current) return false;
    const nextDoc: BoardDoc = {
      ...current.doc,
      edges: current.doc.edges.map((edge) => edge.id === edgeId
        ? { ...edge, ...patch } as BoardEdge
        : edge),
    };
    // 角色可能让这条连线变非法（例如把文本线改成首帧），先在本地拦下
    try {
      parseBoardDoc(nextDoc);
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "这个角色不能用在当前连线上");
      return false;
    }
    applyLocal(() => nextDoc, "edge:role", true);
    return true;
  }, [applyLocal]);

  const removeEdges = useCallback((edgeIds: string[]) => {
    const ids = new Set(edgeIds);
    if (!ids.size) return;
    applyLocal((doc) => ({ ...doc, edges: doc.edges.filter((edge) => !ids.has(edge.id)) }), "disconnect", true);
  }, [applyLocal]);

  const uploadAsset = useCallback(async (file: File, position?: { x: number; y: number }) => {
    const id = boardIdRef.current;
    if (!id || viewRef.current?.id !== id) return null;
    try {
      const asset = await api.uploadBoardAsset(id, file);
      if (boardIdRef.current !== id || viewRef.current?.id !== id) {
        toastRef.current("success", "图片已上传到原画布的素材库");
        return null;
      }
      // 服务端已经写好文件；插入节点后保存文档，正式建立引用。
      // 节点标题用用户原来的文件名，而不是服务端生成的 uuid 文件名。
      addImageNode(asset, position, file.name.replace(/\.[^.]+$/, ""));
      return asset;
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "上传失败");
      return null;
    }
  }, [addImageNode]);

  const removeAsset = useCallback(async (assetId: string) => {
    if (!boardIdRef.current) return;
    try {
      const next = await api.deleteBoardAsset(boardIdRef.current, assetId);
      adoptSavedView(next);
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "移除素材失败");
    }
  }, [adoptSavedView]);

  const rename = useCallback(async (title: string) => {
    if (!boardIdRef.current) return;
    const trimmed = title.trim();
    if (!trimmed) return;
    try {
      const next = await api.renameBoard(boardIdRef.current, trimmed);
      setView(next);
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "重命名失败");
    }
  }, [setView]);

  /**
   * 在配置节点上生成图片。
   *
   * 先 flush：服务端按最新文档聚合上游，不能让它读到 400ms 前的旧提示词。
   * 提交成功后服务端已经写好结果占位节点，后续由 reconcileTasks 轮询回填。
   */
  const generate = useCallback(async (nodeId: string, overrides?: {
    prompt?: string;
    model?: string;
    size?: string;
    imageSize?: string;
    quality?: string;
    negativePrompt?: string;
    aspectRatio?: string;
    seed?: number;
    style?: "auto" | "vivid" | "natural";
    background?: "auto" | "opaque" | "transparent";
    outputFormat?: "png" | "jpeg" | "webp" | "gif";
    moderation?: "auto" | "low";
    count?: number;
    videoMode?: BoardVideoMode;
    durationSeconds?: number;
    resolution?: string;
    audio?: boolean;
    promptExtend?: boolean;
    watermark?: boolean;
    audioKind?: BoardAudioKind;
    voice?: string;
    ttsStyle?: string;
    instrumental?: boolean;
    musicTitle?: string;
    musicTags?: string;
    musicNegativeTags?: string;
    timeoutSeconds?: number;
  }, expectedChannelId?: string) => {
    const boardId = boardIdRef.current;
    if (!boardId) return null;
    if (submittingBoardsRef.current.has(boardId)) {
      toastRef.current("error", "正在提交上一项生成，请等提交完成或使用批量运行");
      return null;
    }
    submittingBoardsRef.current.add(boardId);
    let complete: ReturnType<typeof beginSubmission> = null;
    try {
      if (!await ensureSaved() || viewRef.current?.id !== boardId || !(complete = beginSubmission())) return null;
      const result = await api.generateBoardNode(boardId, {
        nodeId,
        ...(expectedChannelId ? { expectedChannelId } : {}),
        ...(overrides ? { overrides } : {}),
      });
      complete(result.board);
      complete = null;
      return {
        taskId: result.task?.id ?? null,
        taskIds: result.taskIds,
        kind: result.kind,
        resultNodeIds: result.resultNodeIds,
      };
    } catch (error) {
      if (complete) {
        // A failed acknowledgement can follow a committed board update. Rebase the local edits against the latest board.
        const latest = await api.board(boardId).catch(() => undefined);
        complete(latest);
        complete = null;
      }
      toastRef.current("error", error instanceof Error ? error.message : "提交生成失败");
      return null;
    } finally {
      complete?.();
      submittingBoardsRef.current.delete(boardId);
    }
  }, [ensureSaved, beginSubmission]);

  const updateDocumentOnServer = useCallback(async (update: (id: string, version: number) => Promise<BoardView>) => {
    if (!await ensureSaved()) return false;
    const current = viewRef.current;
    const complete = current && beginSubmission();
    if (!current || !complete) return false;
    try { complete(await update(current.id, current.version)); }
    catch (error) { complete(); throw error; }
    return true;
  }, [ensureSaved, beginSubmission]);

  /**
   * 轮询进行中的任务，把结果写回占位节点。
   *
   * 服务端刻意不在任务完成回调里改文档：那样会和用户正在编辑的文档抢版本。
   * 这里只合并 status / assetId / error，不碰位置、文本和 prompt。
   */
  const reconcileTasks = useCallback(async () => {
    const current = viewRef.current;
    if (!current || reconcilingRef.current) return;
    const boardId = current.id;
    const groups = new Map<string, BoardNode[]>();
    for (const node of current.doc.nodes) {
      if ((node.type !== "image" && node.type !== "video" && node.type !== "audio")
        || node.status !== "loading" || !node.taskId) continue;
      const bucket = groups.get(node.taskId);
      if (bucket) bucket.push(node);
      else groups.set(node.taskId, [node]);
    }
    if (!groups.size) return;

    reconcilingRef.current = true;
    try {
      const updates = new Map<string, Partial<BoardNode>>();
      const expectedTasks = new Map<string, string>();
      for (const [taskId, nodes] of groups) {
        for (const node of nodes) expectedTasks.set(node.id, taskId);
        const config = current.doc.nodes.find((node) => node.type === "config" && !node.imageBatchResultIds && node.lastTaskId === taskId);
        if (config) expectedTasks.set(config.id, taskId);
        let task: Task;
        try {
          task = await api.task(taskId);
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            for (const node of nodes) {
              updates.set(node.id, { status: "cancelled", error: "任务记录不存在" } as Partial<BoardNode>);
            }
            if (config) updates.set(config.id, { status: "cancelled", error: "任务记录不存在" } as Partial<BoardNode>);
          }
          continue;
        }
        if (!["succeeded", "failed", "cancelled", "expired"].includes(task.status)) continue;
        // 一个任务可能出多张：按结果节点 ref 的数值顺序对应 assets 顺序
        nodes.sort((left, right) => left.ref.localeCompare(right.ref, undefined, { numeric: true }));
        const resultType = nodes[0]?.type;
        const prefix = resultType === "video" ? "video/" : resultType === "audio" ? "audio/" : "image/";
        const outputs = task.assets.filter((asset) => asset.mimeType.startsWith(prefix));
        const kindLabel = resultType === "video" ? "视频" : resultType === "audio" ? "音频" : "图片";
        nodes.forEach((node, index) => {
          const output = outputs[node.type === "image" ? node.resultIndex ?? index : index];
          if (task.status === "succeeded" && output) {
            updates.set(node.id, {
              assetId: output.id,
              source: "generated",
              status: "succeeded",
              error: undefined,
            } as Partial<BoardNode>);
          } else {
            const status = task.status === "cancelled" ? "cancelled" : "failed";
            updates.set(node.id, {
              status,
              error: task.errorMessage ?? (task.status === "succeeded" ? `上游没有返回${kindLabel}` : "生成失败"),
            } as Partial<BoardNode>);
          }
        });
        if (config) {
          const completed = nodes.filter((node, index) => outputs[node.type === "image" ? node.resultIndex ?? index : index]).length;
          const ok = task.status === "succeeded" && completed === nodes.length;
          updates.set(config.id, {
            status: ok ? "succeeded" : task.status === "cancelled" ? "cancelled" : "failed",
            error: ok
              ? undefined
              : task.errorMessage ?? (task.status === "succeeded"
                ? `本批结果中有 ${nodes.length - completed} 个${kindLabel}未返回`
                : "生成失败"),
          } as Partial<BoardNode>);
        }
      }
      if (!updates.size || viewRef.current?.id !== boardId) return;
      applyLocal((doc) => ({
        ...doc,
        nodes: syncImageBatchStatus(doc.nodes.map((node) => {
          if (node.type === "text" || node.status !== "loading") return node;
          const taskId = node.type === "config" ? node.lastTaskId : node.taskId;
          return taskId === expectedTasks.get(node.id) && updates.has(node.id)
            ? { ...node, ...updates.get(node.id), updatedAt: now() } as BoardNode
            : node;
        })),
      }), "generate:result", true);
    } finally {
      reconcilingRef.current = false;
    }
  }, [applyLocal]);

  // 只要有 loading 的图片节点就每 1.5s 问一次任务状态；完成 / 关板后自动停
  const loadingTaskKey = (view?.doc.nodes ?? [])
    .filter((node) => (node.type === "image" || node.type === "video" || node.type === "audio")
      && node.status === "loading" && Boolean(node.taskId))
    .map((node) => (node.type === "image" || node.type === "video" || node.type === "audio" ? node.taskId : ""))
    .filter(Boolean)
    .sort()
    .join(",");

  useEffect(() => {
    if (!loadingTaskKey) return;
    let cancelled = false;
    const tick = () => { if (!cancelled) void reconcileTasks(); };
    tick();
    const timer = window.setInterval(tick, 1500);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [loadingTaskKey, reconcileTasks]);

  const openedBoardId = view?.id;
  const hasFailedVideo = view?.doc.nodes.some((node) => node.type === "video" && node.status === "failed" && node.taskId);
  useEffect(() => {
    if (!openedBoardId || !hasFailedVideo) return;
    let closed = false;
    let syncing = false;
    const applyRecovered = (task: Task) => {
      const current = viewRef.current;
      if (closed || current?.id !== openedBoardId || task.status !== "succeeded") return;
      const video = task.assets.find((asset) => asset.mimeType.startsWith("video/"));
      if (!video || !current.doc.nodes.some((node) => node.type === "video" && node.status === "failed" && node.taskId === task.id)) return;
      const at = now();
      applyLocal((doc) => ({
        ...doc,
        nodes: doc.nodes.map((node) => {
          if (node.type === "video" && node.status === "failed" && node.taskId === task.id) {
            return { ...node, assetId: video.id, source: "generated", status: "succeeded", error: undefined, updatedAt: at };
          }
          if (node.type === "config" && node.status === "failed" && node.lastTaskId === task.id) {
            return { ...node, status: "succeeded", error: undefined, updatedAt: at };
          }
          return node;
        }),
      }), "generate:recover", true);
    };
    const sync = async () => {
      if (syncing) return;
      syncing = true;
      const ids = new Set(viewRef.current?.doc.nodes.flatMap((node) =>
        node.type === "video" && node.status === "failed" && node.taskId ? [node.taskId] : []));
      try {
        for (const id of ids) {
          if (closed || viewRef.current?.id !== openedBoardId) return;
          const task = await api.task(id).catch(() => null);
          if (task) applyRecovered(task);
        }
      } finally {
        syncing = false;
      }
    };
    const unsubscribe = typeof EventSource === "undefined" ? undefined
      : api.openTaskStream({ onTask: applyRecovered, onOpen: () => void sync(), onError: () => undefined });
    void sync();
    return () => { closed = true; unsubscribe?.(); };
  }, [openedBoardId, hasFailedVideo, applyLocal, viewRef]);

  const cancelTask = useCallback(async (taskId: string) => {
    const boardId = boardIdRef.current;
    if (!boardId) return;
    try {
      const task = await api.cancelBoardTask(boardId, taskId);
      // 任务刚好已经成功：不要把它标成「已停止」，交给 reconcile 写回结果
      if (task.status === "succeeded" || viewRef.current?.id !== boardId) return;
      applyLocal((doc) => ({
        ...doc,
        nodes: syncImageBatchStatus(doc.nodes.map((node) => {
          if ((node.type === "image" || node.type === "video" || node.type === "audio") && node.taskId === taskId) {
            return { ...node, status: "cancelled", error: "已停止", updatedAt: now() } as BoardNode;
          }
          if (node.type === "config" && !node.imageBatchResultIds && node.lastTaskId === taskId) {
            return { ...node, status: "cancelled", error: "已停止", updatedAt: now() } as BoardNode;
          }
          return node;
        })),
      }), "generate:cancel", true);
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "停止失败");
    }
  }, [applyLocal]);

  const retryTask = useCallback(async (taskId: string) => {
    const boardId = boardIdRef.current;
    if (!boardId) return null;
    try {
      const result = await api.retryBoardTask(boardId, taskId);
      if (viewRef.current?.id !== boardId) return null;
      const resultIds = new Set(result.resultNodeIds);
      applyLocal((doc) => ({
        ...doc,
        nodes: syncImageBatchStatus(doc.nodes.map((node) => {
          if (node.type !== "config" && node.type !== "text" && node.taskId === taskId
            && (resultIds.has(node.id) || (node.type === "image" && resultIds.size === 1))) {
            return {
              ...node,
              taskId: result.task.id,
              status: "loading",
              assetId: null,
              error: undefined,
              updatedAt: now(),
            } as BoardNode;
          }
          if (node.type === "config" && !node.imageBatchResultIds && node.lastTaskId === taskId) {
            return {
              ...node,
              lastTaskId: result.task.id,
              status: "loading",
              error: undefined,
              updatedAt: now(),
            } as BoardNode;
          }
          return node;
        })),
      }), "generate:retry", true);
      return { taskId: result.task.id, resultNodeIds: result.resultNodeIds };
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "重试失败");
      return null;
    }
  }, [applyLocal]);

  const importTemplate = useCallback(async (templateId: string, values?: Record<string, { text?: string; assetId?: string }>) => {
    const id = boardIdRef.current;
    if (!id || viewRef.current?.id !== id) return null;
    // 模板会写进当前文档；先把本地改动落库再导入，避免冲突把其中一边冲掉
    await flush();
    if (boardIdRef.current !== id || viewRef.current?.id !== id) return null;
    try {
      const result = await (values ? api.importTemplateToBoard(id, templateId, values) : api.importTemplateToBoard(id, templateId));
      if (boardIdRef.current !== id) return null;
      adoptSavedView(result.board, true);
      return result.addedNodes;
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "导入模板失败");
      return null;
    }
  }, [flush, adoptSavedView]);

  const undo = useCallback(async () => {
    if (!boardIdRef.current || !viewRef.current) return;
    await flush();
    if (!viewRef.current) return;
    try {
      const next = await api.undoBoard(boardIdRef.current, viewRef.current.version);
      setView(next);
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "撤销失败");
    }
  }, [flush, setView]);

  const redo = useCallback(async () => {
    if (!boardIdRef.current || !viewRef.current) return;
    await flush();
    if (!viewRef.current) return;
    try {
      const next = await api.redoBoard(boardIdRef.current, viewRef.current.version);
      setView(next);
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "重做失败");
    }
  }, [flush, setView]);

  const restoreVersion = useCallback(async (version: number) => {
    const id = boardIdRef.current;
    if (!id || viewRef.current?.id !== id) return;
    // 先把当前未保存的改动落库，恢复操作才有一条可撤销的“恢复前”快照
    await flush();
    const current = viewRef.current;
    if (boardIdRef.current !== id || current?.id !== id) return;
    try {
      const next = await api.restoreBoardVersion(id, version, current.version);
      if (boardIdRef.current !== id) return;
      setView(next);
      toastRef.current("success", `已恢复到版本 ${version}`);
    } catch (error) {
      toastRef.current("error", error instanceof Error ? error.message : "恢复历史版本失败");
    }
  }, [flush, setView]);

  return useMemo(() => ({
    view,
    loading,
    saving,
    retrying,
    submitting,
    selection,
    viewport,
    reload,
    applyDelta,
    setSelection,
    setViewport,
    addNode,
    addImageNode,
    updateNode,
    updateNodeSilently,
    choosePrimaryImage,
    setImageResultsExpanded,
    applyStyle,
    removeNodes,
    duplicateNodes,
    autoLayout,
    moveNodes,
    addEdge,
    updateEdge,
    removeEdges,
    createGroup,
    updateGroup,
    ungroup,
    generate,
    cancelTask,
    retryTask,
    uploadAsset,
    removeAsset,
    rename,
    undo,
    redo,
    restoreVersion,
    importTemplate,
    flush,
    ensureSaved,
    updateDocumentOnServer,
  }), [
    view, loading, saving, retrying, submitting, selection, viewport,
    reload, applyDelta, setSelection, setViewport, addNode, addImageNode, updateNode, updateNodeSilently, choosePrimaryImage, setImageResultsExpanded,
    removeNodes, duplicateNodes, autoLayout, moveNodes, addEdge, updateEdge, removeEdges,
    createGroup, updateGroup, ungroup, generate, cancelTask, retryTask,
    uploadAsset, removeAsset, rename, undo, redo, restoreVersion, importTemplate, flush, ensureSaved, updateDocumentOnServer,
  ]);
}
