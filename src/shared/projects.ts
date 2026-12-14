export const MAX_PROJECT_NAME = 80;

export type ProjectItemKind = "conversation" | "board";

export interface LocalProject {
  id: string;
  name: string;
  archivedAt: string | null;
}

export interface LocalProjectWithBoards extends LocalProject {
  boards: Array<{ id: string; title: string }>;
}
