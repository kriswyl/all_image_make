import { expect, it, vi } from "vitest";
import { archiveAttempt } from "../src/server/output-recovery";

it.each(["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_HEADERS_TIMEOUT"])("临时故障 %s 只重试两次", async code => {
  vi.useFakeTimers();
  try {
    const action = vi.fn().mockRejectedValueOnce(Object.assign(new Error(), { code }))
      .mockRejectedValueOnce(Object.assign(new Error(), { code })).mockResolvedValueOnce("ok");
    const report = vi.fn();
    const result = archiveAttempt(action, report, () => false);
    await vi.advanceTimersByTimeAsync(499);
    expect(action).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(action).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe("ok");
    expect(report).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

it.each([["ENOSPC", "磁盘空间不足"], ["EPERM", "文件访问被拒绝"], ["ENOTFOUND", "DNS 解析失败"]])("诊断 %s 不泄露原始错误", async (code, reason) => {
  const report = vi.fn();
  const action = vi.fn().mockRejectedValue(Object.assign(new Error("Bearer private-token"), { code }));
  await expect(archiveAttempt(action, report, () => false)).rejects.toThrow(reason);
  expect(action).toHaveBeenCalledTimes(1);
  expect(report.mock.calls[0][0].message).not.toContain("private-token");
});

it("原生超时按下载故障重试，不误报磁盘失败", async () => {
  vi.useFakeTimers();
  try {
    const save = vi.fn().mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"))
      .mockRejectedValueOnce(new DOMException("timeout", "TimeoutError")).mockResolvedValueOnce("ok");
    const report = vi.fn();
    const done = archiveAttempt(save, report, () => false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toBe("ok");
    expect(save).toHaveBeenCalledTimes(3);
    expect(report.mock.calls[0][0].code).toBe("ASSET_DOWNLOAD_FAILED");
  } finally { vi.useRealTimers(); }
});

it("跨域下载重定向移除渠道凭证", async () => {
  const { safeFetch } = await import("../src/server/security");
  const headers: Headers[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    headers.push(new Headers(init.headers));
    return headers.length === 1 ? Response.redirect("https://cdn.example.test/file") : new Response("ok");
  }));
  try {
    await safeFetch("https://relay.example.test/asset", { headers: { Authorization: "Bearer test", "X-Key": "test" } },
      { allowPrivateNetwork: true, publicRedirectHeaders: { Accept: "image/*" } });
    expect(headers[0].has("Authorization")).toBe(true);
    expect(headers[1].has("Authorization")).toBe(false);
    expect(headers[1].has("X-Key")).toBe(false);
    expect(headers[1].get("Accept")).toBe("image/*");
  } finally { vi.unstubAllGlobals(); }
});
