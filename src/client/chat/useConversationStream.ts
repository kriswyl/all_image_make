import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { AgentStreamEvent, ChatMessage, ConversationStatus, ConversationView } from "../../shared/agent-types";
import { api } from "../api";
import { useThinkingPresentation } from "./useThinkingPresentation";
import type { TaskProgress } from "./ToolCard";
import { cancelVideoOverviews, respondToVideoOverview } from "./video-overview-client";

function upsert(messages: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  const index = messages.findIndex((item) => item.id === incoming.id);
  if (index === -1) return [...messages, incoming].sort((left, right) => left.seq - right.seq);
  const next = messages.slice();
  next[index] = incoming;
  return next;
}

export function useConversationStream(input: {
  activeId: string | null;
  activeIdRef: Readonly<RefObject<string | null>>;
  setView: Dispatch<SetStateAction<ConversationView | null>>;
  setStatus: Dispatch<SetStateAction<ConversationStatus>>;
  reloadView: (id: string) => Promise<unknown>;
  reloadList: () => Promise<unknown>;
  toast: (kind: "ok" | "error", text: string) => void;
}) {
  const { activeId, activeIdRef, setView, setStatus, reloadView, reloadList, toast } = input;
  const { live: thinking, byMessage: completedThinking, append: appendThinking, clear: clearThinking,
    finish: finishThinking, conclude: concludeThinking } = useThinkingPresentation();
  const [draft, renderDraft] = useState("");
  const buffer = useRef("");
  const frame = useRef<number | null>(null);
  const discard = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    buffer.current = "";
  }, []);
  const setDraft = useCallback((value: string) => {
    discard();
    renderDraft(value);
  }, [discard]);
  const appendToken = useCallback((text: string) => {
    if (frame.current !== null) { buffer.current += text; return; }
    // First token paints immediately. Coalesce the remainder until the next frame.
    renderDraft(current => current + text);
    if (typeof requestAnimationFrame === "undefined") return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const chunk = buffer.current;
      buffer.current = "";
      if (chunk) renderDraft(current => current + chunk);
    });
  }, []);
  const [plainStream, setPlainStream] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [progress, setProgress] = useState<Record<string, TaskProgress>>({});

  const clearOutput = useCallback(() => {
    clearThinking();
    setDraft("");
  }, [clearThinking, setDraft]);

  useEffect(() => {
    if (!activeId) {
      setView(null);
      setStatus("idle");
      return;
    }
    clearOutput();
    setCompressing(false);
    setProgress({});
    let closed = false;
    const isCurrent = () => !closed && activeIdRef.current === activeId;

    const onEvent = (event: AgentStreamEvent) => {
      if (!isCurrent()) return;
      switch (event.type) {
        case "video_overview_frames":
          void respondToVideoOverview(activeId, event);
          break;
        case "context_compression":
          setCompressing(event.status === "started");
          if (event.status === "finished") toast(/失败|不完整/.test(event.message) ? "error" : "ok", event.message);
          break;
        case "context_summary":
          setView((current) => current && current.id === activeId ? { ...current, contextSummary: { text: event.text, throughSeq: event.throughSeq } } : current);
          break;
        case "reasoning":
          appendThinking(event.text);
          break;
        case "text_token":
          finishThinking();
          setPlainStream(true);
          appendToken(event.text);
          break;
        case "token":
          finishThinking();
          setPlainStream(false);
          appendToken(event.text);
          break;
        case "reset":
          // 这一轮要重来：把上一段的流式内容丢掉，别和重试后的正文拼在一起
          clearOutput();
          break;
        case "status":
          setStatus(event.status);
          break;
        case "message":
          if (event.message.conversationId !== activeId) break;
          // 已落库的助手消息接替临时输出。
          if (event.message.role === "assistant") {
            finishThinking(event.message.id);
            setDraft("");
          }
          setView((current) => current?.id === activeId
            ? { ...current, messages: upsert(current.messages, event.message) }
            : current);
          if (event.message.toolResult?.ok && event.message.toolResult.data?.continuedQuery === true) void reloadView(activeId);
          break;
        case "progress":
          setProgress((current) => ({ ...current, [event.taskId]: { status: event.status, progress: event.progress } }));
          break;
        case "error":
          toast("error", event.message);
          break;
        case "done":
          cancelVideoOverviews(activeId);
          setStatus(event.status);
          concludeThinking();
          setDraft("");
          // 画布指针、任务额度这些都不在事件里，落定后拉一次最稳
          void reloadView(activeId);
          void reloadList();
          break;
        default:
          break;
      }
    };

    // EventSource 会自动重连，连上后补齐错过的消息。
    // Subscribe before reading so a message between snapshot and subscription cannot be lost.
    let opened = false;
    const fallback = setTimeout(() => { if (isCurrent() && !opened) void reloadView(activeId); }, 300);
    const close = api.openConversationStream(activeId, {
      onEvent,
      onOpen: () => { opened = true; clearTimeout(fallback); if (isCurrent()) void reloadView(activeId); },
    });
    return () => {
      closed = true;
      clearTimeout(fallback);
      discard();
      close();
    };
  }, [activeId, activeIdRef, reloadView, reloadList, toast, setView, setStatus, discard, setDraft, appendToken, clearOutput, appendThinking, finishThinking, concludeThinking]);

  return { reasoning: thinking?.text ?? "", thinking, completedThinking, draft, plainStream, compressing, progress, clearOutput, setDraft, setCompressing };
}
