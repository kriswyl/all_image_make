import { z } from "zod";
import { modelKey, modelNames, strictModelMatch } from "../../shared/model-alias.js";
import { creativeModel } from "../../shared/creative-model.js";
import { buildCapabilityAliases } from "../capabilities.js";
import type { AppDatabase } from "../db.js";
import type { ChatTool, ChatToolRegistry } from "./registry.js";

export function modelQueries(db: Pick<AppDatabase, "listChannels">, registry?: ChatToolRegistry): ChatTool[] {
  return (["model_search", "model_inspect"] as const).map(name => {
    const inspect = name === "model_inspect";
    const schema = z.object({ query: inspect ? z.string().trim().min(1).max(200) : z.string().trim().max(200).optional(),
      ...(!inspect && { offset: z.number().int().nonnegative().optional().describe("从第几条开始，默认 0，每页最多 40 条") }),
    }).strict();
    return {
      displayName: name, group: "models",
      spec: { type: "function", function: { name, parameters: z.toJSONSchema(schema),
        description: inspect ? "用准确别名查看模型的工作台能力与当前可调用工具参数，并开启对应生成工具。以工具可接受的字段为准。" : "按模型名、别名、图片、视频、音乐或语音查询已配置模型。无需生成。" } },
      async run(raw: string) {
        const parsed = schema.safeParse((() => { try { return JSON.parse(raw); } catch { return null; } })());
        if (!parsed.success) return { ok: false, summary: "请提供正确的查询内容" };
        const q = parsed.data.query?.toLowerCase() ?? "";
        const aliases = buildCapabilityAliases(db.listChannels().filter(channel => channel.enabled));
        const label = (a: typeof aliases[number]) => a.kind === "video" ? "视频" : a.kind === "image" ? "图片" : a.adapterType === "gemini-tts" ? "语音" : "音乐";
        if (!inspect) {
          const found = aliases.filter(a => [a.alias,a.model,a.kind,label(a),a.traits].join(" ").toLowerCase().includes(q) || modelNames(a).some(v => modelKey(v).includes(modelKey(q))));
          const offset = typeof parsed.data.offset === "number" ? parsed.data.offset : 0;
          const next = offset + 40 < found.length ? "，下一页 offset=" + (offset + 40) : "";
          return { ok: true, summary: "找到 " + found.length + " 个模型" + next, agentContext: JSON.stringify(found.slice(offset, offset + 40).map(a => ({
            alias: a.alias, model: a.model, type: label(a), traits: a.traits,
          }))) };
        }
        const item = strictModelMatch(aliases, q);
        if (!item) return { ok: false, summary: "未找到唯一模型，请先用 model_search 查找准确别名" };
        const names = item.kind === "image" ? ["generate_image", "edit_image"] : item.kind === "video" ? ["generate_video"]
          : [item.adapterType === "gemini-tts" ? "generate_speech" : "generate_music"];
        const activate = names.filter(tool => registry?.get(tool));
        return { ok: true, summary: "已读取 " + item.model + " 的参数", data: { activate },
          agentContext: JSON.stringify({ alias: item.alias, model: item.model, traits: item.traits,
            workbench: creativeModel(item.adapterType, item.model, item.localVideoUploadConfigured),
            ...(registry && { chat: activate.map(tool => registry.get(tool)!.spec.function) }) }) };
      },
    };
  });
}
