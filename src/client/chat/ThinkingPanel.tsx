import { useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ChatCanvasThinkingLogo } from "../ui/ChatCanvasThinkingLogo";
import type { ThinkingPresentation } from "./useThinkingPresentation";
import "./thinking-panel.css";

export function ThinkingPanel({ thinking, waiting = false }: { thinking?: ThinkingPresentation; waiting?: boolean }) {
  const active = thinking?.finishedAt == null;
  const text = thinking?.text;
  const [open, setOpen] = useState(active);
  const bodyRef = useRef<HTMLDivElement>(null);
  const followsTail = useRef(true);
  const bodyId = useId();
  const label = active ? "正在深入思考" : `已思考 ${Math.max(1, Math.round((thinking.finishedAt! - thinking.startedAt) / 1000))} 秒`;

  useLayoutEffect(() => {
    followsTail.current = true;
    setOpen(active);
  }, [active]);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (active && open && body && followsTail.current) body.scrollTop = body.scrollHeight;
  }, [active, open, text]);

  const status = <>
    <ChatCanvasThinkingLogo active={active || waiting} />
    <span role="status">{label}</span>
  </>;
  return (
    <div className="chat-thinking">
      {text ? (
        <button type="button" className="chat-thinking-header" aria-expanded={open} aria-controls={bodyId}
          onClick={() => setOpen(value => !value)}>
          {status}
          <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
      ) : <div className="chat-thinking-header">{status}</div>}
      {text ? <div id={bodyId} ref={bodyRef} className="chat-thinking-body" hidden={!open}
        onScroll={event => {
          const body = event.currentTarget;
          followsTail.current = body.scrollHeight - body.scrollTop - body.clientHeight < 24;
        }}>{text}</div> : null}
    </div>
  );
}
