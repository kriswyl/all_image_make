import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { ProjectItemKind, LocalProject, LocalProjectWithBoards } from "../shared/projects.js";
import { AppError } from "./app-error.js";
import { now, type DbRow } from "./db-row.js";

const projectColumns = "id, name, archived_at AS archivedAt";

const projectAssetIds = `WITH members AS (
  SELECT id, kind FROM conversations WHERE project_id = ? AND deleted_at IS NULL
), project_boards AS (
  SELECT boards.id FROM boards JOIN members ON boards.thread_conversation_id=members.id
), chat_refs(id) AS (
  SELECT m.asset_id FROM members JOIN messages m ON m.conversation_id=members.id
  WHERE members.kind='chat' AND m.asset_id IS NOT NULL
  UNION
  SELECT ref.value FROM members JOIN messages m ON m.conversation_id=members.id,
    json_each(CASE WHEN json_valid(m.asset_refs) THEN m.asset_refs ELSE '[]' END) AS ref
  WHERE members.kind='chat'
), project_assets(id) AS (
  SELECT a.id FROM members JOIN tasks t ON t.owner_conversation_id=members.id JOIN assets a ON a.task_id=t.id
  WHERE members.kind='board' OR t.origin<>'upload' OR a.id IN (SELECT id FROM chat_refs)
  UNION
  SELECT a.id FROM project_boards b JOIN board_tasks bt ON bt.board_id=b.id JOIN assets a ON a.task_id=bt.task_id
  UNION
  SELECT ba.asset_id FROM project_boards b JOIN board_assets ba ON ba.board_id=b.id
    JOIN assets a ON a.id=ba.asset_id JOIN tasks t ON t.id=a.task_id
  WHERE t.library_scope<>'conversation' OR t.owner_conversation_id IN (SELECT id FROM members)
  UNION
  SELECT a.id FROM chat_refs r JOIN assets a ON a.id=r.id JOIN tasks t ON t.id=a.task_id
  WHERE t.library_scope<>'conversation' OR t.owner_conversation_id IN (SELECT id FROM members)
)`;


export class ProjectRepository {
  constructor(private readonly db: DatabaseSync) {}

  private find(id: string): LocalProject | undefined {
    return this.db.prepare("SELECT " + projectColumns + " FROM local_projects WHERE id = ?").get(id) as LocalProject | undefined;
  }

  conversationProjectId(conversationId: string): string | undefined {
    const row = this.db.prepare("SELECT project_id FROM conversations WHERE id=? AND deleted_at IS NULL").get(conversationId) as DbRow | undefined;
    return row?.project_id == null ? undefined : String(row.project_id);
  }

  assetRows(projectId: string, options: { kind: "all" | "image" | "video" | "audio"; query: string; limit: number; offset: number }) {
    const { kind, query, limit, offset } = options;
    return this.db.prepare(`${projectAssetIds}
      SELECT a.* FROM project_assets p JOIN assets a ON a.id=p.id
      WHERE (a.mime_type LIKE 'image/%' OR a.mime_type LIKE 'video/%' OR a.mime_type LIKE 'audio/%')
        AND (?='all' OR a.mime_type LIKE ?)
        AND instr(lower(a.file_name || ' ' || a.title || ' ' || a.tags), ?) > 0
      ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?
    `).all(projectId, kind, kind + "/%", query.toLowerCase(), limit, offset) as DbRow[];
  }

  hasAssets(projectId: string, assetIds: string[]): boolean {
    const row = this.db.prepare(`${projectAssetIds}
      SELECT COUNT(*) AS matches FROM project_assets WHERE id IN (SELECT value FROM json_each(?))
    `).get(projectId, JSON.stringify(assetIds)) as { matches: number };
    return row.matches === new Set(assetIds).size;
  }

  requireActive(id: string) {
    const project = this.find(id);
    if (!project) throw new AppError("PROJECT_NOT_FOUND", "项目不存在", 404);
    if (project.archivedAt) throw new AppError("PROJECT_ARCHIVED", "项目已归档，请先恢复项目", 409);
  }

  list(): LocalProjectWithBoards[] {
    const rows = this.db.prepare("SELECT " + projectColumns + " FROM local_projects ORDER BY created_at DESC, id").all() as unknown as LocalProject[];
    const projects = new Map(rows.map(project => [project.id, { ...project, boards: [] } as LocalProjectWithBoards]));
    const boards = this.db.prepare(`
      SELECT boards.id, boards.title, conversations.project_id AS projectId
      FROM boards JOIN conversations ON conversations.id = boards.thread_conversation_id
      WHERE project_id IS NOT NULL AND conversations.deleted_at IS NULL
      ORDER BY boards.updated_at DESC
    `).all() as Array<{ id: string; title: string; projectId: string }>;
    for (const { id, title, projectId } of boards) projects.get(projectId)?.boards.push({ id, title });
    return [...projects.values()];
  }

  create(name: string): LocalProject {
    const id = randomUUID();
    const at = now();
    this.db.prepare("INSERT INTO local_projects (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)").run(id, name, at, at);
    return { id, name, archivedAt: null };
  }

  update(id: string, patch: { name?: string; archived?: boolean }): LocalProject {
    const project = this.find(id);
    if (!project) throw new AppError("PROJECT_NOT_FOUND", "项目不存在", 404);
    const at = now();
    const name = patch.name ?? project.name;
    const archivedAt = patch.archived == null ? project.archivedAt : patch.archived ? (project.archivedAt ?? at) : null;
    this.db.prepare("UPDATE local_projects SET name=?, archived_at=?, updated_at=? WHERE id=?").run(name, archivedAt, at, id);
    return { id, name, archivedAt };
  }

  assign(kind: ProjectItemKind, id: string, projectId: string | null) {
    if (projectId) this.requireActive(projectId);
    const chat = kind === "conversation";
    const target = chat ? "?" : "(SELECT thread_conversation_id FROM boards WHERE id=?)";
    const result = this.db.prepare(`
      UPDATE conversations SET project_id=?
      WHERE id=${target} AND kind=? AND deleted_at IS NULL AND workspace_id IS NULL
    `).run(projectId, id, chat ? "chat" : "board");
    if (!result.changes) throw new AppError("PROJECT_ITEM_NOT_FOUND", chat ? "找不到可移动的对话" : "找不到可移动的画布", 404);
    return { projectId };
  }
}
