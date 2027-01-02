import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Task } from "../../shared/types";

type Layout = {
  width: number;
  font: string;
  heights: Map<string, number>;
  start: number;
  end: number;
};

// Keep the native table and its column widths. Never guess row heights: a
// narrow channel, status or timestamp can wrap differently for each record.
export function useHistoryRows(records: Task[], enabled: boolean, scroll: { current: { top: number } }) {
  const pendingTop = useRef<number | null>(null);
  const returning = useRef(false);
  const body = useRef<HTMLTableSectionElement>(null);
  const [layout, setLayout] = useState<Layout>();
  const [keyboard, setKeyboard] = useState(false);
  const windowed = enabled && records.length > 60 && !keyboard;
  const current = windowed ? layout : undefined;
  const keys = windowed ? records.map(task => JSON.stringify([
    task.id, task.channelName, task.model, task.status, task.createdAt,
  ])) : [];

  useLayoutEffect(() => {
    if (!enabled) {
      returning.current = true;
      pendingTop.current = null;
      setKeyboard(false);
      return;
    }
    const restoring = returning.current;
    returning.current = false;
    if (!windowed) {
      if (records.length <= 60) setLayout(undefined);
      return;
    }
    const tableBody = body.current;
    const surface = tableBody?.closest<HTMLElement>(".workspace-surface");
    if (!tableBody || !surface || !surface.clientHeight) return;

    const width = tableBody.getBoundingClientRect().width;
    if (!width) return;
    const font = getComputedStyle(document.documentElement).fontSize;
    if (current && (current.width !== width || current.font !== font)) {
      // Old placeholders can clamp scrollTop before the new rows are measured.
      pendingTop.current = restoring ? scroll.current.top : surface.scrollTop;
      setLayout(undefined);
      return;
    }
    if (pendingTop.current !== null) {
      surface.scrollTop = pendingTop.current;
      pendingTop.current = null;
    }

    const unchanged = current && current.heights.size === keys.length &&
      keys.every(key => current.heights.has(key));
    const heights = unchanged ? current.heights : new Map<string, number>();
    const offsets = [0];
    for (let i = 0; i < keys.length; i++) {
      const height = current?.heights.get(keys[i]) ?? tableBody.rows[i].getBoundingClientRect().height;
      if (!height) return;
      if (!unchanged) heights.set(keys[i], height);
      offsets.push(offsets[i] + height);
    }

    const measure = (fromScroll = false) => {
      const rect = tableBody.getBoundingClientRect();
      if (!rect.width) return;
      if (rect.width !== width || getComputedStyle(document.documentElement).fontSize !== font) {
        pendingTop.current = surface.scrollTop;
        setLayout(undefined);
        return;
      }
      const top = surface.getBoundingClientRect().top - rect.top;
      const buffer = surface.clientHeight;
      let start = 0;
      let end = keys.length;
      while (start < end && offsets[start + 1] < top - buffer) start++;
      while (end > start && offsets[end - 1] > top + 2 * buffer) end--;
      if (!unchanged || current.start !== start || current.end !== end) {
        const update = () => setLayout({ width, font, heights, start, end });
        // Jumping past the overscan must replace placeholders before paint.
        if (fromScroll && current && ((current.start > 0 && top < offsets[current.start]) ||
            (current.end < keys.length && top + buffer > offsets[current.end]))) {
          flushSync(update);
        } else update();
      }
    };
    // Restore native tab order before keyboard navigation crosses the window.
    const onTab = (event: KeyboardEvent) => {
      if (event.key === "Tab") setKeyboard(true);
    };
    measure();
    const onScroll = () => measure(true);
    surface.addEventListener("scroll", onScroll);
    surface.addEventListener("keydown", onTab, true);
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => measure());
    resize?.observe(surface);
    resize?.observe(tableBody);
    return () => {
      surface.removeEventListener("scroll", onScroll);
      surface.removeEventListener("keydown", onTab, true);
      resize?.disconnect();
    };
  });

  // Keep native focus targets at both ends when entering from outside the table.
  return { body, placeholder(index: number) {
    if (!current || index < 3 || index >= keys.length - 3 || (index >= current.start && index < current.end)) return;
    return current.heights.get(keys[index]);
  } };
}
