import { Info } from "lucide-react";
import { useId } from "react";
import { SelectMenu, type SelectOption } from "./SelectMenu";
import "./parameter-panel.css";

type Field = { label: string; help?: string; disabled?: boolean } & (
  | { kind: "select"; value: string; options: SelectOption[]; onChange: (value: string) => void }
  | { kind: "switch"; value: boolean; onChange: (value: boolean) => void }
  | { kind: "number"; value: number | string | undefined; min: number; max: number; step?: number; placeholder?: string; onChange: (value: number | undefined) => void }
);

function ParameterRow({ field }: { field: Field }) {
  const id = useId();
  return <div className="parameter-row">
    <div className="parameter-label">
      <label htmlFor={id}>{field.label}</label>
      {field.help ? <button type="button" className="parameter-help" data-tooltip={field.help} aria-label={field.help}><Info size={13} /></button> : null}
    </div>
    {field.kind === "select" ? <SelectMenu id={id} ariaLabel={field.label} className="parameter-select"
      value={field.value} options={field.options} onChange={field.onChange} disabled={field.disabled} minWidth={112} />
      : field.kind === "switch" ? <button type="button" id={id} className="parameter-switch" role="switch"
        aria-label={field.label} aria-checked={field.value} disabled={field.disabled} onClick={() => field.onChange(!field.value)} />
      : <input className="parameter-number" type="number" id={id} min={field.min} max={field.max} step={field.step ?? 1}
        value={field.value ?? ""} placeholder={field.placeholder} disabled={field.disabled}
        onChange={event => field.onChange(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : undefined)} />}
  </div>;
}

export function ParameterFields({ fields }: { fields: Field[] }) {
  return fields.map(field => <ParameterRow key={field.label} field={field} />);
}
