import { SelectField } from "../ui/SelectMenu";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { MAX_PROJECT_NAME, type LocalProject } from "../../shared/projects";

type MoveOptions = { currentProjectId?: string; projects: LocalProject[]; onMove: (projectId: string | null) => Promise<void> };

export function ProjectDialog({ title, name = "", move, onSave, onClose }: {
  title: string;
  name?: string;
  move?: MoveOptions;
  onSave?: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const headingId = useId();
  const fieldId = useId();
  const dialog = useRef<HTMLFormElement>(null);
  const pending = useRef(false);
  const [value, setValue] = useState(move ? (move.currentProjectId ?? "") : name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const activeProjects = move?.projects.filter(project => !project.archivedAt || project.id === move.currentProjectId) ?? [];
  const valid = move ? value !== (move.currentProjectId ?? "") : Boolean(value.trim());

  useEffect(() => {
    const opener = document.activeElement;
    const field = dialog.current?.querySelector<HTMLElement>("input,[aria-haspopup='listbox']");
    field?.focus();
    if (field instanceof HTMLInputElement) field.select();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current || !valid) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (move) await move.onMove(value || null);
      else await onSave?.(value.trim());
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败，请重试");
      setBusy(false);
    } finally { pending.current = false; }
  }

  return createPortal(
    <div className="modal-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget && !pending.current) onClose();
    }}>
      <form ref={dialog} className="modal narrow" role="dialog" aria-modal="true" aria-labelledby={headingId} aria-busy={busy}
        onSubmit={event => void submit(event)} onKeyDown={event => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (!pending.current) onClose();
          }
          if (event.key !== "Tab") return;
          const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input:enabled,button:enabled"));
          const first = fields[0], last = fields.at(-1);
          if (!first || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }}>
        <div className="modal-header"><h2 id={headingId}>{title}</h2></div>
        <div className="modal-body">
          <label className="field" htmlFor={fieldId}>
            <span>{move ? "目标项目" : "项目名称"}</span>
            {move ? (
              <SelectField ariaLabel="目标项目" id={fieldId} value={value} onChange={selected => setValue(selected)} disabled={busy}>
                <option value="">不归入项目</option>
                {activeProjects.map(project => (
                  <option key={project.id} value={project.id} disabled={Boolean(project.archivedAt)}>{project.name}{project.archivedAt ? "（已归档）" : ""}</option>
                ))}
              </SelectField>
            ) : <input id={fieldId} value={value} maxLength={MAX_PROJECT_NAME} required disabled={busy}
              onChange={event => setValue(event.target.value)} />}
          </label>
          {move && !activeProjects.some(project => !project.archivedAt) ? <p className="modal-lead">可在对话侧栏新建项目。</p> : null}
          {error ? <p className="form-error" role="alert">{error}</p> : null}
        </div>
        <div className="modal-footer">
          <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>取消</button>
          <button type="submit" className="primary-button" disabled={busy || !valid}>{busy ? "正在保存…" : move ? "移动" : "保存"}</button>
        </div>
      </form>
    </div>, document.body,
  );
}
