/**
 * 语法高亮引擎（Shiki）。
 *
 * 三个约束决定了这里的写法：
 *
 * 1. **不能拖慢首屏。** Shiki 的语言包很大，所以高亮器本身懒加载，
 *    语言按需 `loadLanguage`，而且只在真正遇到某种语言时才拉。
 * 2. **主题切换不能重新高亮。** 用 `themes: { light, dark }` + `defaultColor: false`
 *    让 Shiki 输出 `--shiki-light` / `--shiki-dark` 两套 CSS 变量，
 *    深浅色交给 CSS 决定，切主题时 React 一次都不用重渲染。
 * 3. **流式输出期间不高亮。** 草稿每个 token 都在变，逐帧高亮既浪费又闪烁；
 *    由调用方决定何时请求（`streaming` 时不调）。
 *
 * 配色没有直接用 GitHub 主题的底色：容器底色、边框、圆角都由 rich-content.css
 * 按项目现有 Token 决定，这里只取它的**前景**语法色，避免和黑白骨架打架。
 */
import type { Highlighter } from "shiki";

/** 与项目 Token 对齐的两套语法色：浅色用 github-light，深色用 github-dark */
const THEMES = { light: "github-light", dark: "github-dark" } as const;

/**
 * 常见语言的别名归一。
 *
 * 模型写 ```js / ```javascript / ```jsx 指的是同一件事，
 * 不归一的话每种写法都要单独 loadLanguage 一次。
 */
const LANGUAGE_ALIASES: Record<string, string> = {
  js: "javascript", jsx: "jsx", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "tsx", mts: "typescript",
  py: "python", py3: "python", rb: "ruby", rs: "rust", go: "go", golang: "go",
  sh: "shell", bash: "shell", zsh: "shell", console: "shell", shell: "shell",
  yml: "yaml", yaml: "yaml", md: "markdown", markdown: "markdown",
  htm: "html", html: "html", vue: "vue", svelte: "svelte",
  cpp: "cpp", "c++": "cpp", csharp: "csharp", "c#": "csharp", cs: "csharp",
  objc: "objective-c", kt: "kotlin", ps1: "powershell", ps: "powershell",
  jsonc: "json", json5: "json", sql: "sql", xml: "xml",
  // svg 不归一到 xml：渲染分发要靠 "svg" 这个名字认出可预览内容，
  // 高亮时再由 Shiki 把 svg 当 xml 语法处理（见 normalizeHighlightLanguage）。
  dockerfile: "docker", docker: "docker", graphql: "graphql", gql: "graphql",
  diff: "diff", patch: "diff", ini: "ini", toml: "toml", csv: "csv",
};

/** 高亮失败或语言不认识时，Shiki 用这个当兜底（纯文本，等价于不高亮） */
export const PLAIN_LANGUAGE = "text";

let highlighterPromise: Promise<Highlighter> | null = null;
const loadedLanguages = new Set<string>(["text", "plaintext", "txt"]);
/** 高亮结果缓存：同一段代码 + 同一种语言只算一次 */
const htmlCache = new Map<string, string>();

function highlighter(): Promise<Highlighter> {
  // 单例：Shiki 的初始化要建正则引擎，反复建会明显卡顿
  highlighterPromise ??= import("shiki")
    .then(({ createHighlighter, createJavaScriptRegexEngine }) => createHighlighter({ engine: createJavaScriptRegexEngine(), themes: [THEMES.light, THEMES.dark], langs: [] }))
    .catch((error) => {
      highlighterPromise = null; // 失败就允许下次重试，别把错误永久缓存住
      throw error;
    });
  return highlighterPromise;
}

/** 归一语言名：去空白、转小写、查别名表 */
export function normalizeLanguage(language: string | undefined | null): string {
  const raw = (language ?? "").trim().toLowerCase();
  if (!raw) return PLAIN_LANGUAGE;
  return LANGUAGE_ALIASES[raw] ?? raw;
}

/**
 * 高亮用的语言名。
 *
 * 分发层要保留 `svg` / `mermaid` 这类名字才能认出可预览内容，
 * 但 Shiki 的语法里没有 `svg`（它按 XML 解析），所以高亮时再映射一次。
 */
function highlightLanguage(language: string): string {
  const normalized = normalizeLanguage(language);
  if (normalized === "svg") return "xml";
  return normalized;
}

/**
 * 判断内容本身是不是某种可渲染类型。
 *
 * 模型经常不写语言标记（直接 ``` 后面跟内容），所以除了看语言标记，
 * 还要看内容特征——否则一段完整的 SVG 会被当成普通代码，用户得自己点开看。
 */
export function sniffLanguage(text: string): string {
  const head = text.trimStart();
  if (/^<svg[\s>]/i.test(head)) return "svg";
  if (/^<!doctype\s+html/i.test(head) || /^<html[\s>]/i.test(head)) return "html";
  if (/^(graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|flowchart|journey|mindmap|timeline|gitGraph|quadrantChart|requirementDiagram|C4Context)\b/.test(head)) return "mermaid";
  if ((head.startsWith("{") || head.startsWith("[")) && endsBalanced(head)) return "json";
  if (looksLikeCsv(text)) return "csv";
  return PLAIN_LANGUAGE;
}

/** JSON 必须括号配平才算——流式输出到一半的 `{ "a": ` 不能当 JSON 渲染 */
function endsBalanced(text: string): boolean {
  try { JSON.parse(text); return true; } catch { return false; }
}

/** CSV 判据：前几行每行的逗号数一致，且至少有两行 */
function looksLikeCsv(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return false;
  const commas = lines.slice(0, 5).map((line) => (line.match(/,/g) ?? []).length);
  return commas[0]! > 0 && commas.every((count) => count === commas[0]);
}

/**
 * 把代码高亮成 HTML。
 *
 * 返回的是**已转义**的 HTML 片段，只能用 `dangerouslySetInnerHTML` 注入——
 * Shiki 自己负责转义，源码里的 `<script>` 不会变成真标签。
 */
export async function highlight(code: string, language: string): Promise<string> {
  const lang = highlightLanguage(language);
  const key = `${lang}\u0000${code}`;
  const cached = htmlCache.get(key);
  if (cached !== undefined) return cached;

  try {
    const instance = await highlighter();
    if (!loadedLanguages.has(lang)) {
      try {
        await instance.loadLanguage(lang as never);
        loadedLanguages.add(lang);
      } catch {
        // 语言包不存在（模型瞎写的语言名）：退回纯文本，不要让整块渲染失败
        loadedLanguages.add(lang);
        return remember(key, plainHtml(code));
      }
    }
    return remember(key, instance.codeToHtml(code, {
      lang,
      themes: { light: THEMES.light, dark: THEMES.dark },
      defaultColor: false,
    }));
  } catch {
    // 高亮器整体起不来（离线、chunk 加载失败）：仍然要能看代码
    return plainHtml(code);
  }
}

function remember(key: string, html: string): string {
  // 流式场景下 key 会不断变化，不设上限会把内存吃光
  if (htmlCache.size > 200) htmlCache.clear();
  htmlCache.set(key, html);
  return html;
}

/** 兜底：手动转义后包一层 `<span class="line">`，让行号和换行样式仍然生效 */
function plainHtml(code: string): string {
  const escaped = code
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const lines = escaped.split("\n").map((line) => `<span class="line">${line || " "}</span>`).join("");
  return `<pre class="shiki"><code>${lines}</code></pre>`;
}
