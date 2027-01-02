import { useEffect, useRef, useState } from "react";

/** Keep transient text local. Publish valid numbers immediately for submission,
 * normalize on blur/Enter, and restore the focus-time value on Escape. */
export interface NumericDraftInputProps {
  value: number | undefined;
  min?: number;
  max?: number;
  step?: number;
  /** true 时清空允许保持空并回调 undefined；false 时清空后失焦恢复到最后一次有效值 */
  allowEmpty?: boolean;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  title?: string;
  "aria-label"?: string;
  onChange: (next: number | undefined) => void;
}

export function NumericDraftInput({
  value, min, max, step = 1, allowEmpty = false, onChange, ...rest
}: NumericDraftInputProps) {
  const [text, setText] = useState(value !== undefined ? String(value) : "");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(value !== undefined ? String(value) : "");
  }, [value, min, max, editing]);

  const original = useRef(value);
  const skipBlur = useRef(false);
  const precision = String(step).split(".")[1]?.length ?? 0;
  const round = (n: number) => precision ? Number(n.toFixed(precision)) : Math.round(n);
  const clamp = (n: number) => Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min ?? 0, n));

  const commitText = (rawText: string) => {
    const trimmed = rawText.trim();
    if (trimmed === "") {
      if (allowEmpty) {
        setText("");
        if (value !== undefined) onChange(undefined);
        return;
      }
      const fallback = clamp(value ?? min ?? step ?? 1);
      const rounded = round(fallback);
      setText(String(rounded));
      if (rounded !== value) onChange(rounded);
      return;
    }
    const parsed = Number(trimmed);
    const next = round(clamp(Number.isFinite(parsed) ? parsed : (value ?? min ?? 1)));
    setText(String(next));
    if (next !== value) onChange(next);
  };

  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      step={step}
      value={text}
      onFocus={(event) => {
        original.current = value;
        setEditing(true);
        event.currentTarget.select();
      }}
      onChange={(event) => {
        const raw = event.target.value;
        if (!Number.isInteger(step) || (min ?? 0) < 0 || /^\d*$/.test(raw)) {
          setText(raw);
          if (raw === "") {
            if (allowEmpty && value !== undefined) onChange(undefined);
          } else {
            const n = Number(raw);
            if (Number.isFinite(n) && clamp(n) === n) onChange(round(n));
          }
        }
      }}
      onBlur={() => {
        setEditing(false);
        if (!skipBlur.current) commitText(text);
        skipBlur.current = false;
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          skipBlur.current = true;
          setText(String(original.current ?? ""));
          if (value !== original.current) onChange(original.current);
          setEditing(false);
          event.currentTarget.blur();
        } else if (event.key === "Enter") {
          event.stopPropagation();
          skipBlur.current = true;
          event.preventDefault();
          commitText(text);
          setEditing(false);
          event.currentTarget.blur();
        } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          const delta = (event.key === "ArrowUp" ? 1 : -1) * step;
          const base = text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : (value ?? min ?? 0);
          const next = round(clamp(base + delta));
          setText(String(next));
          if (next !== value) onChange(next);
        }
      }}
    />
  );
}
