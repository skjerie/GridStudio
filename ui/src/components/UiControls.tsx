import React, { useEffect, useRef, useState } from "react";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface CustomSelectProps<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  width?: number | string;
}

export function CustomSelect<T extends string>({
  value,
  options,
  onChange,
  className = "",
  width,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div
      ref={rootRef}
      className={`cselect ${open ? "open" : ""} ${className}`}
      style={width !== undefined ? { width } : undefined}
    >
      <button
        type="button"
        className="cselect-trigger"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="cselect-val">{current?.label ?? value}</span>
        <span className="cselect-chev">▾</span>
      </button>
      {open && (
        <div className="cselect-menu">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                className={`cselect-opt ${active ? "active" : ""}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span>{opt.label}</span>
                {active && <span className="cselect-check">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    className={`toggle-wrap ${checked ? "on" : ""}`}
    onClick={() => onChange(!checked)}
  >
    <span className="toggle-track">
      <span className="toggle-thumb" />
    </span>
    {label && <span className="toggle-lbl">{label}</span>}
  </button>
);

interface NumberStepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  width?: number;
  suffix?: string;
}

export const NumberStepper: React.FC<NumberStepperProps> = ({
  value,
  onChange,
  min = 0,
  max = 99999,
  step = 1,
  width = 40,
  suffix,
}) => {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed)) {
      const next = clamp(parsed);
      onChange(next);
      setDraft(String(next));
    } else {
      setDraft(String(value));
    }
  };

  return (
    <div className="nstep">
      <button
        type="button"
        className="nstep-btn"
        onClick={() => onChange(clamp(value - step))}
        disabled={value <= min}
        tabIndex={-1}
      >
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        className="nstep-input"
        style={{ width }}
        value={draft}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          const n = parseInt(v, 10);
          if (Number.isFinite(n) && n >= min && n <= max) {
            onChange(n);
          }
        }}
        onBlur={() => commit(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(draft);
        }}
      />
      {suffix && <span className="nstep-sfx">{suffix}</span>}
      <button
        type="button"
        className="nstep-btn"
        onClick={() => onChange(clamp(value + step))}
        disabled={value >= max}
        tabIndex={-1}
      >
        +
      </button>
    </div>
  );
};
