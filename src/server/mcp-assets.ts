import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { AppDatabase, AssetRow } from "./db.js";
import type { McpPolicy } from "../shared/local-mcp.js";
import { assetAbsolutePath, writeThumbnail } from "./vision.js";
import { matchesImageSignature, type ReferenceImageUpload } from "./tasks.js";
import { validateReferenceMedia } from "./reference-video.js";
import { AppError } from "./app-error.js";

export function deny(message: string): never { throw new AppError("MCP_INPUT", message, 400); }

const formats = new Map(Object.entries({
  ".png": "image/png", ".jpeg": "image/jpeg", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg",
  ".wav": "audio/wav", ".m4a": "audio/mp4",
}));

export function ownedAsset(db: AppDatabase, id: string, scope: string, policy: McpPolicy) {
  const asset = db.getAsset(id);
  const task = asset && db.getTaskRow(asset.taskId);
  if (!asset || !task || task.libraryScope !== "public" || (!policy.library && task.agentOperationId !== scope)) {
    deny("找不到素材或没有访问权限");
  }
  return asset;
}

export function describeAsset(db: AppDatabase, asset: AssetRow) {
  return { assetId: asset.id, mimeType: asset.mimeType, fileName: asset.fileName, title: asset.title,
    path: assetAbsolutePath(db, asset), duration: asset.duration, bytes: asset.byteSize, clipId: asset.remoteClipId || undefined };
}

export async function mediaFile(file: string, mimeType: string) {
  const stat = await fs.lstat(file);
  const max = mimeType.startsWith("video/") ? 100 : mimeType.startsWith("image/") ? 20 : 15;
  if (!stat.isFile() || stat.size > max * 1024 ** 2 || stat.nlink !== 1) deny("文件过大或不是普通文件");
  const buffer = await fs.readFile(file);
  const upload = { buffer, mimetype: mimeType, originalname: path.basename(file) };
  if (mimeType.startsWith("image/")) {
    if (!matchesImageSignature(buffer, mimeType as ReferenceImageUpload["mimeType"])) deny("图片格式不符");
  } else validateReferenceMedia(upload, mimeType.startsWith("video/") ? "video" : "audio");
  return upload;
}

export async function folder(policy: McpPolicy) {
  const dir = policy.directory;
  if (!policy.files || !path.isAbsolute(dir) || path.parse(dir).root === dir || dir.startsWith("\\\\") || dir.startsWith("//")
    || path.relative(dir, await fs.realpath(dir)) || !(await fs.stat(dir)).isDirectory()) deny("请先在语布授权本地目录");
  return dir;
}

export async function importAsset(db: AppDatabase, policy: McpPolicy, scope: string, relative: string) {
  const dir = await folder(policy);
  if (/^[/\\]|[:\0]/.test(relative) || relative.split(/[/\\]/).includes("..")) deny("请传入授权目录下的相对路径");
  const source = path.resolve(dir, relative);
  const real = await fs.realpath(source);
  if (path.relative(source, real) || !path.relative(dir, real) || path.relative(dir, real).startsWith("..")) deny("不支持链接或越界路径");
  const ext = path.extname(source).toLowerCase();
  const mimeType = formats.get(ext) ?? deny("仅支持 PNG、JPEG、WebP、MP4、MOV、MP3、M4A、WAV");
  const { buffer } = await mediaFile(real, mimeType);
  const id = randomUUID(), taskId = randomUUID(), baseDir = db.assetsDir;
  const fileName = id + ext;
  const target = path.join(baseDir, fileName);
  await fs.writeFile(target, buffer, { flag: "wx" });
  try {
    const thumbPath = mimeType.startsWith("image/") ? await writeThumbnail(db, id, buffer) : "";
    db.createTask({ id: taskId, channelId: "", model: "", prompt: path.basename(source),
      input: {}, origin: "upload", libraryScope: "public", status: "succeeded", agentOperationId: scope });
    db.insertAsset({ id, taskId, fileName, baseDir, mimeType, thumbPath, title: path.basename(source),
      relativePath: fileName, byteSize: buffer.length, sha256: createHash("sha256").update(buffer).digest("hex") });
    return describeAsset(db, db.getAsset(id)!);
  } catch (error) {
    if (db.getTaskRow(taskId)) db.deleteTask(taskId);
    await fs.unlink(target).catch(() => {});
    throw error;
  }
}

export async function exportAsset(db: AppDatabase, policy: McpPolicy, asset: AssetRow) {
  const dir = await folder(policy);
  const source = assetAbsolutePath(db, asset) ?? deny("素材文件已失效");
  const ext = path.extname(source).toLowerCase();
  if (!/^[.](png|jpe?g|webp|avif|gif|mp4|mov|webm|mp3|wav|flac|ogg|aac|m4a)$/.test(ext)) deny("无法导出此格式");
  const target = path.join(dir, asset.id + ext);
  await fs.copyFile(source, target, fs.constants.COPYFILE_EXCL);
  return { path: target };
}
