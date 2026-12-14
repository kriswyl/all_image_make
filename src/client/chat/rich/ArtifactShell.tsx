/**
 * 「预览 / 代码」分段切换控件。
 *
 * 预览不可用时（流式生成中、内容还没校验通过）控件仍然显示，
 * 但「预览」那一段是禁用的——用户能看见这里将会有预览，
 * 而不是切换控件在内容生成完之后突然冒出来把布局顶开。
 */
export type ArtifactMode = "preview" | "code";

export function ModeSwitch({
  mode,
  onChange,
  previewEnabled,
  previewHint,
}: {
  mode: ArtifactMode;
  onChange: (mode: ArtifactMode) => void;
  previewEnabled: boolean;
  /** 预览不可用时鼠标悬停给出的原因 */
  previewHint?: string;
}) {
  return (
    <div className="rc-segmented" role="group" aria-label="视图切换">
      <button
        type="button"
        className={`rc-segmented-item ${mode === "preview" ? "is-active" : ""}`}
        aria-pressed={mode === "preview"}
        disabled={!previewEnabled}
        data-tooltip={previewEnabled ? undefined : previewHint}
        onClick={() => onChange("preview")}
      >
        预览
      </button>
      <button
        type="button"
        className={`rc-segmented-item ${mode === "code" ? "is-active" : ""}`}
        aria-pressed={mode === "code"}
        onClick={() => onChange("code")}
      >
        代码
      </button>
    </div>
  );
}

/**
 * Artifact 外壳：工具栏（标识 + 分段切换 + 图标按钮）+ 内容区。
 *
 * 六个 Artifact 组件共用这一层，保证工具栏高度、圆角、边框完全一致，
 * 切换预览/代码时外框尺寸不跳。
 */
export function ArtifactShell({
  label,
  mode,
  onModeChange,
  previewEnabled,
  previewHint,
  actions,
  children,
}: {
  label: string;
  mode: ArtifactMode;
  onModeChange: (mode: ArtifactMode) => void;
  previewEnabled: boolean;
  previewHint?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rc-artifact">
      <div className="rc-toolbar">
        <span className="rc-toolbar-label">{label}</span>
        <div className="rc-toolbar-actions">
          <ModeSwitch
            mode={mode}
            onChange={onModeChange}
            previewEnabled={previewEnabled}
            previewHint={previewHint}
          />
          {actions}
        </div>
      </div>
      <div className="rc-artifact-body">{children}</div>
    </div>
  );
}
