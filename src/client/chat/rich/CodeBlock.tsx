/**
 * 通用代码块。
 *
 * 视觉上是一个「白底 + 1px 浅边 + 12px 圆角」的轻容器，没有阴影：
 * 顶部一行工具栏（语言标识 + 无边框图标按钮），下面是带行号的代码区。
 *
 * 几个刻意的取舍：
 * - **默认限高。** 长代码会把整条消息顶出屏幕，所以默认最多约 24 行，
 *   超出才出现「展开」。展开状态由组件自己记住，切换不丢。
 * - **行号用 CSS 计数器。** 不往 DOM 里插 `<span>`，行号不参与文本选择，
 *   复制出来的就是纯代码。
 * - **高亮异步。** Shiki 要懒加载语言包，所以先渲染纯文本占位，
 *   高亮回来再替换；两者的行高和内边距完全一致，替换时不会跳。
 */
import { Check, Copy, Download, WrapText, ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { isTauriRuntime } from "../../api";
import { highlight, normalizeLanguage, PLAIN_LANGUAGE } from "./highlight";

/** 超过这个行数才默认折叠，避免两三行的代码也出现「展开」按钮 */
const COLLAPSE_LINE_THRESHOLD = 24;

/** 语言标识显示名：让 `typescript` 显示成 `TypeScript` 而不是小写一串 */
const LANGUAGE_LABELS: Record<string, string> = {
  javascript: "JavaScript", typescript: "TypeScript", jsx: "JSX", tsx: "TSX",
  python: "Python", ruby: "Ruby", rust: "Rust", go: "Go", shell: "Shell",
  yaml: "YAML", markdown: "Markdown", html: "HTML", css: "CSS", scss: "SCSS",
  json: "JSON", sql: "SQL", xml: "XML", svg: "SVG", mermaid: "Mermaid",
  cpp: "C++", csharp: "C#", java: "Java", kotlin: "Kotlin", swift: "Swift",
  php: "PHP", docker: "Dockerfile", graphql: "GraphQL", diff: "Diff",
  ini: "INI", toml: "TOML", csv: "CSV", vue: "Vue", svelte: "Svelte",
  powershell: "PowerShell", "objective-c": "Objective-C", text: "纯文本",
};

/** 下载时用的扩展名，让存下来的文件能直接被编辑器识别 */
const LANGUAGE_EXTENSIONS: Record<string, string> = {
  javascript: "js", typescript: "ts", jsx: "jsx", tsx: "tsx", python: "py",
  ruby: "rb", rust: "rs", go: "go", shell: "sh", yaml: "yml", markdown: "md",
  html: "html", css: "css", scss: "scss", json: "json", sql: "sql", xml: "xml",
  svg: "svg", mermaid: "mmd", cpp: "cpp", csharp: "cs", java: "java",
  kotlin: "kt", swift: "swift", php: "php", docker: "Dockerfile",
  graphql: "graphql", diff: "diff", ini: "ini", toml: "toml", csv: "csv",
  vue: "vue", svelte: "svelte", powershell: "ps1", "objective-c": "m",
};

export function languageLabel(language: string): string {
  const normalized = normalizeLanguage(language);
  return LANGUAGE_LABELS[normalized] ?? (normalized === PLAIN_LANGUAGE ? "代码" : normalized);
}

export async function downloadText(text: string, language: string, fileName?: string) {
  const extension = LANGUAGE_EXTENSIONS[normalizeLanguage(language)] ?? "txt";
  const name = fileName ?? `code.${extension}`;
  if (isTauriRuntime()) {
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const target = await save({ defaultPath: name });
      if (target) {
        const { writeFile } = await import("@tauri-apps/plugin-fs");
        await writeFile(target, new TextEncoder().encode(text));
      }
    } catch {
      window.alert("保存失败，请重新选择保存位置。");
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // 立刻 revoke 会让部分浏览器来不及开始下载
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 复制到剪贴板。
 *
 * `navigator.clipboard` 在非 HTTPS 或权限被拒时会抛错，
 * 退回到 `execCommand` 这条老路——能用总比让用户手动框选强。
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** 复制按钮：点完变对勾，2 秒后自己回去 */
export function CopyButton({ text, label = "复制" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  return (
    <button
      type="button"
      className="rc-icon-button"
      aria-label={copied ? "已复制" : label}
      data-tooltip={copied ? "已复制" : label}
      onClick={() => {
        void copyText(text).then((ok) => {
          if (!ok) return;
          setCopied(true);
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

export function CodeBlock({
  code,
  language,
  fileName,
  streaming = false,
  maxHeight,
}: {
  code: string;
  language: string;
  /** 有文件名时工具栏显示文件名，否则显示语言标识 */
  fileName?: string;
  /** 流式输出期间不做高亮：内容每个 token 都在变，高亮既浪费又闪烁 */
  streaming?: boolean;
  maxHeight?: number;
}) {
  const [html, setHtml] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [wrap, setWrap] = useState(false);
  const lineCount = useMemo(() => code.split("\n").length, [code]);
  const collapsible = lineCount > COLLAPSE_LINE_THRESHOLD;

  useEffect(() => {
    if (streaming) { setHtml(null); return; }
    let cancelled = false;
    void highlight(code, language).then((result) => { if (!cancelled) setHtml(result); });
    return () => { cancelled = true; };
  }, [code, language, streaming]);

  return (
    <div className={`rc-code ${collapsible && !expanded ? "is-collapsed" : ""}`}>
      <div className="rc-toolbar">
        <span className="rc-toolbar-label">{fileName ?? languageLabel(language)}</span>
        <div className="rc-toolbar-actions">
          <button
            type="button"
            className={`rc-icon-button ${wrap ? "is-on" : ""}`}
            aria-label={wrap ? "关闭自动换行" : "自动换行"}
            aria-pressed={wrap}
            data-tooltip={wrap ? "关闭自动换行" : "自动换行"}
            onClick={() => setWrap((value) => !value)}
          >
            <WrapText size={14} />
          </button>
          <CopyButton text={code} />
          <button
            type="button"
            className="rc-icon-button"
            aria-label="下载代码"
            data-tooltip="下载"
            onClick={() => downloadText(code, language, fileName)}
          >
            <Download size={14} />
          </button>
        </div>
      </div>
      <div
        className={`rc-code-body ${wrap ? "is-wrap" : ""}`}
        style={maxHeight && !expanded ? { maxHeight } : undefined}
      >
        {html
          ? <div className="rc-code-html" dangerouslySetInnerHTML={{ __html: html }} />
          : <pre className="rc-code-plain"><code>{code}</code></pre>}
      </div>
      {collapsible ? (
        <button
          type="button"
          className="rc-code-expand"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? <><ChevronUp size={14} />收起</> : <><ChevronDown size={14} />展开全部 {lineCount} 行</>}
        </button>
      ) : null}
    </div>
  );
}
