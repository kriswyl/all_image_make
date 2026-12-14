/**
 * Mermaid 图表产物。
 *
 * mermaid 库有 1MB+，所以整包动态 import：只有真的出现图表才下载，
 * 聊天首屏不受影响。
 *
 * 主题跟随：mermaid 把配色烤进它生成的 SVG 里，不像 Shiki 那样能出双主题变量，
 * 所以深浅色切换时必须重新渲染一次。用项目现成的 `useTheme()` 订阅，
 * 不自己另存一份主题状态。
 */
import { useEffect, useRef, useState } from "react";
import { useTheme } from "../../theme";

/** 每次渲染换一个 id：mermaid 用 id 当 SVG 的唯一标识，复用会撞车 */
let renderSequence = 0;

export function DiagramArtifact({ text }: { text: string }) {
  const { resolved } = useTheme();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          // neutral 比 default 更贴近项目的黑白骨架；深色下用 dark 主题
          theme: resolved === "dark" ? "dark" : "neutral",
          // 关掉安全级别里的宽松项：模型写的图不该能执行脚本
          securityLevel: "strict",
          fontFamily: "inherit",
        });
        renderSequence += 1;
        const { svg: rendered } = await mermaid.render(`rc-mermaid-${renderSequence}`, text);
        if (!cancelled && mounted.current) setSvg(rendered);
      } catch (cause) {
        // 语法错的图很常见（流式截断、模型写错），给一句人话而不是抛栈
        if (!cancelled && mounted.current) {
          setSvg(null);
          setError(cause instanceof Error ? cause.message.split("\n")[0] : "图表语法有误，无法渲染。");
        }
      }
    })();
    return () => { cancelled = true; };
  }, [text, resolved]);

  if (error) return <div className="rc-notice is-error">图表无法渲染：{error}</div>;
  if (!svg) return <div className="rc-diagram-stage"><span className="rc-notice">正在渲染图表…</span></div>;
  return (
    <div className="rc-diagram-stage">
      {/* mermaid 生成的 SVG 已是它自己转义过的字符串，且 securityLevel: strict */}
      <div className="rc-diagram-svg" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
}
