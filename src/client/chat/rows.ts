import { createElement, type ReactNode } from "react";
/**
 * 消息行折叠（AGENT_PLAN.md §17）。
 *
 * 一次工具调用在库里是**两行**：assistant 的计划行（带 toolName/toolArgs）加 tool 的结果行。
 * 库这么存是为了回放给大脑时保持 role 语义——模型必须看见自己「请求过什么、拿到了什么」；
 * 但用户看到的应该是**一张卡**，所以在这里折回去。
 *
 * 单独成模块（而不是留在 ChatView.tsx 里）有两个理由：折叠规则本身值得单测，
 * 以及 ChatView 还要 export 组件，混着 export 纯函数会让 dev 的 Fast Refresh 失效。
 */
import type { ChatMessage, ConfirmPreview } from "../../shared/agent-types";

export type Row =
  | { kind: "user"; message: ChatMessage }
  | { kind: "assistant"; message: ChatMessage }
  | { kind: "note"; message: ChatMessage }
  | { kind: "confirm"; message: ChatMessage; preview: ConfirmPreview }
  | { kind: "tool"; message: ChatMessage; result: ChatMessage | null };

/**
 * 把持久化的行折成能渲染的行。
 *
 * 只跟「紧邻的下一条」配对：同一轮里两次 `generate_image` 也能各自配对（顺序由服务端保证）。
 * 已经被折走的结果行不再单独渲染；反过来，万一配对缺失（数据异常、工具行被单独写进来），
 * 工具行自己也要能显示出来，否则用户会觉得「它调了工具但什么都没发生」。
 */
export function buildRows(messages: ChatMessage[]): Row[] {
  const rows: Row[] = [];
  const folded = new Set<string>();
  const linked = new Map<string, ChatMessage>();
  for (const message of messages) {
    const operationId = message.toolResult?.data?.agentOperationId;
    if (message.role === "tool" && typeof operationId === "string" && operationId !== message.id) linked.set(operationId, message);
  }
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (!message) continue;
    if (message.role === "user") {
      if (message.assetLink) continue;
      // 图片上传会落一条内部记录供会话素材和模型上下文引用；实际发言会携带 assetRefs。
      // 隐藏这条上传提示，避免和随后发送的图文气泡重复显示。
      if (message.assetId && message.content?.startsWith("上传了图片 ") && !message.assetRefs?.length && !message.documents?.length) continue;
      rows.push({ kind: "user", message });
      continue;
    }
    if (message.role === "system") { rows.push({ kind: "note", message }); continue; }
    if (message.role === "tool") {
      // 已经被上一张卡折走；没被折走就自己和自己配对，好歹显示出来
      if (!folded.has(message.id)) rows.push({ kind: "tool", message, result: message });
      continue;
    }
    if (message.confirm) { rows.push({ kind: "confirm", message, preview: message.confirm }); continue; }
    if (message.toolName) {
      const next = messages[index + 1];
      const explicit = linked.get(message.id);
      const paired = explicit ?? (next && next.role === "tool" && !folded.has(next.id) && !next.toolResult?.data?.agentOperationId ? next : null);
      if (paired) folded.add(paired.id);
      rows.push({ kind: "tool", message, result: paired });
      continue;
    }
    rows.push({ kind: "assistant", message });
  }
  return rows;
}

export function groupSteps(rows: Row[], render: (row: Row) => ReactNode): ReactNode[] {
  const output: ReactNode[] = [];
  let steps: Row[] = [];
  function flush() {
    if (steps.length < 2) output.push(...steps.map(render));
    else {
      const last = steps.at(-1)!;
      const seconds = Math.round((Date.parse((last.kind === "tool" && last.result || last.message).createdAt) - Date.parse(steps[0]!.message.createdAt))/1000);
      output.push(createElement("details", { className: "chat-steps", key: steps[0]!.message.id },
        createElement("summary", null, "已完成 " + steps.length + " 个步骤" + (seconds > 0 ? " · 用时 " + seconds + " 秒" : "")),
        steps.map(render)));
    }
    steps = [];
  }
  for (const row of rows) {
    if (row.kind === "tool" && row.result?.status === "ok" && row.result.toolResult?.ok &&
        !row.result.assetId && !row.result.taskId && !row.result.toolResult.assetId &&
        !row.result.toolResult.assetIds?.length && !row.result.toolResult.async &&
        /^(capability_search|model_search|model_inspect|view_images|workspace_list|workspace_read|doc_read|doc_list|web_search|web_read|plan_update)$/.test(row.message.toolName ?? "")) {
      steps.push(row);
    } else { flush(); output.push(render(row)); }
  }
  flush();
  return output;
}
