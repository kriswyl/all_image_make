import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../src/server/app";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

it("项目素材聚合画布上传与已发送的对话附件，支持同项目复用与移动", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yubu-project-materials-"));
  const { app, context } = createApp({ dataDir: dir });
  const db = context.db;
  const api = request(app);
  try {
    const project = db.projects.create("产品图");
    const other = db.projects.create("另一个项目");
    const create = async (name: string, projectId?: string) =>
      (await api.post("/api/boards").send({ title: name, projectId }).expect(201)).body.data;
    const from = await create("来源画布", project.id);
    const dest = await create("目标画布", project.id);
    const unrelated = await create("别的画布", other.id);
    const independent = await create("独立画布");
    expect(from.projectId).toBe(project.id);
    const uploadBoard = async (id: string, name: string) =>
      (await api.post("/api/boards/" + id + "/assets").attach("file", png, name).expect(201)).body.data;
    const referenced = await uploadBoard(from.id, "source-design.png");
    const external = await uploadBoard(unrelated.id, "other.png");
    const shared = await uploadBoard(independent.id, "global.png");
    const convo = db.createConversation({ title: "项目对话", brainChannelId: "fixture", brainModel: "mock",
      videoConfirmPolicy: "auto_only", visionEnabled: true, verbatimPrompt: false, projectId: project.id });
    const attachments = "/api/conversations/" + convo.id + "/uploads";
    const sent = (await api.post(attachments).attach("images", png, "sent.png").expect(201)).body.data.uploadedAssetIds[0];
    const staged = (await api.post(attachments + "?staged=1").attach("images", png, "draft.png").expect(201)).body.data.uploadedAssetIds[0];
    const projectAssets = (id: string) => "/api/boards/" + id + "/project-assets";
    const list = async (id: string) => {
      const { items } = (await api.get(projectAssets(id)).expect(200)).body.data;
      return items.map((item: { id: string }) => item.id);
    };
    expect(await list(dest.id)).toEqual(expect.arrayContaining([referenced.id, sent]));
    expect(await list(dest.id)).toHaveLength(2);
    const page = (await api.get(projectAssets(dest.id)).query({ limit: 1 }).expect(200)).body.data;
    const next = (await api.get(projectAssets(dest.id)).query({ limit: 1, offset: 1 }).expect(200)).body.data;
    expect(page.hasMore).toBe(true);
    expect(next.hasMore).toBe(false);
    expect(page.items[0].id).not.toBe(next.items[0].id);
    await api.post(projectAssets(dest.id) + "/insert").send({ items: [{ assetId: sent }, { assetId: staged }] }).expect(403);
    expect((await api.get("/api/boards/" + dest.id)).body.data.doc.nodes).toHaveLength(0);
    await api.post("/api/boards/" + dest.id + "/assets/" + staged + "/link").expect(403);
    expect(await list(unrelated.id)).toEqual([external.id]);
    await api.get(projectAssets(independent.id)).expect(404);
    expect((await api.get(projectAssets(dest.id)).query({ q: "SOURCE-design", kind: "image", limit: 1 }).expect(200)).body.data)
      .toMatchObject({ items: [{ id: referenced.id, title: "source-design.png" }], hasMore: false });
    const library = (await api.get("/api/library").query({ mode: "assets", limit: 30 }).expect(200)).body.data.items
      .flatMap((task: { assets: Array<{ id: string }> }) => task.assets.map(asset => asset.id));
    expect(library).toContain(shared.id);
    expect(library).not.toContain(referenced.id);
    await api.post(projectAssets(dest.id) + "/insert").send({ items: [{ assetId: external.id }] }).expect(403);
    for (const assetId of [staged, external.id]) {
      await api.post("/api/boards/" + dest.id + "/bridge/assets").send({ items: [{ assetId }] }).expect(403);
    }
    await api.post("/api/boards/" + unrelated.id + "/assets/" + referenced.id + "/link").expect(403);
    await api.post("/api/boards/" + dest.id + "/assets/" + sent + "/link").expect(200);
    db.appendMessage({ conversationId: convo.id, role: "user", content: "使用这张图", assetRefs: [staged] });
    expect(await list(dest.id)).toContain(staged);
    const result = await api.post(projectAssets(dest.id) + "/insert")
      .send({ items: [{ assetId: referenced.id }, { assetId: sent }] }).expect(200);
    expect(result.body.data.board.doc.nodes.map((node: { assetId: string }) => node.assetId)).toEqual([referenced.id, sent]);
    expect(await list(dest.id)).toHaveLength(3);

    await api.patch("/api/projects/assignments/board/" + dest.id).send({ projectId: other.id }).expect(200);
    expect(await list(dest.id)).toEqual([external.id]);
    const moved = (await api.get("/api/boards/" + dest.id).expect(200)).body.data;
    expect(moved.projectId).toBe(other.id);
    expect(moved.doc.nodes.map((node: { assetId: string }) => node.assetId)).toEqual([referenced.id, sent]);
  } finally {
    db.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it("旧数据库升级后可归档项目、创建及移动对话和画布，重启后保留归属和原有内容", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yubu-projects-"));
  let server = createApp({ dataDir: dir });
  try {
    let api = request(server.app);
    const brain = (await api.post("/api/channels").send({
      name: "Fixture", baseUrl: "http://127.0.0.1:1", adapterType: "openai-chat",
      authType: "none", authHeaderName: "", secretEnv: "", endpoint: "/chat",
      models: ["mock"], allowPrivateNetwork: true, enabled: true,
    }).expect(201)).body.data;
    const old = (await api.post("/api/conversations").send({ title: "已有对话", brainChannelId: brain.id }).expect(201)).body.data;
    server.context.db.appendMessage({ conversationId: old.id, role: "user", content: "原来的内容" });
    const oldBoard = (await api.post("/api/boards").send({ title: "已有画布" }).expect(201)).body.data;
    server.context.db.close();
    const legacy = new DatabaseSync(path.join(dir, "app.db"));
    try { legacy.exec("DROP INDEX conversations_project_idx; ALTER TABLE conversations DROP COLUMN project_id; DROP TABLE local_projects"); }
    finally { legacy.close(); }

    server = createApp({ dataDir: dir });
    api = request(server.app);
    expect((await api.get("/api/projects")).body.data).toEqual([]);
    await api.post("/api/projects").send({ name: "   " }).expect(400);
    const first = (await api.post("/api/projects").send({ name: " 产品宣传 " }).expect(201)).body.data;
    const second = (await api.post("/api/projects").send({ name: "品牌素材" }).expect(201)).body.data;
    expect(first.name).toBe("产品宣传");
    const chat = (await api.post("/api/conversations").send({ projectId: first.id }).expect(201)).body.data;
    const board = (await api.post("/api/boards").send({ projectId: first.id }).expect(201)).body.data;
    await api.post("/api/conversations").send({ projectId: second.id }).expect(201);
    await api.post("/api/conversations").send({}).expect(201);
    await api.get("/api/conversations/" + chat.id).expect(200);

    const assignment = "/api/projects/assignments/";
    await api.patch(assignment + "conversation/" + old.id).send({ projectId: second.id }).expect(200);
    await api.patch(assignment + "board/" + oldBoard.id).send({ projectId: second.id }).expect(200);
    await api.patch(assignment + "conversation/" + board.threadId).send({ projectId: second.id }).expect(404);
    await api.patch("/api/projects/" + first.id).send({ name: "宣传片", archived: true }).expect(200);
    await api.post("/api/boards").send({ projectId: first.id }).expect(409);
    await api.post("/api/conversations").send({ projectId: first.id }).expect(409);
    await api.patch(assignment + "board/" + oldBoard.id).send({ projectId: first.id }).expect(409);
    const archived = (await api.get("/api/projects").expect(200)).body.data.find((project: { id: string }) => project.id === first.id);
    expect(archived).toMatchObject({ name: "宣传片", archivedAt: expect.any(String), boards: [{ id: board.id }] });
    await api.patch("/api/projects/" + first.id).send({ archived: false }).expect(200);
    await api.patch(assignment + "board/" + board.id).send({ projectId: null }).expect(200);

    server.context.db.close();
    server = createApp({ dataDir: dir });
    api = request(server.app);
    const persisted = (await api.get("/api/projects").expect(200)).body.data;
    expect(persisted.find((project: { id: string }) => project.id === first.id)).toMatchObject({ archivedAt: null, boards: [] });
    expect(persisted.find((project: { id: string }) => project.id === second.id)).toMatchObject({ boards: [{ id: oldBoard.id, title: "已有画布" }] });
    expect(server.context.db.getConversation(old.id)?.projectId).toBe(second.id);
    expect(server.context.db.listMessages(old.id)[0]?.content).toBe("原来的内容");
    expect(server.context.db.getConversation(board.threadId)?.projectId).toBeUndefined();
    expect(server.context.db.getBoardRecord(oldBoard.id)?.threadId).toBe(oldBoard.threadId);
  } finally {
    server.context.db.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
