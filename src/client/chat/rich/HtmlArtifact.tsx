/**
 * HTML 产物。
 *
 * 用 `srcdoc` + `sandbox="allow-scripts"` 在 iframe 里直接渲染：
 * 不走网络、秒开，脚本能跑但拿不到父页面的 DOM、cookie 或 storage。
 *
 * 刻意**不给** `allow-same-origin`：那会让沙箱里的脚本读到本页面，
 * 模型的输出就成了真正可执行代码。`allow-popups` / `allow-top-navigation` 同理不给。
 *
 * ## 高度为什么必须走 postMessage
 *
 * 这正是不给 `allow-same-origin` 的直接代价：iframe 拿到的是**不透明源**，
 * 父页面读 `contentDocument` 拿到的是 null，压根量不到内容高度。
 * 所以自动高度只能反过来做——往 srcdoc 里注入一小段脚本，
 * 由**它自己**把高度 postMessage 回来。父页面只收一个数字，不碰内部 DOM，
 * 沙箱边界一点没破。
 *
 * 注入的脚本只做一件事（量高度 + 上报），不读也不改页面内容。
 */
import { api, isTauriRuntime } from "../../api";
import { useEffect, useMemo, useRef, useState } from "react";

/** 预览区高度上下限：太矮看不出东西，太高会把整条消息顶出屏幕 */
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 640;

/** 注入脚本上报高度用的消息标记；父页面只认这个标记，别的消息一律忽略 */
const HEIGHT_MESSAGE = "rc-html-height";

/**
 * 量高度并上报的注入脚本。
 *
 * 覆盖三种变化：文档解析完、window load（图片/字体到位）、以及之后任意尺寸变化
 * （动画、异步内容）。ResizeObserver 管后者，前两个保证首帧不漏。
 *
 * `parent.postMessage` 的目标源写成 `*`：沙箱里的源是 "null"，
 * 没法指名投递；而消息体只有一个数字，不含任何页面内容。
 */
const HEIGHT_PROBE = `<script>(function(){
  function report(){
    const body = document.body;
    if (!body) return;
    const height = Math.max(body.offsetHeight, body.scrollHeight, body.getBoundingClientRect().bottom);
    parent.postMessage({type:${JSON.stringify(HEIGHT_MESSAGE)},height:height},"*");
  }
  addEventListener("load",report);
  addEventListener("DOMContentLoaded",report);
  if (document.body) new ResizeObserver(report).observe(document.body);
  setTimeout(report,300);
})();</script>`;

function withProbe(html: string): string {
  if (/<\/body\s*>/i.test(html)) return html.replace(/<\/body\s*>/i, `${HEIGHT_PROBE}</body>`);
  return html + HEIGHT_PROBE;
}

export function HtmlArtifact({ text }: { text: string }) {
  const desktop = isTauriRuntime();
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(MIN_HEIGHT);
  const srcDoc = useMemo(() => withProbe(text), [text]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    setHeight(MIN_HEIGHT);

    function onMessage(event: MessageEvent) {
      // 只认「这个 iframe 发来的」且带正确标记的数字，别的消息一律忽略
      if (event.source !== element?.contentWindow) return;
      const data = event.data as { type?: unknown; height?: unknown } | null;
      if (!data || data.type !== HEIGHT_MESSAGE) return;
      if (typeof data.height !== "number" || !Number.isFinite(data.height)) return;
      // +16 留给滚动条余量，免得内容正好贴边出现内层滚动条
      setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, data.height + 16)));
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [text]);

  return (
    <div className="rc-html-stage">
      <iframe
        ref={frame}
        title="HTML 预览"
        sandbox="allow-scripts"
        key={srcDoc}
        src={desktop ? api.assetUrl("/api/artifact-frame") : undefined}
        srcDoc={desktop ? undefined : srcDoc}
        onLoad={desktop ? event => event.currentTarget.contentWindow?.postMessage({ type: "rc-html-content", html: srcDoc }, "*") : undefined}
        style={{ height }}
        className="rc-html-frame"
      />
    </div>
  );
}
