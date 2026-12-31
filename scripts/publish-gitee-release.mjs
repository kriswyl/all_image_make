import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { Dispatcher1Wrapper, getGlobalDispatcher } from "undici";
import { readBrand } from "./brand.mjs";

/**
 * Gitee 发行版发布（按品牌参数化）。
 *
 * 用法：
 *   GITEE_TOKEN=xxx node scripts/publish-gitee-release.mjs <tag> <文件...>
 *   GITEE_TOKEN=xxx node scripts/publish-gitee-release.mjs <tag> <文件...> --updater latest.json
 *
 * 品牌从 CHATCANVAS_BRAND 决定（默认 chatcanvas），仓库地址取 brand.json 的
 * `desktop.updater.releasesUrl`，所以航天ai 不需要另写一份脚本。
 *
 * 安装包不可变。更新清单先上传、按附件 ID 验证，再清理旧副本。
 */

/** Gitee 普通仓库单附件上限。超了先在这里报错，别等传到一半失败。 */
const MAX_ASSET_BYTES = 100 * 1024 * 1024;
// 跨境实测约 12.9 KB/s，75 MB 安装包约需 97 分钟。
const INSTALLER_SECONDS = 3 * 60 * 60;
// 大附件跨境传输可能超过五分钟。只对本脚本的请求取消底层读超时，
// 保留连接超时，并用同一个截止信号限制上传、等待响应和读取响应。
const dispatcher = new Dispatcher1Wrapper(getGlobalDispatcher().compose(
  dispatch => (options, handler) => dispatch({ ...options, headersTimeout: 0, bodyTimeout: 0 }, handler),
));
function giteeFetch(url, init = {}, timeoutMs = 600_000) {
  return fetch(url, {
    ...init, dispatcher,
    signal: AbortSignal.timeout(init.body instanceof FormData && init.body.get("file")?.name?.endsWith(".exe")
      ? INSTALLER_SECONDS * 1000 : timeoutMs),
  });
}
/** 自动更新清单的固定标签，和 GitHub 那套保持一致。 */
const UPDATER_TAG = "updater";
const MANIFEST_NAME = "latest.json";
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const manifestTimestamp = z.iso.datetime({ offset: true });

const brand = readBrand();
const releasesUrl = brand.desktop.updater.releasesUrl;
// 用字符串构造而不是字面量：这个文件会被不同 shell / CI 环境读写，
// 字面量里的 `\/` 在个别环境下会被改写，导致正则只匹配到 "https:"。
const parsed = new RegExp("^https://gitee\\.com/([^/]+)/([^/]+)/releases/?$").exec(releasesUrl);
if (!parsed) throw new Error(`releasesUrl 不是 Gitee 发行版地址：${releasesUrl}`);
const [, owner, repo] = parsed;
const apiBase = `https://gitee.com/api/v5/repos/${owner}/${repo}`;
const releaseDownloadRoot = `https://gitee.com/${owner}/${repo}/releases/download`;

async function api(route, init = {}) {
  // 每次调用时再读：模块加载时就固定下来会让测试没法注入令牌，
  // 也会让「先 import 再设环境变量」的用法失效。
  const token = process.env.GITEE_TOKEN;
  if (!token) throw new Error("缺少 GITEE_TOKEN 环境变量");
  const response = await giteeFetch(`${apiBase}${route}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...init.headers },
  });
  return response;
}

/** 取 CHANGELOG 里某个版本的小节；找不到就返回空串，别让说明缺失阻断发版。 */
function changelogSection(tag, file = brand.desktop.updater.changelog) {
  if (!fs.existsSync(file)) return "";
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const version = tag.replace(/^[a-z-]*v/, "");
  // 标题写法各版本不统一（`## v2.4.6` / `## 2.4.6`），三种都试一遍。
  const start = [`## ${tag} `, `## v${version} `, `## ${version} `]
    .map((heading) => text.indexOf(heading))
    .find((index) => index >= 0);
  if (start === undefined) return "";
  const bodyStart = text.indexOf("\n", start) + 1;
  const next = text.indexOf("\n## ", bodyStart);
  return text.slice(bodyStart, next < 0 ? undefined : next).trim();
}

async function ensureRelease(tag, title, body) {
  const lookup = await api(`/releases/tags/${encodeURIComponent(tag)}`);
  // Gitee 在 tag 不存在时可能返回 200 + 空 body（而不是 404），
  // 直接按 `response.ok` 判断会把 null 当成发行版往下用。
  const existing = lookup.ok ? await lookup.json().catch(() => null) : null;
  if (existing?.id) {
    console.log(`使用已有 Gitee 发行版 ${tag} (id=${existing.id})`);
    return existing;
  }
  if (!lookup.ok && lookup.status !== 404) {
    throw new Error(`读取 ${tag} 发行版失败 HTTP ${lookup.status}: ${await lookup.text()}`);
  }

  const repoResponse = await api("");
  const repoInfo = repoResponse.ok ? await repoResponse.json() : null;
  const targetCommitish = repoInfo?.default_branch || "master";
  const created = await api("/releases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tag_name: tag, name: title, body, target_commitish: targetCommitish, prerelease: false }),
  });
  if (!created.ok) throw new Error(`创建 ${tag} 发行版失败 HTTP ${created.status}: ${await created.text()}`);
  const release = await created.json();
  console.log(`已创建 Gitee 发行版 ${tag} (id=${release.id}, 分支 ${targetCommitish})`);
  return release;
}

async function removeAsset(release, { id, name }) {
  const response = await api(`/releases/${release.id}/attach_files/${id}`, { method: "DELETE" });
  if (!response.ok) throw new Error(`删除旧附件 ${name} 失败 HTTP ${response.status}: ${await response.text()}`);
  console.log(`已删除旧附件 ${name}`);
}

/** 下载附件内容；失败返回 null（调用方必须把 null 当成「无法确认」。 */
async function downloadAsset(asset) {
  try {
    const response = await giteeFetch(asset.browser_download_url, {},
      /\.exe(?:[?#]|$)/i.test(asset.browser_download_url) ? INSTALLER_SECONDS * 1000 : 600_000);
    if (!response.ok) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * 上传附件。
 *
 * 安装包与签名同名附件只要内容不同就拒绝——
 * 已发布的安装包被覆盖会让清单里的签名对不上，已装用户下载后验签失败。
 *
 * 这里比对的是完整内容而不是大小：等长但内容不同的两次构建并不罕见，
 * 只看 size 会把它们当成同一份，最后表现为「发布成功、客户端验签失败」。
 */
async function attach(release, file) {
  const name = path.basename(file);
  const local = fs.readFileSync(file);
  const size = local.length;
  if (size > MAX_ASSET_BYTES) {
    throw new Error(
      `附件 ${name} 为 ${(size / 1024 / 1024).toFixed(1)} MB，超过 Gitee 单附件上限 100 MB。` +
        "请改用便携版外链下载，不要把安装包塞进发行版。",
    );
  }

  const existing = release.assets?.find((asset) => asset.name === name);
  if (existing) {
    const online = await downloadAsset(existing);
    if (!online) {
      throw new Error(
        `线上已有 ${name}，但读取失败，无法确认它和本次构建是否同一份文件。请稍后重试。`,
      );
    }
    if (online.equals(local)) {
      console.log(`${name} 已存在且内容一致，跳过`);
      return;
    }
    throw new Error(
      `线上已有 ${name}，但内容和本次构建不同。已发布的安装包不能覆盖，请增加版本号后再发布。`,
    );
  }

  if (process.env.GITEE_UPLOAD_TRANSPORT === "curl" && name.endsWith(".exe")) {
    uploadInstaller(release, file);
  } else {
    await uploadAsset(release, name, local);
  }
  release.assets = [...(release.assets ?? []), { name }];
}

// CI 大文件使用独立连接，输出传输统计，无进展时尽早退出。令牌只经 stdin 传入。
function uploadInstaller(release, file) {
  const name = path.basename(file);
  const token = process.env.GITEE_TOKEN;
  if (!token || /[\r\n]/.test(token) || !/^[\w.-]+\.exe$/.test(name) || !Number.isSafeInteger(release.id)) {
    throw new Error("上传配置或安装包名称无效");
  }
  console.log(`正在上传 ${name} (${fs.statSync(file).size} bytes)`);
  const result = spawnSync("curl", [
    "-q", "--http1.1", "--ipv4", "--fail", "--connect-timeout", "30",
    "--max-time", String(INSTALLER_SECONDS), "--speed-limit", "2048", "--speed-time", "120",
    "--header", "@-", "--form", `file=@${name};type=application/octet-stream`,
    "--output", process.platform === "win32" ? "NUL" : "/dev/null",
    "--write-out", "HTTP %{http_code} uploaded=%{size_upload} bytes speed=%{speed_upload} B/s time=%{time_total}s\\n",
    `${apiBase}/releases/${release.id}/attach_files`,
  ], {
    cwd: path.dirname(path.resolve(file)), input: `Authorization: Bearer ${token}\n`,
    env: { ...process.env, GITEE_TOKEN: undefined }, stdio: ["pipe", "pipe", "inherit"], encoding: "utf8",
  });
  console.log(result.stdout?.trim());
  if (result.error) throw result.error;
  if (result.status !== 0 || !/^HTTP 2\d\d /.test(result.stdout)) {
    throw new Error(`安装包上传失败，curl 退出码 ${result.status}`);
  }
}

async function uploadAsset(release, name, bytes) {
  const form = new FormData();
  form.set("file", new Blob([bytes]), name);
  console.log(`正在上传 ${name} (${bytes.length} bytes)`);
  const response = await api(`/releases/${release.id}/attach_files`, { method: "POST", body: form });
  if (!response.ok) throw new Error(`上传 ${name} 失败 HTTP ${response.status}: ${await response.text()}`);
  console.log(`上传完成 ${name}`);
  return response;
}

/** 语义化比较，只处理 X.Y.Z（更新清单里就是这个格式）。 */
function compareVersions(left, right) {
  const parse = (value) => value.split(".").map(BigInt);
  const a = parse(left);
  const b = parse(right);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  }
  return 0;
}

function parseManifest(bytes, label, expectedTag) {
  let manifest;
  try {
    manifest = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error(`${label}不是合法 JSON`);
  }
  const { version, notes, pub_date: pubDate, platforms } = manifest ?? {};
  const platform = platforms?.["windows-x86_64"];
  if (typeof version !== "string" || !VERSION.test(version)
    || (notes !== undefined && typeof notes !== "string")
    || (pubDate !== undefined && !manifestTimestamp.safeParse(pubDate).success)
    || typeof platform?.url !== "string" || typeof platform.signature !== "string" || !platform.signature.trim()) {
    throw new Error(`${label}缺少有效的版本号、Windows 下载地址或签名，或说明字段格式无效`);
  }
  const tag = `v${version}`;
  if (expectedTag !== undefined && tag !== expectedTag) throw new Error("更新清单版本与发布标签不一致");

  const stem = `${brand.id}-v${version}-win-x64-setup`;
  const file = [`${stem}.exe`, `${stem}.nsis.zip`].find((name) => platform.url === `${releaseDownloadRoot}/${tag}/${name}`);
  if (!file) throw new Error(`${label}的安装包地址与品牌、版本或发布仓库不匹配`);
  return { bytes, version, file, url: platform.url, signature: platform.signature.trim() };
}

/** 与 Tauri 更新器一致，验证安装包及 minisign 可信注释。 */
function verifyBundle(manifest, installer, signature, pubkey = brand.desktop.updater.pubkey) {
  if (manifest.signature !== signature.toString("utf8").trim()) {
    throw new Error("更新清单与安装包签名附件不一致");
  }
  const publicText = Buffer.from(pubkey, "base64").toString("utf8").trim().split(/\r?\n/);
  const sigText = Buffer.from(manifest.signature, "base64").toString("utf8").trim().split(/\r?\n/);
  const key = Buffer.from(publicText[1] ?? "", "base64");
  const sig = Buffer.from(sigText[1] ?? "", "base64");
  const globalSig = Buffer.from(sigText[3] ?? "", "base64");
  const prefix = "trusted comment: ";
  const algorithm = sig.subarray(0, 2).toString("ascii");
  if (key.length !== 42 || sig.length !== 74 || globalSig.length !== 64 || !sigText[2]?.startsWith(prefix)
    || !key.subarray(2, 10).equals(sig.subarray(2, 10)) || !["Ed", "ED"].includes(algorithm)) {
    throw new Error("安装包签名格式无效或签名公钥不匹配");
  }
  const publicKey = createPublicKey({ type: "spki", format: "der",
    key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), key.subarray(10)]) });
  const payload = algorithm === "ED" ? createHash("blake2b512").update(installer).digest() : installer;
  const detached = sig.subarray(10);
  const comment = sigText[2].slice(prefix.length);
  if (!verify(null, payload, publicKey, detached)
    || !verify(null, Buffer.concat([detached, Buffer.from(comment)]), publicKey, globalSig)) {
    throw new Error("安装包未通过品牌公钥验签");
  }
  const signedVersion = comment.split("\t").find((entry) => entry.startsWith("version:"))?.slice("version:".length);
  if (signedVersion && signedVersion.replace(/^v/, "") !== manifest.version) throw new Error("安装包签名中的版本与清单不一致");
}

async function verifyPublishedBundle(manifest) {
  const [installer, signature] = await Promise.all([
    downloadAsset({ browser_download_url: manifest.url }),
    downloadAsset({ browser_download_url: `${manifest.url}.sig` }),
  ]);
  if (!installer || !signature) throw new Error("安装包或签名附件无法从发布地址公开下载");
  verifyBundle(manifest, installer, signature);
}

async function readManifestAssets(release) {
  const route = `/releases/${release.id}/attach_files`;
  const matches = [];
  for (let page = 1; ; page += 1) {
    const response = await api(`${route}?page=${page}&per_page=100`);
    if (!response.ok) throw new Error(`读取更新清单附件列表失败 HTTP ${response.status}`);
    const assets = await response.json();
    if (!Array.isArray(assets)) throw new Error("更新清单附件列表格式无效");
    matches.push(...assets.filter((asset) => asset.name === MANIFEST_NAME));
    if (assets.length < 100) break;
  }
  return Promise.all(matches.map(async ({ id }) => {
    if (!/^\d+$/.test(String(id))) throw new Error("更新清单附件 ID 无效");
    const download = await api(`${route}/${id}/download`, { headers: { Accept: "application/octet-stream" } });
    if (!download.ok) throw new Error(`线上已有更新清单，但读取失败 HTTP ${download.status}。已保留旧清单。`);
    const bytes = Buffer.from(await download.arrayBuffer());
    return { id, name: MANIFEST_NAME, ...parseManifest(bytes, "线上更新清单") };
  }));
}

function rejectDowngrade(next, current, allowDowngrade) {
  const newer = current.find(({ version }) => compareVersions(next.version, version) < 0);
  if (newer && !allowDowngrade) {
    throw new Error(`更新清单版本会倒退：线上 ${newer.version} → 本次 ${next.version}。确认要回退请加 --allow-downgrade。`);
  }
}

async function replaceManifest(release, next, { allowDowngrade = false } = {}) {
  let candidates = await readManifestAssets(release);
  rejectDowngrade(next, candidates, allowDowngrade);
  let verified = candidates.find(({ bytes }) => bytes.equals(next.bytes));
  if (!verified) {
    // Gitee 的发布地址按文件名查找。先上传同名附件，再按 ID 回读，避免误把旧件当成新件。
    // 若平台拒绝同名上传、改名或返回的内容有误，保留当前附件，等待安全重试。
    const previousIds = new Set(candidates.map(({ id }) => String(id)));
    const uploaded = await uploadAsset(release, MANIFEST_NAME, next.bytes);
    const asset = await uploaded.json();
    if (!/^\d+$/.test(String(asset?.id)) || previousIds.has(String(asset.id)) || asset.name !== MANIFEST_NAME) {
      throw new Error("Gitee 未返回独立的新清单附件，已保留旧清单");
    }
    candidates = await readManifestAssets(release);
    verified = candidates.find(({ id, bytes }) => String(id) === String(asset.id) && bytes.equals(next.bytes));
    if (!verified) throw new Error("无法确认新清单已独立保存，已保留旧清单");
    rejectDowngrade(next, candidates, allowDowngrade);
  }

  for (const candidate of candidates) {
    if (candidate.id !== verified.id) await removeAsset(release, candidate);
  }

  const publicUrl = `${releaseDownloadRoot}/${UPDATER_TAG}/${MANIFEST_NAME}`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = await downloadAsset({ browser_download_url: publicUrl });
    if (actual?.equals(next.bytes)) return;
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("新清单已保存，但公开下载地址尚未返回新内容。请保留附件并稍后重试。");
}

function parseArgs(argv) {
  const files = [];
  let tag = "";
  let updater = "";
  let changelog;
  let allowDowngrade = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--replace") {
      // 曾经允许覆盖已发布的安装包，但那会让清单签名与线上文件对不上。
      throw new Error("--replace 已移除：已发布的安装包不能覆盖，请把版本号加一后重新发布。");
    }
    if (arg === "--allow-downgrade") {
      allowDowngrade = true;
      continue;
    }
    if (arg === "--updater" || arg === "--changelog") {
      const file = argv[index + 1];
      if (!file || file.startsWith("--")) throw new Error(`${arg} 缺少文件路径`);
      if (arg === "--updater") updater = file;
      else changelog = file;
      index += 1;
      continue;
    }
    if (!tag) tag = arg;
    else files.push(arg);
  }
  return { tag, files, updater, changelog, allowDowngrade };
}

async function main(args = process.argv.slice(2)) {
  const { tag, files, updater, changelog, allowDowngrade } = parseArgs(args);
  if (!tag || (!files.length && !updater)) {
    throw new Error(
      "用法：GITEE_TOKEN=... node scripts/publish-gitee-release.mjs <tag> <文件...> [--updater latest.json] [--allow-downgrade]",
    );
  }

  const next = updater ? parseManifest(fs.readFileSync(updater), "本次更新清单", tag) : null;
  if (files.some((file) => path.basename(file) === MANIFEST_NAME)) {
    throw new Error("请通过 --updater 发布更新清单");
  }
  if (next && files.length) {
    const installer = files.find((file) => path.basename(file) === next.file);
    const signature = files.find((file) => path.basename(file) === `${next.file}.sig`);
    if (!installer || !signature) throw new Error("请提供清单对应的安装包和 .sig 附件");
    verifyBundle(next, fs.readFileSync(installer), fs.readFileSync(signature));
  }
  const notes = changelogSection(tag, changelog) || `${brand.productName} ${tag}`;

  if (files.length) {
    const release = await ensureRelease(
      tag,
      `${brand.productName} ${tag}`,
      `## 更新内容\n\n${notes}\n\n提供 Windows x64 安装包。`,
    );
    for (const file of files) await attach(release, file);
  }

  // 清单永远最后传：先保证不可变附件都在，再切版本指向。
  if (next) {
    await verifyPublishedBundle(next);
    const release = await ensureRelease(UPDATER_TAG, UPDATER_TAG, "自动更新清单（latest.json），由发布流程维护，请勿手动修改。");
    await replaceManifest(release, next, { allowDowngrade });
  }

  console.log("全部完成");
}

/** 项目目录可能是符号链接（Windows junction），两边都要过 realpath 再比。 */
function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// 导出给测试用：发布链路的几个判断（版本倒退、附件内容比对、清单备份）
// 都是「错了就静默发坏包」的类型，必须有回归测试兜着。
export { compareVersions, attach, parseManifest, replaceManifest, verifyBundle, main };

if (invokedDirectly()) {
  main().catch((error) => {
    if (error?.cause?.code) console.error("底层请求错误", error.cause.code);
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
