/**
 * 富内容渲染器：按语言标记和内容特征把代码块分发给对应的渲染组件。
 *
 * 分发顺序是刻意的：
 * 1. **语言标记优先。** 模型写了 ```svg 就当 SVG，不会因为内容像别的而改判。
 * 2. **内容特征兜底。** 模型经常只写 ``` 就贴内容，这时靠 `sniffLanguage` 猜。
 * 3. **都不是就按通用代码渲染。** 猜错比不猜好——最差也只是少了预览。
 *
 * 流式期间的行为是这一层的关键：
 * - 始终显示**源码**（预览不可用），分段控件的「预览」是禁用的；
 * - 内容完整且通过校验后才启用预览。
 *
 * 这样切换时容器不会突然长高：预览区在内容生成完之前就以源码高度占位，
 * 用户也不会在内容写到一半时看到一张渲染了一半的图。
 */
import { Download, Maximize2 } from "lucide-react";
import { useMemo, useState } from "react";
import { ArtifactShell, type ArtifactMode } from "./ArtifactShell";
import { ArtifactModal } from "./ArtifactModal";
import { CodeBlock, CopyButton, downloadText } from "./CodeBlock";
import { DataTable, parseCsv } from "./DataTable";
import { DiagramArtifact } from "./DiagramArtifact";
import { DocumentArtifact } from "./DocumentArtifact";
import { HtmlArtifact } from "./HtmlArtifact";
import { JsonViewer } from "./JsonViewer";
import { SvgArtifact } from "./SvgArtifact";
import { normalizeLanguage, sniffLanguage } from "./highlight";

/** 能出预览的类型；其余一律走通用代码块 */
const RENDERABLE = new Set(["svg", "html", "mermaid", "json", "csv", "markdown"]);

/** 工具栏上显示的标识 */
const KIND_LABELS: Record<string, string> = {
  svg: "SVG", html: "HTML", mermaid: "Mermaid", json: "JSON", csv: "CSV", markdown: "Markdown",
};

export type RichKind = "svg" | "html" | "mermaid" | "json" | "csv" | "markdown" | "code";

/** 决定一段围栏内容该用哪个渲染器 */
export function resolveKind(language: string, text: string): RichKind {
  const declared = normalizeLanguage(language);
  if (RENDERABLE.has(declared)) return declared as RichKind;
  if (declared !== "text") return "code"; // 明确写了别的语言，尊重它
  const sniffed = sniffLanguage(text);
  return RENDERABLE.has(sniffed) ? sniffed as RichKind : "code";
}

/**
 * 预览是否可用。
 *
 * 校验是「内容是不是完整」而不是「内容对不对」：
 * 流式截断的 JSON / CSV 渲染出来是半张表，比不渲染更误导人。
 */
function previewReady(kind: RichKind, text: string, streaming: boolean): { ok: boolean; hint?: string } {
  if (streaming) return { ok: false, hint: "内容生成完成后可预览" };
  if (!text.trim()) return { ok: false, hint: "内容为空" };
  switch (kind) {
    case "json":
      try { JSON.parse(text); return { ok: true }; }
      catch { return { ok: false, hint: "JSON 不完整，无法预览" }; }
    case "csv":
      return parseCsv(text).length > 1 ? { ok: true } : { ok: false, hint: "CSV 至少需要表头和一行数据" };
    case "svg":
      // 解析交给 SvgArtifact 自己判断；这里只拦明显没闭合的
      return /<\/svg\s*>/i.test(text) ? { ok: true } : { ok: false, hint: "SVG 还没写完" };
    case "html":
      return /<\/html\s*>/i.test(text) || !/<html[\s>]/i.test(text) ? { ok: true } : { ok: false, hint: "HTML 还没写完" };
    default:
      return { ok: true };
  }
}

export function RichContentRenderer({
  language,
  text,
  streaming = false,
}: {
  language: string;
  text: string;
  streaming?: boolean;
}) {
  const kind = useMemo(() => resolveKind(language, text), [language, text]);
  const ready = useMemo(() => previewReady(kind, text, streaming), [kind, text, streaming]);
  // 流式期间强制停在代码视图；生成完成后才允许切到预览
  const [mode, setMode] = useState<ArtifactMode>("code");
  const [workspace, setWorkspace] = useState(false);

  if (kind === "code") {
    return <CodeBlock code={text} language={language} streaming={streaming} />;
  }

  // 预览没就绪时退回代码视图，而不是显示一个空预览区
  const effectiveMode: ArtifactMode = ready.ok ? mode : "code";
  const label = KIND_LABELS[kind] ?? "内容";
  const source = <CodeBlock code={text} language={kind} streaming={streaming} />;

  const preview = (() => {
    switch (kind) {
      case "svg": return <SvgArtifact text={text} />;
      case "html": return <HtmlArtifact text={text} />;
      case "mermaid": return <DiagramArtifact text={text} />;
      case "json": return <JsonViewer text={text} />;
      case "csv": return <DataTable text={text} />;
      case "markdown": return <DocumentArtifact text={text} />;
      default: return null;
    }
  })();

  const openWorkspace = (
    <button
      type="button"
      className="rc-icon-button"
      aria-label="在独立工作区打开"
      data-tooltip="在独立工作区打开"
      onClick={() => setWorkspace(true)}
    >
      <Maximize2 size={14} />
    </button>
  );

  return (
    <>
      <ArtifactShell
        label={label}
        mode={effectiveMode}
        onModeChange={setMode}
        previewEnabled={ready.ok}
        previewHint={ready.hint}
        actions={openWorkspace}
      >
        {effectiveMode === "preview" ? preview : source}
      </ArtifactShell>
      {workspace ? (
        <ArtifactModal
          title={label}
          onClose={() => setWorkspace(false)}
          actions={
            <>
              <CopyButton text={text} />
              <button
                type="button"
                className="rc-icon-button"
                aria-label="下载"
                data-tooltip="下载"
                onClick={() => downloadText(text, kind)}
              >
                <Download size={14} />
              </button>
            </>
          }
        >
          {preview}
        </ArtifactModal>
      ) : null}
    </>
  );
}
