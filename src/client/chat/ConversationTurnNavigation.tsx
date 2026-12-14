import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { ListTree } from "lucide-react";
import "./conversation-turn-navigation.css";

export type ConversationTurn = { id: string; text: string; reply?: string };

export function ConversationTurnNavigation({ turns, threadRef, contentRef, onNavigate }: {
  turns: ConversationTurn[];
  threadRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  onNavigate: () => void;
}) {
  const navRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pointerFrame = useRef<number | null>(null);
  const pointerSample = useRef<{ index: number; y: number } | null>(null);
  const pointerMarkers = useRef(new Set<HTMLElement>());
  const anchorsRef = useRef(new Map<string, HTMLElement>());
  const [position, setPosition] = useState({ index: 0, scrollable: false });
  const [preview, setPreview] = useState<{ index: number; top: number } | null>(null);
  const [open, setOpen] = useState(false);
  const panelId = useId();

  useEffect(() => {
    const thread = threadRef.current;
    const content = contentRef.current;
    if (!thread || !content) return;
    const anchors = new Map(Array.from(content.querySelectorAll<HTMLElement>("[data-chat-turn-id]"))
      .map(element => [element.dataset.chatTurnId!, element]));
    anchorsRef.current = anchors;
    const ordered = turns.map(turn => anchors.get(turn.id));
    if (!ordered.every(Boolean)) return;

    let frame: number | null = null;
    function updatePosition() {
      frame = null;
      if (!thread || !thread.clientHeight) return;
      const maxScroll = thread.scrollHeight - thread.clientHeight;
      const scrollable = maxScroll > 2;
      let index = 0;
      if (scrollable && maxScroll - thread.scrollTop <= 2) index = ordered.length - 1;
      else if (scrollable) {
        const anchorLine = thread.getBoundingClientRect().top + Math.min(96, thread.clientHeight * 0.22);
        // 标记按消息顺序排列，只量少量锚点，避免滚动时扫描全部消息。
        let start = 0, end = ordered.length;
        while (start < end) {
          const middle = Math.floor((start + end) / 2);
          if (ordered[middle]!.getBoundingClientRect().top <= anchorLine) start = middle + 1;
          else end = middle;
        }
        index = Math.max(0, start - 1);
      }
      setPosition(previous => previous.index === index && previous.scrollable === scrollable ? previous : { index, scrollable });
    }
    function schedule() {
      if (frame === null) frame = window.requestAnimationFrame(updatePosition);
    }
    thread.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(content);
    observer?.observe(thread);
    schedule();
    return () => {
      thread.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [turns, threadRef, contentRef]);

  useEffect(() => {
    const rail = railRef.current;
    const marker = rail?.querySelector<HTMLButtonElement>('[aria-current="location"]');
    if (!rail?.clientHeight || !marker) return;
    const viewport = rail.getBoundingClientRect();
    const bounds = marker.getBoundingClientRect();
    if (bounds.top < viewport.top) rail.scrollTop += bounds.top - viewport.top;
    else if (bounds.bottom > viewport.bottom) rail.scrollTop += bounds.bottom - viewport.bottom;
  }, [position]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !navRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  useEffect(() => () => {
    if (pointerFrame.current !== null) window.cancelAnimationFrame(pointerFrame.current);
  }, []);

  function clearPointerEffect() {
    if (pointerFrame.current !== null) window.cancelAnimationFrame(pointerFrame.current);
    pointerFrame.current = null;
    pointerSample.current = null;
    for (const marker of pointerMarkers.current) marker.style.removeProperty("--turn-hover-length");
    pointerMarkers.current.clear();
    navRef.current?.style.removeProperty("--turn-pointer-preview-y");
  }

  function previewY(nav: HTMLElement, viewportY: number) {
    const relative = viewportY - nav.getBoundingClientRect().top - 16;
    return Math.max(8, Math.min(relative, nav.clientHeight - 128));
  }

  function movePointer(event: ReactPointerEvent<HTMLButtonElement>, index: number) {
    if (event.pointerType !== "mouse" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    pointerSample.current = { index, y: event.clientY };
    if (pointerFrame.current !== null) return;
    pointerFrame.current = window.requestAnimationFrame(() => {
      pointerFrame.current = null;
      const sample = pointerSample.current;
      const nav = navRef.current, rail = railRef.current;
      if (!sample || !nav || !rail) return;
      const neighbors = new Map<HTMLElement, number>();
      for (let i = Math.max(0, sample.index - 3); i <= Math.min(rail.children.length - 1, sample.index + 3); i += 1) {
        const marker = rail.children.item(i);
        if (!(marker instanceof HTMLElement)) continue;
        const rect = marker.getBoundingClientRect();
        const distance = Math.abs(sample.y - (rect.top + rect.height / 2));
        if (distance < 46) neighbors.set(marker, Math.round(16 * (1 - distance / 46)));
      }
      const top = previewY(nav, sample.y);
      for (const marker of pointerMarkers.current) {
        if (!neighbors.has(marker)) marker.style.removeProperty("--turn-hover-length");
      }
      for (const [marker, length] of neighbors) marker.style.setProperty("--turn-hover-length", `${length}px`);
      pointerMarkers.current = new Set(neighbors.keys());
      nav.style.setProperty("--turn-pointer-preview-y", `${top}px`);
      setPreview(previous => previous?.index === sample.index ? previous : { index: sample.index, top });
    });
  }

  function jump(turn: ConversationTurn, focusMessage: boolean) {
    const thread = threadRef.current;
    const anchor = anchorsRef.current.get(turn.id);
    if (!thread || !anchor) return;
    onNavigate();
    thread.scrollTop += anchor.getBoundingClientRect().top - thread.getBoundingClientRect().top - 22;
    clearPointerEffect();
    setPreview(null);
    setOpen(false);
    if (focusMessage) anchor.focus({ preventScroll: true });
  }

  function showPreview(index: number, marker: HTMLElement) {
    const nav = navRef.current;
    if (!nav) return;
    setPreview({ index, top: previewY(nav, marker.getBoundingClientRect().top) });
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? turns.length - 1
      : Math.max(0, Math.min(turns.length - 1, index + (event.key === "ArrowUp" ? -1 : 1)));
    const button = railRef.current?.querySelectorAll("button")[next];
    button?.focus();
  }

  if (!position.scrollable) return null;
  const previewTurn = preview ? turns[preview.index] : undefined;

  return (
    <nav className="chat-turn-nav" ref={navRef} aria-label="会话导航"
      onBlur={event => {
        if (open && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        clearPointerEffect();
        setPreview(null);
        if (open) { setOpen(false); triggerRef.current?.focus(); }
      }}>
      <div className="chat-turn-nav-rail" ref={railRef}
        onPointerLeave={() => { clearPointerEffect(); setPreview(null); }}
        onScroll={() => { clearPointerEffect(); setPreview(null); }}>
        {turns.map((turn, index) => (
          <button type="button" key={turn.id} className="chat-turn-nav-marker"
            aria-current={index === position.index ? "location" : undefined}
            aria-label={`第 ${index + 1} 轮：${turn.text}`} tabIndex={index === position.index ? 0 : -1}
            onPointerMove={event => movePointer(event, index)}
            onMouseEnter={event => showPreview(index, event.currentTarget)} onMouseLeave={() => setPreview(null)}
            onFocus={event => { clearPointerEffect(); showPreview(index, event.currentTarget); }} onBlur={() => setPreview(null)}
            onKeyDown={event => moveFocus(event, index)} onClick={event => jump(turn, event.detail === 0)}>
            <span aria-hidden="true" />
          </button>
        ))}
      </div>
      {preview && previewTurn ? (
        <div className="chat-turn-nav-preview" style={{ transform: `translateY(var(--turn-pointer-preview-y, ${preview.top}px))` }} aria-hidden="true">
          <strong>{previewTurn.text}</strong>
          {previewTurn.reply ? <p>{previewTurn.reply}</p> : null}
        </div>
      ) : null}
      <button type="button" ref={triggerRef} className="chat-turn-nav-toggle" aria-label="打开会话导航"
        aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(value => !value)}>
        <ListTree size={16} aria-hidden="true" />
      </button>
      {open ? <div className="chat-turn-nav-panel" id={panelId}>
        {turns.map((turn, index) => (
          <button type="button" key={turn.id} aria-current={index === position.index ? "location" : undefined}
            onClick={() => jump(turn, true)}><span>{index + 1}</span><span>{turn.text}</span></button>
        ))}
      </div> : null}
    </nav>
  );
}
