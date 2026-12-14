import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError, api } from "../api";
import { applyBoardDeltaToDoc, DEFAULT_BOARD_VIEWPORT, type BoardDelta, type BoardDoc, type BoardView, type BoardViewport } from "../../shared/board";
import { mergeBoardEdits } from "./board-edit-merge";

const SAVE_DEBOUNCE_MS = 400;
const SELECTION_DEBOUNCE_MS = 250;
const VIEWPORT_DEBOUNCE_MS = 600;

type Toast = (kind: "success" | "error", message: string) => void;
type PendingBoardSave = { doc: BoardDoc; reason: string; baseVersion: number };
interface BoardSaveQueue {
  pending: PendingBoardSave | null;
  inFlight: PendingBoardSave | null;
  timer: number | null;
  failures: number;
  lastNoticeAt: number;
  lastSaved: BoardView | null;
}

/** Owns the board snapshot, optimistic edits, and the versioned save queue. */
export function useBoardDocument(boardId: string | null, onToast: Toast) {
  const [view, setViewState] = useState<BoardView | null>(null);
  const [loading, setLoading] = useState(Boolean(boardId));
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selection, setSelectionState] = useState<string[]>([]);
  const [viewport, setViewportState] = useState<BoardViewport>({ ...DEFAULT_BOARD_VIEWPORT });

  const viewRef = useRef<BoardView | null>(null);
  const selectionRef = useRef<string[]>([]);
  const viewportRef = useRef<BoardViewport>({ ...DEFAULT_BOARD_VIEWPORT });
  const saveQueues = useRef(new Map<string, BoardSaveQueue>());
  const submissionRef = useRef<BoardView | null>(null);
  const reloadSeqRef = useRef(0);
  const selectionTimerRef = useRef<number | null>(null);
  const viewportTimerRef = useRef<number | null>(null);
  const toastRef = useRef(onToast);
  const boardIdRef = useRef(boardId);

  useEffect(() => { toastRef.current = onToast; }, [onToast]);
  useLayoutEffect(() => { boardIdRef.current = boardId; }, [boardId]);

  const setView = useCallback((incoming: BoardView, keepInteraction = false) => {
    if (boardIdRef.current !== incoming.id) return;
    let next = incoming;
    if (keepInteraction && viewRef.current?.id === incoming.id) {
      const nodeIds = new Set(incoming.doc.nodes.map(node => node.id));
      next = { ...incoming, viewport: viewportRef.current,
        selection: selectionRef.current.filter(nodeId => nodeIds.has(nodeId)) };
    }
    viewRef.current = next;
    setViewState(next);
    viewportRef.current = next.viewport;
    setViewportState(next.viewport);
    selectionRef.current = next.selection;
    setSelectionState(next.selection);
  }, []);

  const reload = useCallback(async () => {
    const id = boardIdRef.current;
    const sequence = ++reloadSeqRef.current;
    const priorQueue = id ? saveQueues.current.get(id) : undefined;
    setSaving(Boolean(priorQueue?.inFlight));
    setRetrying(Boolean(priorQueue?.failures));
    if (!id) {
      viewRef.current = null;
      setViewState(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const loaded = await api.board(id);
      if (sequence !== reloadSeqRef.current || boardIdRef.current !== id) return;
      const queue = saveQueues.current.get(id);
      const saved = queue?.lastSaved ?? priorQueue?.lastSaved;
      const next = saved && saved.version > loaded.version ? saved : loaded;
      const draft = queue?.pending ?? queue?.inFlight;
      const current = viewRef.current;
      if (current?.id === id) {
        if (draft || submissionRef.current?.id === id || current.version > next.version) return;
        setView(next, true);
      } else {
        const doc = draft?.doc ?? next.doc;
        const ids = new Set(doc.nodes.map(node => node.id));
        setView({ ...next, doc, selection: next.selection.filter(nodeId => ids.has(nodeId)) });
      }
    } catch (error) {
      if (sequence !== reloadSeqRef.current || boardIdRef.current !== id) return;
      toastRef.current("error", error instanceof Error ? error.message : "无限画布加载失败");
      if (viewRef.current?.id !== id) {
        viewRef.current = null;
        setViewState(null);
      }
    } finally {
      if (sequence === reloadSeqRef.current) setLoading(false);
    }
  }, [setView]);

  const applyDelta = useCallback((delta: BoardDelta): boolean => {
    const current = viewRef.current;
    if (!current || current.id !== delta.boardId || current.id !== boardIdRef.current) return false;
    const queue = saveQueues.current.get(current.id);
    if (queue?.pending || queue?.inFlight || submissionRef.current?.id === current.id || current.version !== delta.baseVersion) return false;

    const doc = applyBoardDeltaToDoc(current.doc, delta);
    setView({
      ...current,
      doc,
      version: delta.version,
      canUndo: true,
      canRedo: false,
    }, true);
    return true;
  }, [setView]);

  const flushBoard = useCallback(async (id: string): Promise<boolean> => {
    const queue = saveQueues.current.get(id);
    if (!queue) return true;
    if (queue.timer !== null) window.clearTimeout(queue.timer);
    queue.timer = null;
    if (queue.inFlight || submissionRef.current?.id === id) return false;
    const pending = queue.pending;
    if (!pending) return true;
    const isOpen = () => boardIdRef.current === id && viewRef.current?.id === id;

    queue.pending = null;
    queue.inFlight = pending;
    if (boardIdRef.current === id) setSaving(true);
    let savedSuccessfully = false;
    let reloadAfterFailure = false;
    try {
      const saved = await api.saveBoard(id, pending);
      queue.lastSaved = saved;
      const laterEdit = queue.pending as PendingBoardSave | null;
      if (laterEdit) queue.pending = { ...laterEdit, baseVersion: saved.version };
      if (isOpen()) {
        const doc = laterEdit?.doc ?? saved.doc;
        setView(laterEdit ? { ...saved, doc, canUndo: true, canRedo: false } : saved, true);
      }
      if (queue.failures >= 2) toastRef.current("success", "连接已恢复，改动已保存");
      queue.failures = 0;
      queue.lastNoticeAt = 0;
      savedSuccessfully = true;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status >= 500) {
        // 切到另一块板后，旧板仍单独保留最后一份草稿和重试计划。
        queue.pending ??= pending;
        queue.failures += 1;
        const now = Date.now();
        if (queue.failures >= 2 && now - queue.lastNoticeAt > 20_000) {
          queue.lastNoticeAt = now;
          toastRef.current("error", error instanceof ApiError ? `保存暂未成功：${error.message}，正在重试…` : "无法连接本地服务，正在重试保存…");
        }
      } else {
        queue.pending = null;
        queue.failures = 0;
        const conflict = error.code === "BOARD_VERSION_CONFLICT";
        const latest = conflict ? (error.details as { board?: BoardView } | undefined)?.board : undefined;
        if (latest?.id === id) queue.lastSaved = latest;
        if (isOpen() && latest?.id === id) {
          setView(latest, true);
        } else {
          reloadAfterFailure = isOpen();
        }
        toastRef.current("error", conflict
          ? (isOpen() ? "无限画布已在别处更新，已重新加载" : "上一画布已在别处更新，本次改动未保存")
          : error.message || "保存失败");
      }
    } finally {
      queue.inFlight = null;
      if (queue.timer !== null) window.clearTimeout(queue.timer);
      queue.timer = null;
      if (queue.pending) {
        const delay = queue.failures ? Math.min(10_000, 2_000 * 2 ** (queue.failures - 1)) : 0;
        queue.timer = window.setTimeout(() => { void flushBoard(id); }, delay);
      } else {
        saveQueues.current.delete(id);
      }
      if (boardIdRef.current === id) {
        setSaving(false);
        setRetrying(Boolean(queue.failures));
      }
    }
    if (reloadAfterFailure && isOpen()) await reload();
    return savedSuccessfully;
  }, [reload, setView]);

  const flush = useCallback(async (): Promise<void> => {
    const id = boardIdRef.current;
    if (id) await flushBoard(id);
  }, [flushBoard]);

  useEffect(() => {
    void reload();
    return () => {
      if (selectionTimerRef.current !== null) {
        window.clearTimeout(selectionTimerRef.current);
        selectionTimerRef.current = null;
        if (boardId && viewRef.current?.id === boardId) void api.saveBoardSelection(boardId, selectionRef.current).catch(() => undefined);
      }
      if (viewportTimerRef.current !== null) {
        window.clearTimeout(viewportTimerRef.current);
        viewportTimerRef.current = null;
        if (boardId && viewRef.current?.id === boardId) void api.saveBoardViewport(boardId, viewportRef.current).catch(() => undefined);
      }
      if (boardId) void flushBoard(boardId);
    };
  }, [boardId, flushBoard, reload]);

  /** 外部操作前等待当前画布的保存结束。 */
  const ensureSaved = useCallback(async (): Promise<boolean> => {
    const id = boardIdRef.current;
    if (!id) return true;
    if (viewRef.current?.id !== id || submissionRef.current?.id === id) return false;
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline && boardIdRef.current === id) {
      const queue = saveQueues.current.get(id);
      if (queue?.inFlight) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
        continue;
      }
      if (!queue?.pending) return true;
      if (!await flushBoard(id)) return false;
    }
    return false;
  }, [flushBoard]);

  const queueSave = useCallback((id: string, pending: PendingBoardSave, immediate: boolean) => {
    let queue = saveQueues.current.get(id);
    if (!queue) {
      queue = { pending: null, inFlight: null, timer: null, failures: 0, lastNoticeAt: 0, lastSaved: null };
      saveQueues.current.set(id, queue);
    }
    queue.pending = pending;
    if (queue.timer !== null) window.clearTimeout(queue.timer);
    queue.timer = window.setTimeout(() => { void flushBoard(id); }, immediate ? 0 : SAVE_DEBOUNCE_MS);
  }, [flushBoard]);

  const applyLocal = useCallback((mutator: (doc: BoardDoc) => BoardDoc, reason: string, immediate = false) => {
    const current = viewRef.current;
    if (!current || current.id !== boardIdRef.current) return;
    const doc = mutator(current.doc);
    const queue = saveQueues.current.get(current.id);
    const baseVersion = queue?.pending?.baseVersion ?? queue?.inFlight?.baseVersion ?? current.version;
    queueSave(current.id, { doc, reason, baseVersion }, immediate);
    const next = { ...current, doc, canUndo: true, canRedo: false };
    viewRef.current = next;
    setViewState(next);
  }, [queueSave]);

  const beginSubmission = useCallback(() => {
    const base = viewRef.current;
    const queue = base ? saveQueues.current.get(base.id) : undefined;
    if (!base || base.id !== boardIdRef.current || submissionRef.current || queue?.pending || queue?.inFlight) return null;
    submissionRef.current = base;
    setSubmitting(true);
    return (saved?: BoardView) => {
      submissionRef.current = null;
      setSubmitting(false);
      const draft = saveQueues.current.get(base.id)?.pending;
      const doc = saved && draft ? mergeBoardEdits(base.doc, draft.doc, saved.doc) : draft?.doc;
      if (saved) setView({ ...saved, doc: doc ?? saved.doc }, true);
      if (draft && doc) {
        queueSave(base.id, { ...draft, doc, baseVersion: saved?.version ?? draft.baseVersion }, true);
      }
    };
  }, [queueSave, setView]);

  const updateLocalDocument = useCallback((mutator: (doc: BoardDoc) => BoardDoc) => {
    const current = viewRef.current;
    if (!current || boardIdRef.current !== current.id) return;
    const next = { ...current, doc: mutator(current.doc) };
    viewRef.current = next;
    setViewState(next);
  }, []);

  const adoptSavedView = useCallback((next: BoardView, keepInteraction = false) => {
    if (boardIdRef.current !== next.id) return;
    const queue = saveQueues.current.get(next.id);
    if (queue) {
      queue.pending = null;
      if (queue.timer !== null) window.clearTimeout(queue.timer);
      queue.timer = null;
      if (!queue.inFlight) saveQueues.current.delete(next.id);
    }
    setView(next, keepInteraction);
  }, [setView]);

  const setSelection = useCallback((ids: string[]) => {
    const current = viewRef.current;
    if (!current || boardIdRef.current !== current.id) return;
    const nodeIds = new Set(current.doc.nodes.map((node) => node.id));
    const next = [...new Set(ids)].filter((id) => nodeIds.has(id));
    selectionRef.current = next;
    setSelectionState(next);
    if (selectionTimerRef.current !== null) window.clearTimeout(selectionTimerRef.current);
    selectionTimerRef.current = window.setTimeout(() => {
      selectionTimerRef.current = null;
      void api.saveBoardSelection(current.id, selectionRef.current).catch(() => undefined);
    }, SELECTION_DEBOUNCE_MS);
  }, []);

  const setViewport = useCallback((update: BoardViewport | ((current: BoardViewport) => BoardViewport)) => {
    const id = viewRef.current?.id;
    if (!id || id !== boardIdRef.current) return;
    const current = viewportRef.current;
    const next = typeof update === "function" ? update(current) : update;
    if (next.x === current.x && next.y === current.y && next.scale === current.scale) return;
    viewportRef.current = next;
    setViewportState(next);
    if (viewportTimerRef.current !== null) window.clearTimeout(viewportTimerRef.current);
    viewportTimerRef.current = window.setTimeout(() => {
      viewportTimerRef.current = null;
      void api.saveBoardViewport(id, next).catch(() => undefined);
    }, VIEWPORT_DEBOUNCE_MS);
  }, []);

  // 离开页面 / 窗口切到后台时把最后的改动写掉
  useEffect(() => {
    const flushQueues = () => {
      for (const id of saveQueues.current.keys()) void flushBoard(id);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flushQueues();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", flushQueues);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", flushQueues);
      flushQueues();
    };
  }, [flushBoard]);

  return {
    view, loading, saving, retrying, submitting, selection, viewport,
    viewRef, boardIdRef, selectionRef, toastRef,
    reload, applyDelta, setView, setSelection, setViewport,
    applyLocal, updateLocalDocument, adoptSavedView, beginSubmission, flush, ensureSaved,
  };
}
