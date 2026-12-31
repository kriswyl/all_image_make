import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { AppContext } from "./app.js";
import { defaultMcpPolicy, mcpPolicy, type McpSettings } from "../shared/local-mcp.js";
import { modelMcp } from "./model-mcp.js";
import { creationTools } from "./mcp-tools.js";
import { folder } from "./mcp-assets.js";
import { asyncHandler, ok } from "./routes/http.js";

export const MCP_KEY = "local-mcp-access";
const matches = (a: string | undefined, b: string | undefined) => !!a && !!b && Buffer.byteLength(a) === Buffer.byteLength(b)
  && timingSafeEqual(Buffer.from(a),Buffer.from(b));

export function registerMcp(app: Express, {db,runner,sessionKeys}: AppContext) {
  const stored = db.getSetting("localMcp");
  let policy = defaultMcpPolicy;
  try { if (stored) policy = mcpPolicy.parse(JSON.parse(stored)); } catch { /* invalid settings stay disabled */ }
  const admin = process.env.CHATCANVAS_MCP_ADMIN;
  if (admin) delete process.env.CHATCANVAS_MCP_ADMIN;
  const agentPath = (key: string) => path.join(db.dataDir, "mcp-" + createHash("sha256").update(key).digest("hex").slice(0,24) + ".json");
  const marker = path.join(db.dataDir, "mcp-background");
  function syncTray() {
    if (policy.enabled && policy.background) {
      if (!fs.existsSync(marker)) fs.writeFileSync(marker, "", {flag:"wx"});
    } else if (fs.existsSync(marker)) fs.unlinkSync(marker);
  }
  if (admin) {
    try { syncTray(); } catch { console.warn("无法同步 MCP 托盘设置"); }
  }
  app.use("/mcp", (req,res,next) => {
    res.setHeader("Cache-Control","no-store");
    if (!policy.enabled) return res.sendStatus(404);
    if (req.headers.origin || !/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(req.get("host") ?? "")) return res.sendStatus(403);
    const token = sessionKeys.get(MCP_KEY);
    if (!token || !matches(req.get("Authorization"),"Bearer "+token)) return res.sendStatus(401);
    if (req.method !== "POST") return res.set("Allow","POST").sendStatus(405);
    if (!req.is("application/json")) return res.sendStatus(415);
    const version = req.get("MCP-Protocol-Version");
    if (version && !["2025-11-25","2025-06-18","2025-03-26","2024-11-05"].includes(version)) return res.sendStatus(400);
    res.locals.mcpToken = token;
    next();
  });
  // Reuse schema definitions while permissions are unchanged. Model aliases are resolved on each call.
  let cached: { policy: typeof policy; scope: string; handle: ReturnType<typeof modelMcp> } | undefined;
  app.post("/mcp", express.json({limit:"128kb"}), asyncHandler(async (req,res) => {
    const token = res.locals.mcpToken as string;
    const snapshot = policy;
    const valid = () => snapshot === policy && policy.enabled && token === sessionKeys.get(MCP_KEY);
    if (!valid()) return res.sendStatus(403);
    const scope = "mcp:" + createHash("sha256").update(token).digest("hex");
    if (cached?.policy !== policy || cached.scope !== scope) {
      cached = { policy, scope, handle: modelMcp(db, creationTools(db,runner,policy,scope,valid)) };
    }
    const { handle } = cached;
    const reply = await handle(JSON.stringify(req.body));
    if (!valid()) return res.sendStatus(403);
    return reply ? res.json(reply) : res.status(202).end();
  }));
  // Called after the application's CORS and JSON middleware.
  return () => app.post("/api/local-mcp/settings", asyncHandler(async (req,res) => {
    res.setHeader("Cache-Control","no-store");
    if (!admin || !matches(req.get("Authorization"),"Bearer "+admin)) return res.sendStatus(403);
    const {update,rotate,agent} = z.object({update:mcpPolicy.optional(),rotate:z.boolean().optional(),agent:z.boolean().optional()}).strict().parse(req.body);
    if (update?.files) await folder(update);
    if (rotate || update) cached = undefined;
    const oldKey = sessionKeys.get(MCP_KEY);
    if (oldKey && (rotate || update?.enabled === false)) fs.rmSync(agentPath(oldKey), { force: true });
    if (rotate || (update?.enabled && !sessionKeys.get(MCP_KEY))) sessionKeys.set(MCP_KEY, randomBytes(32).toString("hex"));
    if (update) {
      db.setSetting("localMcp",JSON.stringify(update));
      policy = update;
      syncTray();
    }
    const settings: McpSettings = { policy, token: policy.enabled ? sessionKeys.get(MCP_KEY) ?? "" : "",
      address: "http://127.0.0.1:" + req.socket.localPort + "/mcp", command: process.execPath,
      script: fileURLToPath(new URL(import.meta.url.endsWith(".ts") ? "./mcp-bridge.ts" : "./mcp-bridge.js", import.meta.url)) };
    if (agent && settings.token) {
      const target = agentPath(settings.token);
      const temp = target + "." + randomBytes(8).toString("hex");
      try {
        fs.writeFileSync(temp, JSON.stringify({address:settings.address, token:settings.token}), {flag:"wx", mode:0o600});
        fs.renameSync(temp, target);
      } finally { fs.rmSync(temp, {force:true}); }
      settings.agentFile = target;
    }
    return res.json(ok(settings));
  }));
}
