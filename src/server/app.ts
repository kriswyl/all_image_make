import { registerMcp, MCP_KEY } from "./local-mcp.js";
import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { getWpsPreviewJobs } from "./wps-preview.js";
import { z } from "zod";
import { APP_VERSION } from "../shared/app-config.js";
import { brandedWpsFiles, renderWpsBrand } from "../shared/brand-markup.js";
import { MAX_IMAGE_GENERATION_REFERENCES } from "../shared/image-reference-limits.js";
import { AppDatabase } from "./db.js";
import { KeyStore } from "./key-store.js";
import { TAVILY_KEY_ID } from "./web-settings.js";
import { TaskRunner, normalizeError } from "./tasks.js";
import { warmLargePreview } from "./vision.js";
import { AgentService } from "./agent.js";
import { publicChannel } from "./routes/channel-config.js";
import { ok, fail, routeParam } from "./routes/http.js";
import { registerCanvasRoutes } from "./routes/canvas.js";
import { registerChannelRoutes } from "./routes/channels.js";
import { registerGenerationRoutes } from "./routes/generations.js";
import { registerSkillRoutes } from "./routes/skills.js";
import { registerLocalWorkspaceRoutes } from "./routes/local-workspaces.js";
import { registerProjectRoutes } from "./routes/projects.js";
import { registerConversationRoutes, registerConversationEvents } from "./routes/conversations.js";
import { MAX_CHAT_MEDIA_FILES, MAX_CHAT_MEDIA_MB } from "../shared/chat-media.js";
import { registerDocumentRoutes } from "./routes/documents.js";
import { registerAssetRoutes } from "./routes/assets.js";

export interface AppContext {
  db: AppDatabase;
  sessionKeys: KeyStore;
  runner: TaskRunner;
  agent: AgentService;
}

/**
 * 把 multer 的上传错误翻成给人看的 400/413。
 *
 * 单独抽出来是为了能单测：`LIMIT_FIELD_VALUE`（某个表单字段超长）以前没有分支，
 * 会落到最后的兜底文案「参考图最多上传 8 张」——明明是「提交内容太大」，
 * 却把人往「图太多」上带。
 */
export function multerErrorResponse(error: multer.MulterError, reqPath: string): { status: number; code: string; message: string } {
  if (/^\/api\/conversations\/[^/]+\/media\/?$/.test(reqPath)) {
    const message = error.code === "LIMIT_FILE_SIZE" ? `单个音视频文件不能超过 ${MAX_CHAT_MEDIA_MB} MB` : `一次最多上传 ${MAX_CHAT_MEDIA_FILES} 个音视频文件`;
    return { status: 400, code: "CHAT_MEDIA_UPLOAD_LIMIT", message };
  }
  // 表单字段（如 reference-media 的 payload）超长：里面装的是 base64 内联素材
  if (error.code === "LIMIT_FIELD_VALUE") {
    return { status: 413, code: "PAYLOAD_TOO_LARGE", message: "提交内容过大：参考素材（图片 / 视频 / 音频）太多或单张太大，请精简后重试" };
  }
  if (error.code === "LIMIT_FIELD_KEY") {
    return { status: 400, code: "INVALID_INPUT", message: "表单字段名过长" };
  }
  // .fields() 之后 field 会告诉我们是哪一路文件超限，别把蒙版的错误说成「参考图最多 8 张」
  if (error.code === "LIMIT_FILE_SIZE") {
    if (/\/api\/conversations\/[^/]+\/(?:documents\/upload|mind-documents)$/.test(reqPath)) {
      return { status: 400, code: "DOCUMENT_TOO_LARGE", message: "文档不能超过 10 MB" };
    }
    const message = /^\/api\/boards\/[^/]+\/assets$/.test(reqPath) || reqPath === "/api/uploads/reference-video" || reqPath === "/api/generations/reference-video" || reqPath === "/api/generations/reference-media" ? "素材文件不能超过 100 MB" : error.field === "mask" ? "蒙版不能超过 20 MB" : "单张参考图不能超过 20 MB";
    return { status: 400, code: "INVALID_REFERENCE_IMAGES", message };
  }
  if (error.code === "LIMIT_UNEXPECTED_FILE" && error.field === "mask") {
    return { status: 400, code: "INVALID_MASK", message: "蒙版最多上传 1 张" };
  }
  if (error.code === "LIMIT_FILE_COUNT") {
    return { status: 400, code: "INVALID_REFERENCE_IMAGES", message: "上传的图片数量超出限制" };
  }
  if (error.code === "LIMIT_UNEXPECTED_FILE" && (error.field === "referenceImages" || error.field === "images")) {
    return { status: 400, code: "INVALID_REFERENCE_IMAGES", message: `上传入口最多接收 ${MAX_IMAGE_GENERATION_REFERENCES} 张参考图` };
  }
  return { status: 400, code: "INVALID_REFERENCE_IMAGES", message: "参考图上传参数无效" };
}

export function createApp(options: { dataDir?: string } = {}) {
  const app = express();
  const db = new AppDatabase(options.dataDir);
  const wpsPreviews = getWpsPreviewJobs(db);
  const sessionKeys = new KeyStore(db.dataDir);
  try { sessionKeys.retainOnly([MCP_KEY, TAVILY_KEY_ID, ...db.listChannels().map((channel) => channel.id)]); } catch { console.warn("启动时清理旧渠道密钥失败，保留原文件"); }
  const runner = new TaskRunner(db, sessionKeys, async (id, file) => {
    const asset = db.getAsset(id);
    if (asset) await warmLargePreview(db, asset, file);
  });
  const agent = new AgentService(db, runner, sessionKeys);
  const context: AppContext = { db, sessionKeys, runner, agent };

  app.disable("x-powered-by");
  const registerMcpSettings = registerMcp(app, context);
  app.use("/api/conversations/:id/video-overview/:requestId", express.json({ limit: "2mb" }));
  // 万相支持 10 张参考图，每张 20MB，base64 后 * 4/3 ≈ 266MB；留 300MB 余量
  app.use(express.json({ limit: "300mb" }));
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const wpsCapabilityRead = /^\/api\/wps-preview\/[0-9a-f-]{36}\/(?:claim|diagnostics|pages\/\d+)$/.test(req.path)
      && origin && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin);
    const devOrigin = process.env.CHATCANVAS_DEV_PORT === "5174" ? "http://127.0.0.1:5174" : "http://127.0.0.1:5173";
    if (origin === "http://tauri.localhost" || origin === "tauri://localhost" || origin === devOrigin || wpsCapabilityRead) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    }
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
  });
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    // 素材是按任务 id + 序号命名的不可变文件，允许缓存：同一段视频会被播放器、
    // 模糊底图、缩略图反复取用，no-store 会让它们各下一次
    if (req.path.startsWith("/api/") && !req.path.startsWith("/api/assets/")) res.setHeader("Cache-Control", "no-store");
    next();
  });

  registerMcpSettings();
  app.get("/api/health", (_req, res) => res.json(ok({ status: "ok", version: APP_VERSION })));

  // WPS loads its add-in over loopback even in a packaged Tauri build, where the UI is embedded.
  const bundledWpsAddon = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../wps-addon");
  const wpsAddonDir = fs.existsSync(bundledWpsAddon) ? bundledWpsAddon : path.resolve("src/client/public/wps-addon");
  for (const file of brandedWpsFiles) {
    app.get(`/wps-addon/${file}`, async (_req, res) => {
      const template = await fs.promises.readFile(path.join(wpsAddonDir, file), "utf8");
      res.type(path.extname(file)).send(renderWpsBrand(template, file));
    });
  }
  app.get("/wps-addon/wpsjsrpcsdk.js", (_req, res) => {
    const bundled = path.join(wpsAddonDir, "wpsjsrpcsdk.js");
    const sdk = fs.existsSync(bundled) ? bundled : createRequire(import.meta.url).resolve("wpsjs-rpc-sdk-new");
    res.type("application/javascript").sendFile(sdk);
  });
  app.use("/wps-addon", express.static(wpsAddonDir, { index: false, fallthrough: false }));

  // Tauri 的 srcdoc 会继承主窗口 CSP。只提供固定隔离页，生成内容在窗口间传递，不交给后端。
  app.get("/api/artifact-frame", (_req, res) => {
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; frame-src 'self' about:; base-uri 'none'; form-action 'none'; sandbox allow-scripts");
    res.type("html").send(`<!doctype html><style>body{margin:0}iframe{display:block;border:0;width:100%;height:100vh}</style>
      <iframe sandbox="allow-scripts" title="HTML"></iframe><script>
      const frame = document.querySelector('iframe');
      addEventListener('message', event => {
        const data = event.data;
        if (event.source === parent && data?.type === 'rc-html-content' && typeof data.html === 'string') {
          frame.srcdoc = data.html;
        } else if (event.source === frame.contentWindow && data?.type === 'rc-html-height' && Number.isFinite(data.height)) {
          parent.postMessage({type:'rc-html-height', height:data.height}, '*');
        }
      });
      </script>`);
  });

  app.get("/api/bootstrap", (_req, res) => {
    res.json(ok({
      channels: db.listChannels().map((channel) => publicChannel(channel, sessionKeys)),
      tasks: db.listTaskViews(40),
      service: { version: APP_VERSION, dataPath: db.filePath, assetsPath: db.assetsDir, defaultAssetsPath: db.defaultAssetsDir },
    }));
  });

  registerCanvasRoutes(app, db, runner, sessionKeys);

  /**
   * 无限画布线程也复用 conversations 表，但它没有分镜、脚本文档和参考图组。
   * 这些对话专属子路由要明确拒绝，避免从外部调接口把两类数据串在一起。
   */
  const chatThreadOnly = (req: Request, res: Response, next: NextFunction) => {
    const id = routeParam(req.params.id);
    const conversation = id ? db.getConversation(id) : null;
    if (!conversation) return res.status(404).json(fail("CONVERSATION_NOT_FOUND", "会话不存在"));
    if (conversation.kind !== "chat") {
      return res.status(400).json(fail("CONVERSATION_NOT_CHAT", "这个操作只支持普通对话", crypto.randomUUID()));
    }
    next();
  };
  app.use("/api/conversations/:id/documents", chatThreadOnly);
  app.use("/api/conversations/:id/mind-documents", chatThreadOnly);
  app.use("/api/conversations/:id/uploads", chatThreadOnly);
  app.use("/api/conversations/:id/assets", chatThreadOnly);

  registerChannelRoutes(app, db, sessionKeys);

  registerGenerationRoutes(app, db, runner, sessionKeys, agent);
  registerSkillRoutes(app, db, runner, sessionKeys);
  registerLocalWorkspaceRoutes(app, db, (id) => agent.isRunning(id));

  registerProjectRoutes(app, db);
  registerConversationRoutes(app, db, agent, sessionKeys, chatThreadOnly);

  registerDocumentRoutes(app, db, agent, wpsPreviews);

  registerConversationEvents(app, db, agent);

  registerAssetRoutes(app, db);

  const clientDir = path.resolve("dist/client");
  if (fs.existsSync(clientDir)) {
    app.use(express.static(clientDir, { index: false }));
    app.get("*path", (_req, res) => res.sendFile(path.join(clientDir, "index.html")));
  }

  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = crypto.randomUUID();
    if (error instanceof multer.MulterError) {
      const mapped = multerErrorResponse(error, req.path);
      return res.status(mapped.status).json(fail(mapped.code, mapped.message, requestId));
    }
    if (error instanceof z.ZodError) {
      return res.status(400).json(fail("INVALID_INPUT", "输入数据无效", requestId, error.issues));
    }
    const normalized = normalizeError(error);
    // 5xx 是服务端自己的问题：把堆栈留在终端里，前端只能看到一句重试提示
    if (normalized.status >= 500) {
      console.error(`[api ${requestId}] ${normalized.code}: ${normalized.message}`, error);
    }
    res.status(normalized.status).json(fail(normalized.code, normalized.message, requestId, normalized.details));
  });

  return { app, context };
}
