import { useRef, useState, type PointerEventHandler } from "react";
import { Check, ChevronDown, Columns2, Grid2X2, GripHorizontal, Minimize2, Rows2 } from "lucide-react";
import { BoardComposerPopover } from "./BoardComposerPopover";
import type { ImageBoardNode } from "../../shared/board";
import { imageResultHeaderHeight, type ImageResultLayout } from "../../shared/board-image-results";
import type { CanvasImageResultGroup } from "./canvas-image-results";

const LAYOUTS = [
  { value: "row", label: "横排", Icon: Columns2 },
  { value: "grid", label: "网格", Icon: Grid2X2 },
  { value: "column", label: "竖排", Icon: Rows2 },
] as const;

interface Props {
  group: CanvasImageResultGroup;
  cards: ImageBoardNode[];
  onSelect: () => void;
  onLayout: (layout: ImageResultLayout) => void;
  onCollapse: () => void;
  onPointerDown: PointerEventHandler<HTMLElement>;
  onPointerMove: PointerEventHandler<HTMLElement>;
  onPointerUp: PointerEventHandler<HTMLElement>;
}

export function ImageResultGroupHeader({
  group, cards, onSelect, onLayout, onCollapse, onPointerDown, onPointerMove, onPointerUp,
}: Props) {
  const [layoutOpen, setLayoutOpen] = useState(false);
  const layoutTrigger = useRef<HTMLButtonElement>(null);
  const currentLayout = LAYOUTS.find(({ value }) => value === group.layout) ?? LAYOUTS[0];
  const first = cards[0];
  const sharedResolution = first?.naturalWidth && first.naturalHeight
    && cards.every((card) => card.naturalWidth === first.naturalWidth && card.naturalHeight === first.naturalHeight)
    ? `${first.naturalWidth} × ${first.naturalHeight}` : null;
  const failed = cards.filter((card) => card.status === "failed").length;
  const status = cards.some((card) => card.status === "loading") ? "生成中"
    : failed ? (failed === cards.length ? "生成失败" : `${failed} 张失败`)
      : cards.every((card) => card.status === "succeeded") ? "已生成"
        : cards.some((card) => card.status === "cancelled") ? "已取消" : "图片结果";
  const { x, y, width } = group.bounds;
  const header = imageResultHeaderHeight(width);
  return (
    <header className={`board-image-group-head${header > 34 ? " is-compact" : ""}`} data-board-group
      style={{ left: x, top: y - header + 4, width: Math.max(144, width) }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      <button type="button" className="board-image-group-title" title="选中或拖动图片结果组"
        onClick={onSelect} data-image-group-drag>
        <GripHorizontal size={14} aria-hidden="true" />
        <strong>{group.owner.title || "图片结果"}</strong>
      </button>
      <div className="board-image-group-meta">
        <span>{status}</span>
        <span>{group.ids.length} 张</span>
        {sharedResolution && <span className="board-image-group-resolution" title="统一分辨率">{sharedResolution}</span>}
      </div>
      <button type="button" className="board-image-layout-trigger" ref={layoutTrigger}
        aria-label={`图片排列方式，当前${currentLayout.label}`} aria-expanded={layoutOpen}
        title="切换图片排列方式" onPointerDown={(event) => event.stopPropagation()}
        onClick={() => setLayoutOpen((open) => !open)}>
        {currentLayout.label}<ChevronDown size={11} aria-hidden="true" />
      </button>
      {layoutOpen && <BoardComposerPopover anchor={layoutTrigger.current} label="图片排列方式" width={144}
        onClose={() => setLayoutOpen(false)}>
        <div className="board-composer-menu board-image-layout-options"
          onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
          {LAYOUTS.filter(({ value }) => value !== "grid" || group.ids.length > 2)
            .map(({ value, label, Icon }) => <button key={value} type="button" aria-pressed={group.layout === value}
              onClick={() => {
                setLayoutOpen(false);
                if (value !== group.layout) onLayout(value);
                layoutTrigger.current?.focus({ preventScroll: true });
              }}>
              <Icon size={14} aria-hidden="true" /><span>{label}</span>
              {group.layout === value && <Check size={13} aria-hidden="true" />}
            </button>)}
        </div>
      </BoardComposerPopover>}
      <button type="button" className="board-image-group-collapse" aria-expanded={true} aria-label="收起图片结果"
        onPointerDown={(event) => event.stopPropagation()} onClick={onCollapse}>
        <Minimize2 size={13} />收起
      </button>
    </header>
  );
}
