import { modelQueries } from "./chat-tools/model-query.js";
import type { AppDatabase } from "./db.js";

// Read-only stdio adapter. Never forward tool execution metadata or database rows.
export function modelMcp(db: Pick<AppDatabase, "listChannels">) {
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
      return reply({ protocolVersion: supported.includes(params?.protocolVersion) ? params.protocolVersion : supported[0],
        capabilities: { tools: {} }, serverInfo: { name: "creative-models", version: "1.0.0" } });
    }
    if (method === "ping") return reply({});
    if (method === "tools/list") return reply({ tools: tools.map(({ spec: { function: fn } }) => ({
      name: fn.name, description: fn.name === "model_inspect" ? "按别名查询工作台模型参数和限制" : fn.description,
      inputSchema: fn.parameters, annotations: { readOnlyHint: true, openWorldHint: false },
    })) });
    if (method !== "tools/call") return error(-32601, "Method not found", id);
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
