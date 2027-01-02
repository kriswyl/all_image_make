import { AppError } from "./app-error.js";
import type { AsyncResult } from "./async-providers.js";
import type { ImageCandidate } from "./adapters.js";

export type PendingOutput = {
  slot: string;
  index: number;
  image?: ImageCandidate;
  layers?: boolean;
  optionalTail?: boolean;
  result?: AsyncResult;
};

const reasons: Record<string, string> = {
  ENOTFOUND: "DNS 解析失败", EAI_AGAIN: "DNS 暂时无法解析", ECONNRESET: "连接被重置",
  ETIMEDOUT: "连接超时", UND_ERR_CONNECT_TIMEOUT: "连接超时", UND_ERR_HEADERS_TIMEOUT: "等待响应头超时",
  UND_ERR_BODY_TIMEOUT: "接收响应超时", UND_ERR_SOCKET: "连接中断", ECONNREFUSED: "连接被拒绝",
  ENOSPC: "磁盘空间不足", EDQUOT: "磁盘配额不足", EACCES: "缺少文件权限", EPERM: "文件访问被拒绝",
  ENOENT: "保存目录不存在", EROFS: "保存目录只读", EIO: "磁盘读写失败", EBUSY: "文件正在使用",
};

export async function archiveAttempt<T>(save: () => Promise<T>, report: (failure: AppError, started: number) => void,
  cancelled: () => boolean) {
  const delays = [500, 1500];
  for (let attempt = 0; ; attempt++) {
    const started = Date.now();
    try {
      return await save();
    } catch (error) {
      const cause = (error instanceof Error && error.cause || error) as NodeJS.ErrnoException;
      const code = cause?.code ?? "";
      const http = error instanceof AppError && error.message.match(/HTTP (\d{3})\b/)?.[1];
      const timeout = /^(TimeoutError|AbortError)$/.test(cause?.name ?? "");
      const local = !timeout && (/^(ENOSPC|EDQUOT|EACCES|EPERM|ENOENT|EROFS|EIO|EBUSY|ERR_SQLITE_ERROR)$/.test(code)
        || (!(error instanceof AppError) && !(error instanceof TypeError) && !reasons[code]));
      const blocked = /本地或内网|内网地址/.test(cause?.message ?? "");
      const transient = !blocked && !local && (timeout || /^(ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR_(SOCKET|CONNECT_TIMEOUT|BODY_TIMEOUT|HEADERS_TIMEOUT))$/.test(code)
        || /^(408|429|5\d\d)$/.test(http || "") || (!code && cause instanceof TypeError && cause.message === "fetch failed"));
      const retry = transient && attempt < delays.length && !cancelled();
      const reason = blocked ? "目标解析到本地或内网地址，已拦截，请检查 DNS 或代理配置"
        : reasons[code] ? reasons[code] + " (" + code + ")" : timeout ? "下载超时"
        : error instanceof AppError ? error.message : local ? "写入文件或素材记录失败" : "无法读取响应";
      const expired = http && ["401", "403", "404", "410"].includes(http) ? "，链接可能已过期或无权访问" : "";
      const failure = new AppError(local ? "ASSET_SAVE_FAILED" : error instanceof AppError ? error.code : "ASSET_DOWNLOAD_FAILED",
        "上游已生成，" + (local ? "本地保存失败：" : "") + reason + expired + (retry ? "，准备重试" : ""), local ? 500 : 502);
      report(failure, started);
      if (!retry) throw failure;
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
      if (cancelled()) throw failure;
    }
  }
}
