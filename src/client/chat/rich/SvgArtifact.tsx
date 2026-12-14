/**
 * SVG 产物。
 *
 * SVG 是**可以直接执行脚本**的（`<svg><script>`、事件属性都能跑），
 * 所以绝不能用 `dangerouslySetInnerHTML` 直接插进页面——那等于把模型输出当代码执行。
 *
 * 这里用 `<img src="data:image/svg+xml">` 渲染：浏览器对 img 里的 SVG
 * 天然禁用脚本和外部资源，是最省事也最稳的隔离方式。
 * 代价是拿不到内部 DOM（点不到里面的元素），但预览本来也不需要交互。
 */
import { useMemo } from "react";

export function SvgArtifact({ text }: { text: string }) {
  const src = useMemo(() => {
    // 先做一次解析：语法坏掉的 SVG 交给 img 只会显示一个裂图标，
    // 提前拦下来才能给出「这不是合法 SVG」的明确提示。
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    if (doc.querySelector("parsererror")) return null;
    // 编码成 data URL；用 encodeURIComponent 而不是 btoa，省掉中文/emoji 的编码问题
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  }, [text]);

  if (!src) return <div className="rc-notice is-error">这段内容不是合法的 SVG，无法预览。</div>;
  return (
    <div className="rc-svg-stage">
      <img src={src} alt="SVG 预览" className="rc-svg-image" />
    </div>
  );
}
