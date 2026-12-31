import { modelQueries } from "./chat-tools/model-query.js";
import type { AppDatabase } from "./db.js";

// Both transports share discovery. Only the authenticated local service supplies execution tools.
export function modelMcp(db: Pick<AppDatabase, "listChannels">, extra?: ReturnType<typeof import("./mcp-tools.js").creationTools>) {
  const tools = modelQueries(db);
  return async (line: string) => {
    let request;
    const error = (code: number, message: string, id: unknown = null) => ({ jsonrpc: "2.0", id, error: { code, message } });
    try { request = JSON.parse(line); } catch { return error(-32700, "Parse error"); }
    if (request?.jsonrpc !== "2.0" || typeof request.method !== "string") return error(-32600, "Invalid request");
    const { id, method, params } = request;
    if (id === undefined) return;
    if (typeof id !== "number" && typeof id !== "string") return error(-32600, "Invalid id");
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id, result });
    if (method === "initialize") {
      const supported = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
      const canDraw = extra?.specs.some(tool => "name" in tool && tool.name === "generate_image");
      return reply({ ...(canDraw && {instructions: "本机多模态创作服务。用户要求实际画图、生图、制作海报或编辑图片时可直接调用 generate_image。指定模型必须传 model，不可用时先询问，禁止换模型。未指定时普通文生图传 prompt 和唯一 requestId 即可。仅讨论方案或编写提示词时不要提交。任务可能扣费，以 task_wait 等待已有任务。"}),
        protocolVersion: supported.includes(params?.protocolVersion) ? params.protocolVersion : supported[0],
        capabilities: { tools: {} }, serverInfo: { name: extra ? "local-creation" : "creative-models", version: "1.0.0" } });
    }
    if (method === "ping") return reply({});
    if (method === "tools/list") return reply({ tools: [...tools.map(({ spec: { function: fn } }) => ({
      name: fn.name, description: fn.name === "model_inspect" ? "按别名查询工作台模型参数和限制" : fn.description,
      inputSchema: fn.parameters, annotations: { readOnlyHint: true, openWorldHint: false },
    })), ...(extra?.specs ?? [])] });
    if (method !== "tools/call") return error(-32601, "Method not found", id);
    const custom = await extra?.call(params?.name, params?.arguments ?? {});
    if (custom) return reply(custom);
    const tool = tools.find(item => item.spec.function.name === params?.name);
    if (!tool) return error(-32602, "Unknown tool", id);
    try {
      const result = await tool.run(JSON.stringify(params.arguments ?? {}));
      return reply({ content: [{ type: "text", text: result.agentContext ?? result.summary }], isError: !result.ok });
    } catch {
      return error(-32603, "无法读取模型配置", id);
    }
  };
}
