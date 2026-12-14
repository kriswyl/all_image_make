/**
 * JSON 查看器。
 *
 * 不是把 JSON 原文再排一遍，而是真的按结构展示：对象/数组可折叠，
 * 标量按类型着色。目的是让「这个响应到底长什么样」一眼能看清，
 * 而不是让用户去数括号。
 *
 * 折叠状态用路径（`users.0.name`）当 key 存，这样重新渲染时折叠位置不丢。
 */
import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** 默认展开到这一层，再深就折叠——否则一个大响应会铺满整屏 */
const DEFAULT_OPEN_DEPTH = 2;

function typeOf(value: Json): "null" | "boolean" | "number" | "string" | "array" | "object" {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value as "boolean" | "number" | "string" | "object";
}

function summary(value: Json): string {
  if (Array.isArray(value)) return `[] ${value.length} 项`;
  const keys = Object.keys(value as object);
  return `{} ${keys.length} 个字段`;
}

function Leaf({ value }: { value: Json }) {
  const kind = typeOf(value);
  if (kind === "string") return <span className="rc-json-string">"{String(value)}"</span>;
  if (kind === "number") return <span className="rc-json-number">{String(value)}</span>;
  if (kind === "boolean") return <span className="rc-json-boolean">{String(value)}</span>;
  if (kind === "null") return <span className="rc-json-null">null</span>;
  return null;
}

function Node({ name, value, path, depth, open, toggle }: {
  name?: string;
  value: Json;
  path: string;
  depth: number;
  open: Set<string>;
  toggle: (path: string) => void;
}) {
  const kind = typeOf(value);
  const isBranch = kind === "array" || kind === "object";
  const isOpen = open.has(path);

  if (!isBranch) {
    return (
      <div className="rc-json-row" style={{ paddingLeft: depth * 14 }}>
        {name !== undefined ? <span className="rc-json-key">{name}</span> : null}
        <Leaf value={value} />
      </div>
    );
  }

  const entries: Array<[string, Json]> = kind === "array"
    ? (value as Json[]).map((item, index) => [String(index), item])
    : Object.entries(value as Record<string, Json>);

  return (
    <>
      <div className="rc-json-row" style={{ paddingLeft: depth * 14 }}>
        <button
          type="button"
          className="rc-json-toggle"
          aria-expanded={isOpen}
          aria-label={isOpen ? "折叠" : "展开"}
          onClick={() => toggle(path)}
        >
          <ChevronRight size={12} className={isOpen ? "is-open" : ""} />
        </button>
        {name !== undefined ? <span className="rc-json-key">{name}</span> : null}
        <span className="rc-json-summary">{summary(value)}</span>
      </div>
      {isOpen ? entries.map(([key, item]) => (
        <Node
          key={`${path}.${key}`}
          name={key}
          value={item}
          path={`${path}.${key}`}
          depth={depth + 1}
          open={open}
          toggle={toggle}
        />
      )) : null}
    </>
  );
}

export function JsonViewer({ text }: { text: string }) {
  const parsed = useMemo(() => {
    try { return { value: JSON.parse(text) as Json, error: null }; }
    catch (error) { return { value: null, error: error instanceof Error ? error.message : "解析失败" }; }
  }, [text]);

  // 初始展开状态：只展开前 DEFAULT_OPEN_DEPTH 层
  const initialOpen = useMemo(() => {
    const open = new Set<string>();
    const walk = (value: Json, path: string, depth: number) => {
      if (depth >= DEFAULT_OPEN_DEPTH) return;
      if (typeOf(value) !== "array" && typeOf(value) !== "object") return;
      open.add(path);
      const entries = Array.isArray(value)
        ? value.map((item, index) => [String(index), item] as const)
        : Object.entries(value as Record<string, Json>);
      for (const [key, item] of entries) walk(item, `${path}.${key}`, depth + 1);
    };
    if (parsed.value !== null) walk(parsed.value, "$", 0);
    return open;
  }, [parsed.value]);

  const [open, setOpen] = useState(initialOpen);
  const toggle = (path: string) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(path)) next.delete(path); else next.add(path);
    return next;
  });

  if (parsed.error) {
    return <div className="rc-notice is-error">JSON 解析失败：{parsed.error}</div>;
  }
  return (
    <div className="rc-json">
      <Node value={parsed.value} path="$" depth={0} open={open} toggle={toggle} />
    </div>
  );
}
