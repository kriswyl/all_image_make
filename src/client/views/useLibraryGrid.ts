import { useLayoutEffect, useRef, useState } from "react";

// All library cards use the same square media box and two single-line captions.
// Measure the real pitch after layout so DPI, font and column changes are respected.
export function libraryWindow(count: number, columns: number, pitch: number, top: number, height: number) {
  const rows = Math.ceil(count / columns);
  const first = Math.min(Math.max(0, rows - 1), Math.max(0, Math.floor(top / pitch) - 2));
  const last = Math.min(rows, Math.max(first + 1, Math.ceil((top + height) / pitch) + 2));
  return { start: first * columns, end: Math.min(count, last * columns),
    before: first * pitch, after: (rows - last) * pitch };
}

export function useLibraryGrid(count: number, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<ReturnType<typeof libraryWindow>>();
  const windowed = enabled && count > 60;
  useLayoutEffect(() => {
    const grid = ref.current;
    const surface = grid?.closest<HTMLElement>(".workspace-surface");
    if (!windowed || !grid || !surface) { setRange(undefined); return; }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const first = grid.firstElementChild;
      if (!first || !surface.clientHeight || !grid.clientWidth) return;
      const css = getComputedStyle(grid);
      const columns = css.gridTemplateColumns.split(" ").length;
      const pitch = first.getBoundingClientRect().height + (parseFloat(css.rowGap) || 0);
      if (!pitch) return;
      const top = surface.getBoundingClientRect().top - grid.getBoundingClientRect().top;
      const next = libraryWindow(count, columns, pitch, top, surface.clientHeight);
      if (grid.contains(document.activeElement)) {
        // Do not evict a keyboard-focused card. Pointer focus can leave the viewport.
        if (document.activeElement?.matches(":focus-visible")) return;
      }
      setRange(old => old && old.start === next.start && old.end === next.end &&
        old.before === next.before && old.after === next.after ? old : next);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const keyboard = (event: KeyboardEvent) => { if (event.key === "Tab") setRange(undefined); };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    observer?.observe(grid);
    observer?.observe(surface);
    surface.addEventListener("scroll", schedule);
    surface.addEventListener("keydown", keyboard);
    grid.addEventListener("focusout", schedule);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      surface.removeEventListener("scroll", schedule);
      surface.removeEventListener("keydown", keyboard);
      grid.removeEventListener("focusout", schedule);
    };
  }, [count, windowed]);
  return windowed && range && range.start < count
    ? { ref, start: range.start, end: range.end, style: { paddingTop: range.before, paddingBottom: range.after } }
    : { ref, start: 0, end: count, style: undefined };
}
