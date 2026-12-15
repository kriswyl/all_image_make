import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, Pencil, X } from "lucide-react";
import { api } from "../api";

type Entry = { id: string; text: string };
type Queue = { items: Entry[]; paused: boolean };
const empty: Queue = { items: [], paused: false };

export function useTurnQueue(id: string, ready: boolean, refresh: () => void) {
  const [queues, setQueues] = useState<Record<string, Queue>>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("chat.queues") || "{}") as Record<string, Queue>;
      return Object.fromEntries(Object.entries(saved).map(([key,q]) => [key, { ...q, paused: true }]));
    } catch { return {}; }
  });
  const [sending, setSending] = useState("");
  const [editing, setEditing] = useState("");
  const current = useRef(id);
  current.current = id;
  const queue = queues[id] ?? empty;
  function change(fn: (q: Queue) => Queue) {
    setQueues(all => ({ ...all, [id]: fn(all[id] ?? empty) }));
  }
  useEffect(() => {
    try { sessionStorage.setItem("chat.queues", JSON.stringify(queues)); } catch { /* memory fallback */ }
  }, [queues]);
  useEffect(() => { setEditing(""); }, [id]);
  const first = queue.items[0];
  useEffect(() => {
    if (!ready || !first?.text.trim() || queue.paused || editing || sending || !id) return;
    const timer = window.setTimeout(async () => {
      setSending(first.id);
      try {
        await api.sendMessage(id, first.text);
        change(q => ({ ...q, items: q.items.filter(item => item.id !== first.id) }));
        if (current.current === id) await refresh();
      } catch {
        change(q => ({ ...q, paused: true }));
      } finally { setSending(""); }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [ready, first, queue.paused, editing, sending, id]);
  const panel = queue.items.length ? <section className="turn-queue">
    <header>待发送 · {queue.items.length} <button type="button" onClick={() => change(q => ({ ...q, paused: !q.paused }))}>
      {queue.paused ? "已暂停 · 核对后继续" : "暂停"}</button></header>
    {queue.items.map((item, index) => <div key={item.id}>
      {editing === item.id ? <input autoFocus maxLength={20000} aria-label="编辑排队消息" value={item.text}
        onChange={e => { const text = e.target.value; change(q => ({ ...q, items: q.items.map(x => x === item ? { ...x, text } : x) })); }}/>
        : <span title={item.text}>{item.text}</span>}
      {sending === item.id ? "发送中" : <>
        {index > 0 && !sending && <button type="button" title="上移" onClick={() => change(q => {
          const items = [...q.items]; items.splice(index,1); items.splice(index-1,0,item); return { ...q, items };
        })}><ArrowUp size={14}/></button>}
        <button type="button" disabled={!item.text.trim() || (!!editing && editing !== item.id)} title={editing === item.id ? "完成" : "编辑"} onClick={() => setEditing(editing === item.id ? "" : item.id)}>
          {editing === item.id ? <Check size={14}/> : <Pencil size={13}/>}</button>
        <button type="button" title="移除" onClick={() => {
          if (editing === item.id) setEditing("");
          change(q => ({ ...q, items: q.items.filter(x => x.id !== item.id) }));
        }}><X size={14}/></button>
      </>}
    </div>)}
  </section> : null;
  return { panel, pause: () => change(q => ({ ...q, paused: true })),
    enqueue(text: string) {
      const item = { text, id: crypto.randomUUID() };
      change(q => ({ paused: q.items.length ? q.paused : false, items: [...q.items, item] }));
    } };
}
