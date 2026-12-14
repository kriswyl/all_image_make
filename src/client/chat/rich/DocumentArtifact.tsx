/**
 * Markdown 文档产物。
 *
 * 聊天正文已经在用 react-markdown + remark-gfm 渲染，这里直接复用同一套插件，
 * 保证「代码块里的 Markdown」和「正文里的 Markdown」排版完全一致。
 *
 * 刻意**不**递归调用 RichContentRenderer：文档里的代码块保持普通样式，
 * 否则一段文档里嵌 SVG 又嵌 HTML 会层层套壳，页面结构失控。
 */
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function DocumentArtifact({ text }: { text: string }) {
  return (
    <div className="rc-document">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}
