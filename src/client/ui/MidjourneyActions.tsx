/**
 * Midjourney 的 U/V/R 按钮组。
 *
 * MJ 一次出的是四宫格，U1–U4 / V1–V4 分别对应原图的四个象限。这里把两组按钮
 * 各排成一个 2×2 小键盘：放大在左、变体在右，重绘单独一列。每个小键盘的格子
 * 和原图象限一一对应，看一眼就知道按的是哪张图。
 *
 * 对话创作和图片生成共用这一份，避免两处样式/含义再次走偏。
 */
import { Blend, Expand, Layers2, RotateCcw, Sparkles } from "lucide-react";
import { LoadingIndicator } from "./LoadingIndicator";
import {
  groupMidjourneyButtons, midjourneyActionKind, midjourneyActionTooltip, midjourneyButtonLabel,
  type MidjourneyButton,
} from "../../shared/midjourney";

const actionStyles: Record<string, [typeof Expand, string, string]> = {
  "4K 放大": [Expand, "4K 放大", "保留原图细节，放大到 4K，可能另计费"],
  "放大（细腻）": [Expand, "细腻放大", "尽量保留原图细节"],
  "放大（创意）": [Sparkles, "创意放大", "放大时重新演绎局部细节"],
  "变体（细微）": [Blend, "轻微变体", "保留整体构图，尝试小幅变化"],
  "变体（强烈）": [Layers2, "强烈变体", "尝试更明显的构图和细节变化"],
};

export function MidjourneyActions({
  buttons,
  busy = false,
  activeId = null,
  onAct,
  className = "",
}: {
  buttons: MidjourneyButton[];
  /** 整组禁用（提交中） */
  busy?: boolean;
  /** 正在执行的那个按钮，用于显示转圈 */
  activeId?: string | null;
  onAct: (button: MidjourneyButton) => void;
  className?: string;
}) {
  const { quadrants, extras } = groupMidjourneyButtons(buttons);

  const groups = new Map<string, MidjourneyButton[]>();
  for (const button of extras) {
    const kind = midjourneyActionKind(button.customId, button.label) ?? "other";
    const group = groups.get(kind) ?? [];
    group.push(button);
    groups.set(kind, group);
  }

  function renderAction(button: MidjourneyButton) {
    const label = midjourneyButtonLabel(button);
    const [Icon, title, tooltip] = actionStyles[label] ?? [RotateCcw, label, midjourneyActionTooltip(button)];
    const pending = activeId === button.customId;
    return (
      <button key={button.customId} type="button" className={label === "4K 放大" ? "mj-primary" : undefined}
        data-tooltip={tooltip} aria-busy={pending} disabled={busy} onClick={() => onAct(button)}>
        {pending ? <LoadingIndicator variant="dots" size={16} /> : <Icon size={15} strokeWidth={1.7} aria-hidden="true" />}
        {title}
      </button>
    );
  }

  /**
   * 一组 2×2 小键盘。格子的 gridArea 跟着象限走：1=左上、2=右上、3=左下、4=右下；
   * 缺哪张就空着，不把其他格子挤乱。
   */
  const renderGrid = (kind: "upscale" | "variation") => {
    const cells = [1, 2, 3, 4]
      .map((index) => ({ index, button: quadrants.get(index)?.[kind] }))
      .filter((cell): cell is { index: number; button: MidjourneyButton } => Boolean(cell.button));
    if (!cells.length) return null;
    return (
      <div className="mj-grid-group">
        <span>{kind === "variation" ? "变体" : cells.some(cell => cell.button.v9) ? "选图" : "放大"}</span>
        <div className={`mj-quad-grid mj-quad-grid-${kind}`}>
        {cells.map(({ index, button }) => (
          <button
            key={button.customId}
            type="button"
            data-tooltip={midjourneyActionTooltip(button)}
            aria-label={midjourneyButtonLabel(button)}
            style={{ gridArea: `${index <= 2 ? 1 : 2} / ${index % 2 ? 1 : 2}` }}
            disabled={busy}
            onClick={() => onAct(button)}
          >
            {/* 小键盘里只写 U1/V1，动作由左右两列区分，省出空间也更好对照原图 */}
            {activeId === button.customId ? <LoadingIndicator variant="dots" size={18} /> : `${kind === "upscale" ? "U" : "V"}${index}`}
          </button>
        ))}
        </div>
      </div>
    );
  };

  return (
    <div className={`mj-quad-actions ${className}`.trim()} role="group" aria-label="Midjourney 后续操作">
      <div className="mj-quad-blocks">
        {renderGrid("upscale")}
        {renderGrid("variation")}
        {extras.length ? (
          <div className="mj-quad-extras">
            {Array.from(groups, ([kind, items]) => (
              <div key={kind} className="mj-action-group">{items.map(renderAction)}</div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
