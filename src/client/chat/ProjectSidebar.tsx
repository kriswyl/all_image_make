import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Archive, ArchiveRestore, ChevronDown, Ellipsis, Folder, FolderOpen, LayoutGrid, PenLine, Plus, SquarePen } from "lucide-react";
import type { LocalProjectWithBoards } from "../../shared/projects";
import type { SidebarConversation } from "./ConversationSidebar";

export type ProjectSidebarProps = {
  projects: LocalProjectWithBoards[];
  active: boolean;
  filter: string;
  conversations: SidebarConversation[];
  renderConversation: (item: SidebarConversation) => ReactNode;
  onCreate: () => void;
  onRename: (project: LocalProjectWithBoards) => void;
  onArchive: (project: LocalProjectWithBoards) => void;
  onCreateConversation: (id: string) => void;
  onCreateBoard: (id: string) => void;
  onSelectBoard: (id: string) => void;
};

export function ProjectSidebar({ projects, active, filter, conversations, renderConversation, onCreate, onRename, onArchive,
  onCreateConversation, onCreateBoard, onSelectBoard }: ProjectSidebarProps) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ projectId: string; trigger: HTMLButtonElement } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const menuProject = active && menu ? projects.find(project => project.id === menu.projectId) : undefined;

  useLayoutEffect(() => {
    const panel = menuRef.current;
    if (!menu || !menuProject || !panel) return;
    const anchor = menu.trigger.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    panel.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`;
    const top = anchor.bottom + height + 12 <= window.innerHeight ? anchor.bottom + 5 : anchor.top - height - 5;
    panel.style.top = `${Math.max(8, top)}px`;
    panel.querySelector("button")?.focus({ preventScroll: true });
  }, [menu, menuProject]);

  useEffect(() => {
    if (!active) setMenu(null);
  }, [active]);

  useEffect(() => {
    if (!menu) return;
    function closeOutside(event: MouseEvent) {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !menu?.trigger.contains(event.target)) setMenu(null);
    }
    const close = () => setMenu(null);
    document.addEventListener("mousedown", closeOutside);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  function closeMenu(restoreFocus = false) {
    if (restoreFocus) menu?.trigger.focus({ preventScroll: true });
    setMenu(null);
  }
  const search = filter.trim().toLowerCase();
  const archived = projects.filter(project => project.archivedAt);

  function renderProject(project: LocalProjectWithBoards) {
    const chats = conversations.filter(item => item.projectId === project.id);
    const boards = project.boards.filter(board => !search || board.title.toLowerCase().includes(search));
    if (search && !chats.length && !boards.length && !project.name.toLowerCase().includes(search)) return null;
    const open = Boolean(search) || !collapsed.includes(project.id);
    const actionsOpen = menuProject?.id === project.id;
    return (
      <section key={project.id} className="sidebar-workspace">
        <div className="sidebar-workspace-heading">
          <button type="button" className="sidebar-workspace-toggle" aria-expanded={open} data-tooltip={project.name}
            onClick={() => {
              closeMenu();
              setCollapsed(current => open ? [...new Set([...current, project.id])] : current.filter(id => id !== project.id));
            }}>
            <ChevronDown className={open ? "" : "is-collapsed"} size={14} />
            {open ? <FolderOpen size={17} /> : <Folder size={17} />}
            <span>{project.name}</span>
          </button>
          <button type="button" className="sidebar-conv-more" aria-label={`项目操作 ${project.name}`} aria-expanded={actionsOpen}
            aria-haspopup="menu" aria-controls={actionsOpen ? menuId : undefined}
            onClick={event => setMenu(actionsOpen ? null : { projectId: project.id, trigger: event.currentTarget })}><Ellipsis size={16} /></button>
        </div>
        {open && (chats.length || boards.length) ? <div className="sidebar-workspace-chats">
          {chats.map(renderConversation)}
          {boards.map(board => (
            <div key={board.id} className="sidebar-conv">
              <button type="button" className="sidebar-conv-main" aria-label={`打开画布 ${board.title}`} onClick={() => onSelectBoard(board.id)}>
                <LayoutGrid size={15} />
                <span className="sidebar-conv-title">{board.title}</span>
              </button>
            </div>
          ))}
        </div> : null}
      </section>
    );
  }

  return <>
    <div className="sidebar-group-title sidebar-workspace-label">
      <span>项目</span>
      <button type="button" className="sidebar-group-add" aria-label="新建项目" data-tooltip="新建项目" onClick={onCreate}>
        <Plus size={16} strokeWidth={1.8} />
      </button>
    </div>
    {projects.filter(project => !project.archivedAt).map(renderProject)}
    {archived.length ? <details className="sidebar-archived-projects" open={search ? true : undefined}>
      <summary>已归档项目</summary>
      {archived.map(renderProject)}
    </details> : null}
    {menuProject ? createPortal(
      <div ref={menuRef} id={menuId} className="sidebar-conv-menu sidebar-project-menu" role="menu" aria-label={`项目操作 ${menuProject.name}`}
        onKeyDown={event => {
          if (event.key === "Escape" || event.key === "Tab") {
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
            closeMenu(true);
            return;
          }
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || !items.length) return;
          event.preventDefault();
          const current = items.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
            : (current + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
          items[next]?.focus({ preventScroll: true });
        }}>
        {menuProject.archivedAt ? (
          <button type="button" role="menuitem" onClick={() => { closeMenu(true); onArchive(menuProject); }}><ArchiveRestore size={15} />恢复项目</button>
        ) : <>
          <button type="button" role="menuitem" onClick={() => { closeMenu(true); onCreateConversation(menuProject.id); }}><SquarePen size={15} />新建对话</button>
          <button type="button" role="menuitem" onClick={() => { closeMenu(true); onCreateBoard(menuProject.id); }}><LayoutGrid size={15} />新建画布</button>
          <div role="separator" />
          <button type="button" role="menuitem" onClick={() => { closeMenu(true); onRename(menuProject); }}><PenLine size={15} />重命名项目</button>
          <button type="button" role="menuitem" onClick={() => { closeMenu(true); onArchive(menuProject); }}><Archive size={15} />归档项目</button>
        </>}
      </div>, document.body,
    ) : null}
  </>;
}
