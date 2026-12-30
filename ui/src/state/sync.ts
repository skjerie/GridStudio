import type { GridProject, GridTab } from "../types";
import { followKeys } from "../utils/gridOps.ts";
import type { HistoryEntry } from "../utils/history.ts";
import { activeTab, liveSelection, withGrids, type Snapshot, type Studio } from "./studio.ts";

/**
 * One show is often open on the PC and on a tablet at once. Each keeps the last state both agreed on (`base`), so what
 * was done on the other device can be told apart from what was done here and nobody writes over the other.
 */

/** Which tab is open belongs to the device, and the rest of these only mirror that tab. */
const OWN = new Set(["grids", "activeGridId", "width", "height", "cells", "subgroups", "csvFileName", "showId", "version"]);

/** The PC writes empty fields that the page leaves out, so those count as equal. */
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v === null || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (x === null || x === undefined || x === "" || x === 0 || x === false || (Array.isArray(x) && x.length === 0)) continue;
    out[k] = canon(x);
  }
  return out;
}
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(canon(a)) === JSON.stringify(canon(b));

const settingsOf = (...projects: GridProject[]) =>
  [...new Set(projects.flatMap((p) => Object.keys(p)))].filter((k) => !OWN.has(k)) as (keyof GridProject)[];

/** Whether something was done here since `base`. */
export function isDirty(base: GridProject, mine: GridProject): boolean {
  if (base === mine) return false;
  const a = base.grids!;
  const b = mine.grids!;
  return (
    base.activeGridId !== mine.activeGridId ||
    a.length !== b.length ||
    a.some((g, i) => g !== b[i]) ||
    settingsOf(base, mine).some((k) => base[k] !== mine[k])
  );
}

/**
 * Takes over what another device saved. Grid by grid: one changed only there comes in, one changed here stays, and if
 * both changed the same grid at the same moment, the one here stays. The returned base is what the other side has now.
 */
export function takeRemote(s: Studio, base: GridProject, theirs: GridProject): { studio: Studio; base: GridProject } {
  const was = new Map(base.grids!.map((g) => [g.id, g]));
  const mine = new Map(s.project.grids!.map((g) => [g.id, g]));
  const known = new Set(theirs.grids!.map((g) => g.id));
  /** What came from there; null: closed there. */
  const swap = new Map<string, GridTab | null>();
  const grids: GridTab[] = [];
  const agreed: GridTab[] = [];
  for (const g of theirs.grids!) {
    const b = was.get(g.id);
    const m = mine.get(g.id);
    const t = b && same(b, g) ? b : g;
    if (m && (m === b ? t === b : true)) {
      grids.push(m);
      agreed.push(m !== b && same(m, t) ? m : t);
      continue;
    }
    agreed.push(t);
    if (!m && t === b) continue; // Closed here.
    grids.push(t);
    swap.set(t.id, t);
  }
  for (const m of s.project.grids!) {
    if (known.has(m.id)) continue;
    if (was.get(m.id) === m) swap.set(m.id, null);
    else grids.push(m);
  }
  if (grids.length === 0) grids.push(...agreed);

  const settings: Record<string, unknown> = {};
  const agreedSettings: Record<string, unknown> = {};
  let fresh = swap.size > 0;
  for (const k of settingsOf(base, s.project, theirs)) {
    const t = same(theirs[k], base[k]) ? base[k] : theirs[k];
    const touched = s.project[k] !== base[k];
    agreedSettings[k] = t;
    settings[k] = touched ? s.project[k] : t;
    if (settings[k] !== s.project[k]) fresh = true;
  }
  const showId = s.project.showId || theirs.showId;
  const open = grids.some((g) => g.id === s.project.activeGridId) ? s.project.activeGridId! : theirs.activeGridId!;
  const newBase = { ...withGrids({ ...base, ...agreedSettings, showId } as GridProject, agreed, open), activeGridId: open };
  if (!fresh && showId === s.project.showId) return { studio: s, base: newBase };

  const before = activeTab(s.project);
  const project = withGrids({ ...s.project, ...settings, showId } as GridProject, grids, open);
  const after = activeTab(project);
  return {
    studio: {
      project,
      selection:
        after.id !== before.id ? [] : after === before ? s.selection : liveSelection(followKeys(s.selection, before.cells, after.cells), after.cells),
      history: swap.size === 0 ? s.history : rebase(s.history, swap, grids),
    },
    base: newBase,
  };
}

/** Undo takes back only what was done here: the grids that came from the other device are put into every step. */
function rebase(h: Studio["history"], swap: Map<string, GridTab | null>, current: readonly GridTab[]): Studio["history"] {
  const steps = (list: HistoryEntry<Snapshot>[]) =>
    list.map((e) => {
      const kept = e.value.grids.filter((g) => swap.get(g.id) !== null).map((g) => swap.get(g.id) ?? g);
      const have = new Set(kept.map((g) => g.id));
      const added = [...swap.values()].filter((g): g is GridTab => g !== null && !have.has(g.id));
      const grids = [...kept, ...added];
      const open = grids.find((g) => g.id === e.value.activeGridId);
      return { ...e, value: { ...e.value, grids, selection: open ? liveSelection(e.value.selection, open.cells) : [] } };
    });
  const equal = (a: readonly GridTab[], b: readonly GridTab[]) => a.length === b.length && a.every((g) => b.includes(g));
  // A step whose grid was replaced has nothing left to take back.
  const past = steps(h.past);
  const future = steps(h.future);
  return {
    past: past.filter((e, i) => !equal(e.value.grids, past[i + 1]?.value.grids ?? current)),
    future: future.filter((e, i) => !equal(e.value.grids, i > 0 ? future[i - 1].value.grids : current)),
    lastAt: 0,
  };
}
