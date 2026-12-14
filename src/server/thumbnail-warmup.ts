import { stat } from "node:fs/promises";
import type { AppDatabase } from "./db.js";
import { assetAbsolutePath, ensureThumbnail, thumbAbsolutePath } from "./vision.js";

const PAGE_SIZE = 8;
const START_DELAY_MS = 15_000;
const PAGE_DELAY_MS = 1_000;

async function isFile(file: string | null) {
  return file !== null && (await stat(file).catch(() => null))?.isFile();
}

/** 启动后只扫一轮。串行处理，上一页结束后再计时，避免解码任务堆积。 */
export function startThumbnailWarmup(db: AppDatabase): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout;
  const inactive = () => stopped || db.isClosed;

  function schedule(beforeRowid: number | null, delay: number) {
    timer = setTimeout(() => {
      void runPage(beforeRowid).catch(error => {
        if (!inactive()) console.warn("缩略图预热中止", error);
      });
    }, delay);
    timer.unref();
  }

  async function runPage(beforeRowid: number | null) {
    if (inactive()) return;
    const { ids, nextRowid } = db.listThumbnailPage(beforeRowid, PAGE_SIZE);
    for (const id of ids) {
      if (inactive()) return;
      const asset = db.getAsset(id);
      if (!asset) continue;
      if (asset.thumbPath && await isFile(thumbAbsolutePath(db, asset.thumbPath))) continue;
      if (inactive()) return;
      if (!await isFile(assetAbsolutePath(db, asset))) continue;
      if (inactive()) return;
      try {
        await ensureThumbnail(db, asset);
      } catch (error) {
        if (!inactive()) console.warn("缩略图预热失败", id, error);
      }
    }
    if (!inactive() && nextRowid !== null) schedule(nextRowid, PAGE_DELAY_MS);
  }

  schedule(null, START_DELAY_MS);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
