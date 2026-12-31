import { createHash, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRAND } from "../src/shared/brand.generated";

interface Manifest {
  bytes: Buffer;
  version: string;
  file: string;
  url: string;
  signature: string;
}
interface Release {
  id: number;
  assets?: Array<{ name: string; browser_download_url?: string }>;
}
// @ts-ignore The CLI has no TypeScript declaration.
const mod = await import("../scripts/publish-gitee-release.mjs");
const { compareVersions, attach, parseManifest, replaceManifest, verifyBundle, main } = mod as {
  compareVersions: (a: string, b: string) => number;
  attach: (release: Release, file: string) => Promise<void>;
  parseManifest: (bytes: Buffer, label: string, tag?: string) => Manifest;
  replaceManifest: (release: Release, manifest: Manifest, options?: { allowDowngrade?: boolean }) => Promise<void>;
  verifyBundle: (manifest: Manifest, bundle: Buffer, signature: Buffer, publicKey: string) => void;
  main: (args: string[]) => Promise<void>;
};

const downloads = BRAND.releasesUrl.replace(/\/releases\/?$/, "/releases/download");
const publicManifest = new URL(`${downloads}/updater/latest.json`).pathname;

function manifestBytes(version: string, signature = "fixture-signature", override: Record<string, unknown> = {}) {
  return Buffer.from(JSON.stringify({
    version,
    pub_date: "2026-11-25T03:00:00Z",
    platforms: { "windows-x86_64": { url: `${downloads}/v${version}/${BRAND.id}-v${version}-win-x64-setup.exe`, signature } },
    ...override,
  }));
}

const current = manifestBytes("2.4.7");
const candidate = parseManifest(manifestBytes("2.4.8"), "测试清单", "v2.4.8");

let dir: string;
function writeTemp(name: string, bytes: Buffer) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return file;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "gitee-test-"));
  vi.stubEnv("GITEE_TOKEN", "test-token");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const file of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, file));
  fs.rmdirSync(dir);
});

it("安装包使用独立 dispatcher 和 3 小时总时限", async () => {
  const deadline = vi.spyOn(AbortSignal, "timeout");
  const post = vi.fn(async (_url: string, _options: RequestInit) => new Response("{}", { status: 201 }));
  vi.stubGlobal("fetch", post);
  try {
    await attach({ id: 1 }, writeTemp("setup.exe", Buffer.from("installer")));
    expect(deadline).toHaveBeenCalledWith(10_800_000);
    expect(post.mock.calls[0][1]).toMatchObject({
      method: "POST", dispatcher: { dispatch: expect.any(Function) },
      signal: expect.any(AbortSignal), body: expect.any(FormData),
    });
  } finally {
    deadline.mockRestore();
  }
});

it("CI 安装包只通过标准输入传令牌，传输失败不记为已上传", async () => {
  vi.stubEnv("GITEE_UPLOAD_TRANSPORT", "curl");
  const run = vi.spyOn(childProcess, "spawnSync").mockReturnValue({
    status: 28, stdout: "HTTP 000 uploaded=123", stderr: "", pid: 1, output: [], signal: null,
  });
  syncBuiltinESMExports();
  try {
    const release: Release = { id: 10, assets: [] };
    await expect(attach(release, writeTemp("setup.exe", Buffer.from("test")))).rejects.toThrow("curl");
    expect(release.assets).toEqual([]);
    const [, args, opts] = run.mock.calls[0];
    expect(JSON.stringify(args)).not.toContain("test-token");
    expect(args).toContain("10800");
    expect(opts?.input).toContain("Bearer test-token");
    expect(opts?.env?.GITEE_TOKEN).toBeUndefined();
  } finally {
    run.mockRestore();
    syncBuiltinESMExports();
  }
});

function gitee({
  uploadStatus = 201, readStatus = 200, uploadedName = "latest.json", corruptOnUpload = false,
  manifests = new Map([[9, current]]), failDeleteOnce = false,
}: {
  uploadStatus?: number; readStatus?: number; uploadedName?: string; corruptOnUpload?: boolean;
  manifests?: Map<number, Buffer>; failDeleteOnce?: boolean;
} = {}) {
  const calls: string[] = [];
  const names = new Map<number, string>();
  let activeId = 9;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const route = url.pathname;
    const method = init?.method ?? "GET";
    calls.push(`${method} ${route}`);
    if (method === "GET" && route === publicManifest) return new Response(new Uint8Array(manifests.get(activeId)!));
    if (method === "GET" && route.endsWith("/attach_files")) {
      return Response.json([...manifests.keys()].map((id) => ({ id, name: names.get(id) ?? "latest.json" })));
    }
    const match = route.match(/\/attach_files\/(\d+)(\/download)?$/);
    const id = Number(match?.[1]);
    if (method === "GET" && match?.[2]) {
      return readStatus === 200 ? new Response(new Uint8Array(manifests.get(id)!)) : new Response(null, { status: readStatus });
    }
    if (method === "POST" && route.endsWith("/attach_files")) {
      if (uploadStatus !== 201) return new Response("上传暂不可用", { status: uploadStatus });
      const file = (init?.body as FormData).get("file") as File;
      expect(file.name).toBe("latest.json");
      manifests.set(10, corruptOnUpload ? current : Buffer.from(await file.arrayBuffer()));
      names.set(10, uploadedName);
      return Response.json({ id: 10, name: uploadedName }, { status: 201 });
    }
    if (method === "DELETE" && match) {
      if (failDeleteOnce) {
        failDeleteOnce = false;
        return new Response("删除暂不可用", { status: 503 });
      }
      manifests.delete(id);
      if (activeId === id) activeId = [...manifests.keys()][0]!;
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected ${method} ${route}`);
  });
  return { calls, manifests };
}

describe("Gitee 更新清单", () => {
  it("按数字比较，并在降级前停止", async () => {
    expect(compareVersions("2.4.10", "2.4.9")).toBe(1);
    const server = gitee({ manifests: new Map([[9, manifestBytes("2.5.0")]]) });
    await expect(replaceManifest({ id: 1 }, candidate)).rejects.toThrow(/版本会倒退/);
    expect(server.calls.every((call) => call.startsWith("GET"))).toBe(true);
  });

  it("线上清单读不到或结构不合法时保留旧附件", async () => {
    const unavailable = gitee({ readStatus: 503 });
    await expect(replaceManifest({ id: 1 }, candidate)).rejects.toThrow(/读取失败/);
    expect(unavailable.calls.every((call) => call.startsWith("GET"))).toBe(true);
    const malformed = gitee({ manifests: new Map([[9, manifestBytes("2.4.7", "old", { platforms: {} })]]) });
    await expect(replaceManifest({ id: 1 }, candidate)).rejects.toThrow(/线上更新清单缺少有效/);
    expect(malformed.calls.every((call) => call.startsWith("GET"))).toBe(true);
  });

  it.each([409, 503])("新清单上传返回 %s 时，已发布的清单保持可下载", async (uploadStatus) => {
    const server = gitee({ uploadStatus });
    await expect(replaceManifest({ id: 1 }, candidate)).rejects.toThrow(`HTTP ${uploadStatus}`);
    expect(server.manifests.get(9)).toEqual(current);
    expect(server.calls.some((call) => call.startsWith("DELETE"))).toBe(false);
  });

  it("同名附件被改名或回读不一致时保留旧清单", async () => {
    for (const options of [{ uploadedName: "latest_1.json" }, { corruptOnUpload: true }]) {
      const server = gitee(options);
      await expect(replaceManifest({ id: 1 }, candidate)).rejects.toThrow(/保留旧清单/);
      expect(server.manifests.get(9)).toEqual(current);
      expect(server.calls.some((call) => call.startsWith("DELETE"))).toBe(false);
    }
  });

  it("先按 ID 回读新清单，之后才删除旧件，并验证客户端使用的 URL", async () => {
    const server = gitee({ manifests: new Map([[9, manifestBytes("2.5.0")]]) });
    await replaceManifest({ id: 1 }, candidate, { allowDowngrade: true });
    expect([...server.manifests.entries()]).toEqual([[10, candidate.bytes]]);
    const verified = server.calls.findIndex((call) => call.endsWith("/attach_files/10/download"));
    const deleted = server.calls.findIndex((call) => call.startsWith("DELETE"));
    expect(verified).toBeGreaterThan(0);
    expect(deleted).toBeGreaterThan(verified);
    expect(server.calls.at(-1)).toBe(`GET ${publicManifest}`);
  });

  it("删除旧附件失败后可重试，复用已验证的新附件", async () => {
    const server = gitee({ failDeleteOnce: true });
    await expect(replaceManifest({ id: 1 }, candidate)).rejects.toThrow(/删除旧附件/);
    expect(server.manifests.get(9)).toEqual(current);
    expect(server.manifests.get(10)).toEqual(candidate.bytes);
    await replaceManifest({ id: 1 }, candidate);
    expect(server.calls.filter((call) => call.startsWith("POST"))).toHaveLength(1);
    expect([...server.manifests.entries()]).toEqual([[10, candidate.bytes]]);
  });

  it("清单结构错误或版本和标签不符时，不发任何发布请求", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const missingPlatform = writeTemp("latest.json", manifestBytes("2.4.8", "sig", { platforms: {} }));
    await expect(main(["v2.4.8", "--updater", missingPlatform])).rejects.toThrow(/缺少有效/);
    const wrongVersion = writeTemp("latest.json", candidate.bytes);
    await expect(main(["v2.4.7", "--updater", wrongVersion])).rejects.toThrow(/发布标签不一致/);
    const wrongDate = writeTemp("latest.json", manifestBytes("2.4.8", "sig", { pub_date: "2026-11-25" }));
    await expect(main(["v2.4.8", "--updater", wrongDate])).rejects.toThrow(/说明字段格式无效/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("已公开安装包和清单的签名不一致时，连 updater 发行版也不打开", async () => {
    const fetch = vi.fn(async (url: string) => new Response(url.endsWith(".sig") ? "wrong" : "installer"));
    vi.stubGlobal("fetch", fetch);
    await expect(main(["v2.4.8", "--updater", writeTemp("latest.json", candidate.bytes)])).rejects.toThrow(/签名附件不一致/);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([candidate.url, `${candidate.url}.sig`]);
  });
});

describe("安装包附件", () => {
  it.each([
    { remote: "BUILD-AAAA", error: null },
    { remote: "BUILD-BBBB", error: /内容和本次构建不同/ },
    { remote: null, error: /读取失败/ },
  ])("同名附件 remote=$remote 时根据内容决定是否可复用", async ({ remote, error }) => {
    const fetch = vi.fn(async () => new Response(remote, { status: remote ? 200 : 503 }));
    vi.stubGlobal("fetch", fetch);
    const file = writeTemp("setup.exe", Buffer.from("BUILD-AAAA"));
    const work = attach({ id: 1, assets: [{ name: "setup.exe", browser_download_url: "https://example.com/setup.exe" }] }, file);
    if (error) await expect(work).rejects.toThrow(error);
    else await expect(work).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("检查 minisign 签名和受保护的版本注释", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const keyId = Buffer.from("fixture1");
    const encode = (text: string) => Buffer.from(text).toString("base64");
    const publicBytes = Buffer.concat([Buffer.from("Ed"), keyId, publicKey.export({ type: "spki", format: "der" }).subarray(-32)]);
    const pubkey = encode(`untrusted comment: fixture\n${publicBytes.toString("base64")}\n`);
    const installer = Buffer.from("installer");
    const comment = "timestamp:1700000000\tversion:2.4.8";
    const detached = sign(null, createHash("blake2b512").update(installer).digest(), privateKey);
    const sigBytes = Buffer.concat([Buffer.from("ED"), keyId, detached]);
    const global = sign(null, Buffer.concat([detached, Buffer.from(comment)]), privateKey);
    const signature = encode(`untrusted comment: fixture\n${sigBytes.toString("base64")}\ntrusted comment: ${comment}\n${global.toString("base64")}\n`);
    const manifest = parseManifest(manifestBytes("2.4.8", signature), "测试清单");
    expect(() => verifyBundle(manifest, installer, Buffer.from(signature), pubkey)).not.toThrow();
    expect(() => verifyBundle(manifest, Buffer.from("Installer"), Buffer.from(signature), pubkey)).toThrow(/未通过品牌公钥验签/);
    expect(() => verifyBundle({ ...manifest, version: "2.4.9" }, installer, Buffer.from(signature), pubkey)).toThrow(/版本与清单不一致/);
  });
});
