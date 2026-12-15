import { randomUUID } from "node:crypto";
import { AppError } from "./app-error.js";
import fs from "node:fs";
import path from "node:path";

const FILE_NAME = "channel-keys.json";

/**
 * 渠道 API Key 的持久化存储。
 *
 * 密钥以明文 JSON 保存在数据目录中，重启服务后自动载入，用户不需要二次配置。
 * 文件权限设为 0600（仅当前用户可读写），并且数据目录不在 Git 仓库内。
 * 明文存储意味着任何能读取该文件的程序都能取得密钥。
 */
export class KeyStore {
  private readonly filePath: string | null;
  private unreadable = false;
  private keys = new Map<string, string>();

  constructor(dataDir?: string) {
    this.filePath = dataDir ? path.join(dataDir, FILE_NAME) : null;
    this.load();
  }

  private load() {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid key file");
      for (const [channelId, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === "string" && value) this.keys.set(channelId, value);
      }
    } catch {
      this.unreadable = true;
    }
  }

  private commit(next: Map<string, string>) {
    if (this.unreadable) throw new AppError("KEY_STORE_UNREADABLE", "无法读取原密钥文件，请先检查文件内容和读取权限，原文件未覆盖");
    if (this.filePath) {
      const temp = this.filePath + "." + randomUUID() + ".tmp";
      try {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.writeFileSync(temp, JSON.stringify(Object.fromEntries(next), null, 2), {
          encoding: "utf8", mode: 0o600, flag: "wx", flush: true,
        });
        fs.renameSync(temp, this.filePath);
      } catch (error) {
        try { fs.rmSync(temp, { force: true }); } catch { /* Preserve original error. */ }
        const code = (error as NodeJS.ErrnoException).code;
        const reason = code === "ENOSPC" ? "磁盘空间不足" : code === "EACCES" || code === "EPERM" ? "没有写入权限或文件被占用" : "请检查数据目录";
        throw new AppError("KEY_STORE_WRITE_FAILED", "密钥未保存，" + reason);
      }
    }
    this.keys = next;
  }

  get(channelId: string): string | undefined {
    return this.keys.get(channelId);
  }

  set(channelId: string, key: string) {
    if (!key) return;
    this.commit(new Map(this.keys).set(channelId, key));
  }

  delete(channelId: string) {
    const next = new Map(this.keys);
    if (next.delete(channelId)) this.commit(next);
  }

  /** 清理已删除渠道遗留的密钥 */
  retainOnly(channelIds: Iterable<string>) {
    const keep = new Set(channelIds);
    const next = new Map(this.keys);
    for (const channelId of [...this.keys.keys()]) {
      if (!keep.has(channelId)) {
        next.delete(channelId);
      }
    }
    if (next.size !== this.keys.size) this.commit(next);
  }
}
