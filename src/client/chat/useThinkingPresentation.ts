import { useCallback, useRef, useState } from "react";

/** Transient display state. Chat messages and the stream protocol are independent of it. */
export type ThinkingPresentation = {
  text: string;
  startedAt: number;
  finishedAt: number | null;
};

export function useThinkingPresentation() {
  const liveRef = useRef<ThinkingPresentation | null>(null);
  const [live, setLive] = useState<ThinkingPresentation | null>(null);
  const [byMessage, setByMessage] = useState<ReadonlyMap<string, ThinkingPresentation>>(() => new Map());

  const clear = useCallback(() => {
    liveRef.current = null;
    setLive(null);
  }, []);

  const append = useCallback((text: string) => {
    if (!text) return;
    const previous = liveRef.current;
    const current = previous ? { ...previous, text: previous.text + text }
      : { text, startedAt: Date.now(), finishedAt: null };
    liveRef.current = current;
    setLive(current);
  }, []);

  const finish = useCallback((messageId?: string) => {
    const previous = liveRef.current;
    if (!previous) return;
    const finished = previous.finishedAt === null ? { ...previous, finishedAt: Date.now() } : previous;
    if (messageId) {
      setByMessage(current => new Map(current).set(messageId, finished));
      clear();
    } else if (finished !== previous) {
      liveRef.current = finished;
      setLive(finished);
    }
  }, [clear]);

  const conclude = useCallback(() => {
    finish();
    liveRef.current = null;
  }, [finish]);

  return { live, byMessage, append, clear, finish, conclude };
}
