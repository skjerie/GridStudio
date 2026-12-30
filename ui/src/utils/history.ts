/** Undo/redo over immutable snapshots. Edits with the same label made in quick succession count as one step. */

export interface HistoryEntry<T> {
  value: T;
  /** What the step did; shown in the tooltip of Undo and Redo. */
  label: string;
}

export interface History<T> {
  past: HistoryEntry<T>[];
  future: HistoryEntry<T>[];
  lastAt: number;
}

export const HISTORY_LIMIT = 100;
export const COALESCE_MS = 700;

export function emptyHistory<T>(): History<T> {
  return { past: [], future: [], lastAt: 0 };
}

/** Records the state from before an edit. */
export function record<T>(h: History<T>, before: T, label: string, now: number): History<T> {
  const last = h.past[h.past.length - 1];
  if (last && last.label === label && now - h.lastAt < COALESCE_MS && h.future.length === 0) {
    return { ...h, lastAt: now };
  }
  return {
    past: [...h.past, { value: before, label }].slice(-HISTORY_LIMIT),
    future: [],
    lastAt: now,
  };
}

export function undo<T>(h: History<T>, current: T): { history: History<T>; value: T; label: string } | null {
  const last = h.past[h.past.length - 1];
  if (!last) return null;
  return {
    history: {
      past: h.past.slice(0, -1),
      future: [{ value: current, label: last.label }, ...h.future],
      lastAt: 0,
    },
    value: last.value,
    label: last.label,
  };
}

export function redo<T>(h: History<T>, current: T): { history: History<T>; value: T; label: string } | null {
  const next = h.future[0];
  if (!next) return null;
  return {
    history: {
      past: [...h.past, { value: current, label: next.label }],
      future: h.future.slice(1),
      lastAt: 0,
    },
    value: next.value,
    label: next.label,
  };
}
