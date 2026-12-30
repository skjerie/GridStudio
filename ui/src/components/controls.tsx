import React, { useEffect, useRef, useState } from "react";

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "key" | "lamp" | "rec" | "quiet";
  icon?: React.ReactNode;
  on?: boolean;
};

/** A console key. `lamp` is the one main action of a place, `rec` arms recording. */
export const Button: React.FC<ButtonProps> = ({ tone = "key", icon, on, className = "", children, ...rest }) => (
  <button
    type="button"
    className={`btn btn-${tone} ${on ? "is-on" : ""} ${children ? "" : "btn-icon"} ${className}`}
    aria-pressed={on}
    {...rest}
  >
    {icon}
    {children && <span>{children}</span>}
  </button>
);

export interface Choice<T extends string> {
  value: T;
  label: string;
  title?: string;
}

export function Segmented<T extends string>({
  value, options, onChange, label, wide,
}: {
  value: T;
  options: Choice<T>[];
  onChange: (v: T) => void;
  label: string;
  wide?: boolean;
}) {
  return (
    <div className={`segmented ${wide ? "wide" : ""}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export const Toggle: React.FC<{
  checked: boolean;
  onChange: (on: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}> = ({ checked, onChange, label, hint, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    className="toggle"
    disabled={disabled}
    onClick={() => onChange(!checked)}
  >
    <span className="toggle-track" aria-hidden="true" />
    <span className="toggle-text">
      {label}
      {hint && <small>{hint}</small>}
    </span>
  </button>
);

export const Stepper: React.FC<{
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  label: string;
  /** Shown instead of the minimum, e.g. "все" for "no limit". */
  zero?: string;
}> = ({ value, onChange, min = 0, max = 9999, label, zero }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  const commit = () => {
    if (draft === null) return;
    const n = parseInt(draft, 10);
    setDraft(null);
    if (Number.isFinite(n) && clamp(n) !== value) onChange(clamp(n));
  };
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`${label}: меньше`} disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>
        −
      </button>
      <input
        inputMode="numeric"
        aria-label={label}
        value={draft ?? (zero && value === min ? zero : String(value))}
        onFocus={(e) => {
          setDraft(String(value));
          // select() would pull the focus back if it has already moved on to the grid.
          const input = e.target;
          requestAnimationFrame(() => document.activeElement === input && input.select());
        }}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          else if (e.key === "Escape") {
            setDraft(null);
            e.currentTarget.blur();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const n = clamp((parseInt(draft ?? "", 10) || value) + (e.key === "ArrowUp" ? 1 : -1));
            setDraft(String(n));
            onChange(n);
          }
        }}
      />
      <button type="button" aria-label={`${label}: больше`} disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>
        +
      </button>
    </div>
  );
};

export const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => (
  <div className="field">
    <div className="field-label">
      {label}
      {hint && <small>{hint}</small>}
    </div>
    {children}
  </div>
);

export const Section: React.FC<{ title: string; action?: React.ReactNode; children: React.ReactNode }> = ({
  title, action, children,
}) => (
  <section className="section">
    <header>
      <h3>{title}</h3>
      {action}
    </header>
    {children}
  </section>
);

/** Modal dialog on the native element: focus trap, Escape and backdrop come with it. */
export const Dialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; narrow?: boolean }> = ({
  title, onClose, children, narrow,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${narrow ? "narrow" : ""}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <Button tone="quiet" aria-label="Закрыть" onClick={onClose} icon={<span aria-hidden="true">✕</span>} />
        </header>
        {children}
      </div>
    </dialog>
  );
};

/** How a multi-element fixture goes on the grid. */
export const WholeChoice: React.FC<{ whole: boolean; sections: number; onChange: (whole: boolean) => void }> = ({ whole, sections, onChange }) => (
  <Segmented
    label="Как ставить мультиприбор"
    value={whole ? "whole" : "sections"}
    onChange={(v) => onChange(v === "whole")}
    options={[
      { value: "sections", label: "по секциям", title: `Каждая секция в своей клетке, клеток на прибор: ${sections}` },
      { value: "whole", label: "целиком", title: "Весь прибор в одной клетке" },
    ]}
  />
);
