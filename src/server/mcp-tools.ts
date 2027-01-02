import { generationDefaults } from "./agent-settings.js";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { generationSchema, referenceImageMimeTypes } from "../shared/generation-schema.js";
import { videoInputFields } from "../shared/video-modes.js";
import { MIDJOURNEY_VERSIONS } from "../shared/midjourney.js";
import { creativeModel } from "../shared/creative-model.js";
import type { McpPolicy } from "../shared/local-mcp.js";
import { buildCapabilityAliases, resolveGenerationAlias } from "./capabilities.js";
import { assetAbsolutePath, readAssetPreview, detectImageMime } from "./vision.js";
import { deny, ownedAsset, describeAsset, mediaFile, exportAsset, importAsset } from "./mcp-assets.js";
import { type TaskRunner, type ReferenceImageUpload, isTerminalStatus } from "./tasks.js";
import type { AppDatabase } from "./db.js";
import { AppError } from "./app-error.js";
import type { ReferenceMediaUpload } from "./reference-video.js";

const generation = z.object({
  requestId: z.string().trim().min(1).max(128).describe("每次生成使用唯一 ID，网络重试必须沿用原 ID"),
  model: z.string().trim().min(1).max(200).describe("用户指定时传准确别名或唯一模型 ID。未指定时省略，使用默认或唯一模型。").optional(),
  prompt: z.string().max(20000),
  parameters: z.record(z.string(), z.unknown()).optional().describe("model_inspect 的 workbench.parameters，素材只通过 references 传入"),
  references: z.array(z.object({ assetId: z.string().uuid(),
    role: z.enum(["reference_image","first_frame","last_frame","reference_video","reference_audio","mask"]) }).strict()).max(40).optional(),
}).strict();
const descriptions = {
  image: "生成图片、画图、绘画、做海报、插画、产品图、文生图、图生图、修改图片或局部重绘 (generate or edit images)。用户要求实际出图时使用。普通生图只传 prompt 和全新 requestId 即可，无需先查模型。多模型无默认时向用户确认。参考图用 references。",
  video: "生成视频、制作短片、让图片动起来、首尾帧或参考视频生成 (generate video)。",
  music: "创作歌曲、纯音乐、背景音乐、翻唱、混音或音效 (generate music)。",
  speech: "文字转语音、朗读、旁白、配音 (text to speech)。",
};
const task = z.object({ taskId: z.string().uuid() }).strict();
const asset = z.object({ assetId: z.string().uuid() }).strict();
const search = z.object({ query: z.string().max(150).optional(), offset: z.number().int().min(0).max(100000).optional() }).strict();
const kinds = ["image","video","music","speech"] as const;
type Kind = typeof kinds[number];
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const submitting = new WeakMap<AppDatabase, Set<string>>();

export function creationTools(db: AppDatabase, runner: TaskRunner, policy: McpPolicy, scope: string, valid: () => boolean) {
  const pending = submitting.get(db) ?? new Set<string>();
  submitting.set(db, pending);
  const result = (id: string) => {
    const row = db.getTaskRow(id);
    if (!row || row.agentOperationId !== scope) deny("任务不存在或已删除，请核对记录，不要自动重新生成");
    return { taskId: id, model: row.model, status: row.status, progress: row.progress, createdAt: row.createdAt,
      errorCode: row.errorCode, assets: db.listAssets(id).map(a => describeAsset(db, a)) };
  };
  const get = (id: string) => ownedAsset(db, id, scope, policy);
  async function generate(kind: Kind, args: z.infer<typeof generation>) {
    const key = scope + ":" + hash(args.requestId);
    const fingerprint = hash(JSON.stringify([kind,args], (_key,v) =>
      v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)) : v));
    const saved = db.getSetting(key);
    if (pending.has(key)) deny("提交处理中，请稍后沿用同一个 requestId 查询");
    if (saved) {
      const [id, signature] = saved.split(":");
      if (signature !== fingerprint) deny("requestId 已被其他参数使用");
      return result(id!);
    }
    if (pending.size + db.mcpTaskIds(scope, true).length >= policy.concurrency) deny("已达到 MCP 并发上限，请稍后再试");
    pending.add(key);
    try {
      const aliases = buildCapabilityAliases(db.listChannels().filter(c => c.enabled));
      const candidates = aliases.filter(a => (a.adapterType === "suno-music" ? "music" : a.adapterType === "gemini-tts" ? "speech" : a.kind) === kind);
      const preferred = generationDefaults(db)[kind];
      const alias = resolveGenerationAlias(candidates, args.model, kind === "music" || kind === "speech" ? "audio" : kind, preferred, true);
      if (!alias) deny("无法确定模型，尚未提交。请用 model_search 核对并向用户确认，禁止自动换模型。候选别名：" +
        candidates.slice(0, 12).map(a => a.alias + " (" + a.model + ")").join("、"));
      const channel = db.getChannel(alias.channelId)!;
      const adapter = channel.adapterType;
      const caps = creativeModel(adapter, alias.model, Boolean(channel.uploadEndpoint?.trim()));
      const allowed = "parameters" in caps ? caps.parameters : undefined;
      for (const field of Object.keys(args.parameters ?? {})) {
        if (!allowed || !Object.hasOwn(allowed, field) || /^(prompt|rawParameters|reference.*|maskImage|.*VideoMedia)$/.test(field))
          deny("不支持的参数 " + field + "，请用 model_inspect 查询");
      }
      const input: Record<string, unknown> = { ...args.parameters, channelId: alias.channelId, model: alias.model, prompt: args.prompt };
      if (input.midjourneyVersion !== undefined && (adapter !== "midjourney" ||
        !MIDJOURNEY_VERSIONS.some(version => version === input.midjourneyVersion))) deny("不支持的 Midjourney 版本");
      if (input.count !== undefined && input.count !== 1) deny("每次调用仅允许单次生成");
      const images: ReferenceImageUpload[] = [], videos: ReferenceMediaUpload[] = [], audios: ReferenceMediaUpload[] = [];
      let mask: { bytes: Buffer; mimeType: "image/png"; fileName: string } | undefined;
      const fields = videoInputFields(adapter);
      const media = [];
      let bytes = 0;
      for (const {assetId, role} of args.references ?? []) {
        if (kind !== "image" && kind !== "video") deny("此工具不接受文件引用，请检查模型参数");
        const a = get(assetId);
        bytes += a.byteSize;
        if (bytes > 300 * 1024 ** 2) deny("参考素材合计超过 300 MiB");
        const file = await mediaFile(assetAbsolutePath(db,a) ?? deny("素材路径无效"), a.mimeType);
        if (role === "reference_video" || role === "reference_audio") {
          const video = role === "reference_video";
          if (kind !== "video" || !a.mimeType.startsWith(video ? "video/" : "audio/")) deny("素材类型与角色不符");
          if (video) videos.push(file);
          else if (adapter === "minimax-video" || adapter === "wan-video")
            media.push({ type: adapter === "wan-video" ? role : "audio", url: "data:" + a.mimeType + ";base64," + file.buffer.toString("base64") });
          else audios.push(file);
        } else if (role === "mask") {
          if (mask || !allowed?.maskImage || a.mimeType !== "image/png") deny("此模型不支持该蒙版");
          mask = { bytes: file.buffer, mimeType: "image/png", fileName: a.fileName };
        } else if (fields) {
          if (!a.mimeType.startsWith("image/")) deny("首尾帧或参考图需要图片");
          const url = "data:" + a.mimeType + ";base64," + file.buffer.toString("base64");
          media.push(adapter === "seedance-video" ? { type: "image_url", role, url } : { type: role, url });
        } else {
          if ((role !== "reference_image" && !(kind === "video" && role === "first_frame" && !images.length)) || !allowed?.referenceImages) deny("请确认参考图角色与模型能力");
          images.push({ bytes: file.buffer, mimeType: z.enum(referenceImageMimeTypes).parse(a.mimeType), fileName: a.fileName });
        }
      }
      if (fields && media.length) input[fields.media] = media;
      const parsed = generationSchema.strict().parse(input);
      if (!valid() || db.getChannel(channel.id)?.updatedAt !== channel.updatedAt) deny("配置已变更，请重新检查授权");
      const id = randomUUID();
      // 先持久化占位。意外退出后宁可提示核对，也不重复提交付费任务。
      db.setSetting(key, id + ":" + fingerprint);
      try {
        await runner.create({ ...parsed, referenceVideoUploads: videos, referenceAudioUploads: audios,
          ...(videos.length && { referenceVideoUploadChannelVersion: channel.updatedAt }) }, images, mask, "public", undefined, scope, id);
      } catch (error) {
        if (!db.getTaskRow(id)) db.setSetting(key, "");
        throw error;
      }
      return result(id);
    } finally { pending.delete(key); }
  }

  const tools = new Map<string, { spec: object; run: (args: unknown) => Promise<unknown> }>();
  function add<T extends z.ZodObject>(name: string, description: string, schema: T, call: (args: z.output<T>) => unknown) {
    tools.set(name, { spec: { name, description, inputSchema: z.toJSONSchema(schema, {io:"input"}) },
      run: async args => call(schema.parse(args)) });
  }
  for (const kind of kinds) if (policy[kind]) add("generate_" + kind,
    descriptions[kind] + " 特殊参数查 model_inspect。提交可能扣费，返回 taskId 后用 task_wait 等待，超时禁止换 ID 重发。",
    generation, args => generate(kind,args));
  add("task_get", "读取本连接的任务状态、结果路径和素材 ID", task, a => result(a.taskId));
  add("task_list", "列出本连接最近 100 项任务和导入记录", z.object({}).strict(), () => db.mcpTaskIds(scope).map(result));
  add("task_wait", "最多等待 25 秒，未完成可继续等待，不会重复提交", task.extend({ seconds: z.number().int().min(1).max(25).optional() }), async a => {
    const state = result(a.taskId);
    if (isTerminalStatus(state.status)) return state;
    try {
      await runner.waitFor(a.taskId, { timeoutMs: (a.seconds ?? 15) * 1000 });
    } catch (error) {
      if (!(error instanceof AppError && error.code === "TASK_WAIT_TIMEOUT")) throw error;
    }
    if (!valid()) deny("授权已变更");
    return result(a.taskId);
  });
  add("task_cancel", "取消本连接任务，无法保证上游停止计费", task, a => {
    result(a.taskId);
    runner.cancel(a.taskId);
    return result(a.taskId);
  });
  add("asset_get", "读取素材路径和元数据，图片附带预览", asset, a => describeAsset(db, get(a.assetId)));
  add("asset_search", "搜索可访问素材。公共库按任务分页，每页 30 项，未授权时仅查询本连接最近 100 项", search, a => {
    const offset = a.offset ?? 0, query = a.query ?? "";
    const ids = policy.library ? db.listLibraryTaskViews({limit:30, offset, query, kind:"all", mode:"assets"}).map(t=>t.id)
      : db.mcpTaskIds(scope).filter(id => db.getTaskRow(id)?.prompt.includes(query)).slice(offset, offset+30);
    return ids.flatMap(id => db.getTaskRow(id)?.libraryScope === "public" ? db.listAssets(id).map(row => describeAsset(db, get(row.id))) : []);
  });
  if (policy.files) {
    add("asset_import", "传入授权根目录内相对路径，复制到公共素材库", z.object({ path: z.string().min(1).max(4096) }).strict(), async a=>{
      const imported = await importAsset(db,policy,scope,a.path);
      runner.announceMcpImport(get(imported.assetId).taskId);
      return imported;
    });
    add("asset_export", "以素材 ID 为文件名导出到授权目录，不覆盖文件", asset, a=>exportAsset(db,policy,get(a.assetId)));
  }
  return {
    specs: [...tools.values()].map(t=>t.spec),
    async call(name: string, args: unknown) {
      const tool = tools.get(name);
      if (!tool) return null;
      try {
        const data = await tool.run(args);
        const content: object[] = [{type:"text", text:JSON.stringify(data)}];
        if (name === "asset_get") {
          const a = get(asset.parse(args).assetId);
          if (a.mimeType.startsWith("image/")) {
            const preview = await readAssetPreview(db,a).catch(()=>null);
            if (preview) content.push({type:"image", mimeType:detectImageMime(preview) ?? "image/jpeg", data:preview.toString("base64")});
          }
        }
        return { content };
      } catch (e) {
        const text = e instanceof AppError ? e.message : e instanceof z.ZodError ? "参数错误：" + e.issues.map(i=>i.path.join(".")).join(", ") : "操作失败，请检查授权目录、文件和任务记录";
        return { isError:true, content:[{type:"text",text}] };
      }
    },
  };
}
