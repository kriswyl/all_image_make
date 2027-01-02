import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../src/server/app.js";
import { sharpJpegPreview, withImageWork } from "../src/server/image-derivatives.js";
import { warmLargePreview, ensureThumbnail } from "../src/server/vision.js";

it("generates reusable derivatives without changing the original, preserves alpha, and repairs a corrupt thumbnail", async () => {
  const dataDir = await fs.mkdtemp(path.resolve(".derivative-test-"));
  const { app, context: { db } } = createApp({ dataDir });
  try {
    const original = await sharp({ create: { width: 2400, height: 1200, channels: 4, background: "#ff000080" } }).png().toBuffer();
    const originalPath = path.join(db.assetsDir, "original.png");
    await fs.writeFile(originalPath, original);
    db.createTask({ id: "task", channelId: "", model: "", prompt: "", input: {}, origin: "upload", status: "succeeded" });
    db.insertAsset({ id: "alpha", taskId: "task", fileName: "original.png", relativePath: "original.png", baseDir: db.assetsDir,
      mimeType: "image/png", sha256: "alpha", byteSize: original.length, thumbPath: "alpha.jpg" });
    const thumbPath = path.join(db.thumbsDir, "alpha.jpg");
    await fs.writeFile(thumbPath, "not a JPEG");
    const asset = db.getAsset("alpha")!;
    await warmLargePreview(db, asset, originalPath);
    expect(await sharp(thumbPath).metadata()).toMatchObject({ width: 512, height: 256 });
    await fs.writeFile(thumbPath, "damaged again");
    expect(await Promise.all([ensureThumbnail(db, asset), ensureThumbnail(db, asset)])).toEqual(["alpha.jpg", "alpha.jpg"]);
    expect(await sharp(thumbPath).metadata()).toMatchObject({ width: 512, height: 256, format: "jpeg" });
    const preview = await request(app).get("/api/assets/alpha/preview").expect("Content-Type", /webp/).expect(200)
      .buffer(true).parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => done(null, Buffer.concat(chunks)));
      });
    expect(await sharp(preview.body).metadata()).toMatchObject({ width: 2048, height: 1024, hasAlpha: true });
    expect((await request(app).get("/api/assets/alpha/dimensions").expect(200)).body.data).toEqual({ width: 2400, height: 1200 });
    expect(await fs.readFile(originalPath)).toEqual(original);

    await fs.unlink(thumbPath);
    let unblock!: () => void;
    const worker = withImageWork(() => new Promise<void>(resolve => { unblock = resolve; }));
    const pending = ensureThumbnail(db, asset);
    try { db.deletePublicAsset("alpha"); }
    finally { await Promise.resolve(); unblock(); await worker; }
    expect(await pending).toBeNull();
    expect(await fs.readdir(db.thumbsDir)).toEqual([]);
  } finally {
    db.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

it("refuses invalid or oversized raster headers without decoding", async () => {
  expect(await sharpJpegPreview(Buffer.from("invalid"), 512, 80)).toBeNull();
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "red" } }).png().toBuffer();
  png.writeUInt32BE(11_000, 16);
  png.writeUInt32BE(11_000, 20);
  expect(await sharpJpegPreview(png, 512, 80)).toBeNull();
});
