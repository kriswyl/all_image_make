/**
 * 独立工作区：把产物放大到全屏浮层里看。
 *
 * 浮层是「同一个 Artifact 的放大版」而不是另一个渲染器——所以内容区直接
 * 复用传入的 `children`（由 RichContentRenderer 渲染），工具栏行为一致，
 * 不会出现「浮层里和气泡里长得不一样」。
 *
 * 关闭方式：右上角按钮、点遮罩、按 Esc。打开时锁住 body 滚动，
 * 否则背景会跟着滚，用户看完关掉发现位置变了。
 */
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export function ArtifactModal({
  title,
  onClose,
  actions,
  children,
}: {
  title: string;
  onClose: () => void;
  /** 工具栏右侧的额外按钮（复制、下载等） */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // 打开时把焦点移进浮层，键盘用户不会还停在背景里
    panel.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="rc-modal-overlay"
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={panel}
        className="rc-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div className="rc-toolbar">
          <span className="rc-toolbar-label">{title}</span>
          <div className="rc-toolbar-actions">
            {actions}
            <button
              type="button"
              className="rc-icon-button"
              aria-label="关闭"
              data-tooltip="关闭（Esc）"
              onClick={onClose}
            >
              <X size={15} />
            </button>
          </div>
        </div>
        <div className="rc-modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
