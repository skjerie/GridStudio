import type { GridCell, GridProject, GridTab } from "../types";
import { decideFollow, layoutSignature } from "../utils/liveLink.ts";
import { emptyHistory, record, redo, undo, type History } from "../utils/history.ts";
import { followKeys } from "../utils/gridOps.ts";
import { dedupeAndMergeCells } from "../utils/multiElement.ts";
import { remapSegmentsForCells } from "../utils/segmentOrder.ts";

/** Everything Undo brings back: all grids, which one is open, and what was selected. */
export interface Snapshot {
  grids: GridTab[];
  activeGridId: string;
  selection: string[];
}

export interface Studio {
  project: GridProject;
  selection: string[];
  history: History<Snapshot>;
}

export type TabEdit = { tab: GridTab; selection?: string[] };
export type TabEditor = (tab: GridTab, project: GridProject) => TabEdit | null;

export const newId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

export function stripCsvExt(name: string): string {
  return name.replace(/\.csv$/i, "").trim() || "Grid";
}

export function ensureCsvExt(name: string): string {
  const clean = name.trim() || "grid1";
  return /\.csv$/i.test(clean) ? clean : `${clean}.csv`;
}

export const DEFAULT_GRID: GridTab = {
  id: "grid-1",
  name: "Сетка 1",
  width: 16,
  height: 10,
  csvFileName: "grid1.csv",
  cells: [],
  subgroups: [],
  segments: [],
};

export const DEFAULT_PROJECT: GridProject = {
  version: 1,
  width: DEFAULT_GRID.width,
  height: DEFAULT_GRID.height,
  magicQUrl: "http://127.0.0.1:8080",
  showDir: "",
  csvFileName: DEFAULT_GRID.csvFileName,
  patch: [],
  cells: [],
  subgroups: [],
  grids: [DEFAULT_GRID],
  activeGridId: DEFAULT_GRID.id,
  osc: {
    host: "auto",
    oscPort: 8000,
    crepPort: 6553,
    transport: "osc_rpc",
    clearCommand: "03H",
    selectHeadTemplate: "01,{head}H",
    recordGroupTemplate: "",
    cmdDelayMs: 20,
    groupDelayMs: 220,
    protectedMin: 1,
    protectedMax: 100,
    allowOverwriteOccupied: false,
  },
};

/** The top-level width/height/cells mirror the open grid: older versions and the C# side read them. */
export function withGrids(project: GridProject, grids: GridTab[], activeGridId?: string): GridProject {
  const active = grids.find((g) => g.id === (activeGridId ?? project.activeGridId)) ?? grids[0];
  return {
    ...project,
    grids,
    activeGridId: active.id,
    width: active.width,
    height: active.height,
    csvFileName: active.csvFileName,
    cells: active.cells,
    subgroups: active.subgroups,
  };
}

/** Repairs whatever came from disk: old one-grid projects, missing fields, duplicate heads. */
export function normalizeProject(raw: GridProject): GridProject {
  const source: Partial<GridTab>[] =
    Array.isArray(raw.grids) && raw.grids.length > 0
      ? raw.grids
      : [
          {
            id: raw.activeGridId || "grid-1",
            name: stripCsvExt(raw.csvFileName || "grid1.csv"),
            width: raw.width,
            height: raw.height,
            csvFileName: raw.csvFileName,
            cells: raw.cells,
            subgroups: raw.subgroups,
          },
        ];
  const grids = source.map((g, i): GridTab => {
    const width = Math.max(1, g.width || DEFAULT_GRID.width);
    const height = Math.max(1, g.height || DEFAULT_GRID.height);
    const csvFileName = ensureCsvExt(g.csvFileName || g.name || `grid${i + 1}`);
    return {
      ...g,
      id: g.id || newId("grid"),
      name: g.name?.trim() || stripCsvExt(csvFileName),
      width,
      height,
      csvFileName,
      cells: dedupeAndMergeCells([], g.cells || [], width, height),
      subgroups: g.subgroups || [],
      segments: Array.isArray(g.segments) ? g.segments : [],
    };
  });
  // Virtual dimmer rows are not fixtures.
  const patch = (raw.patch || []).filter((h) => (h.name || "").trim().toLowerCase() !== "vdim");
  return withGrids({ ...DEFAULT_PROJECT, ...raw, osc: { ...DEFAULT_PROJECT.osc, ...raw.osc }, patch }, grids);
}

export function openStudio(raw: GridProject): Studio {
  return { project: normalizeProject(raw), selection: [], history: emptyHistory() };
}

export function activeTab(project: GridProject): GridTab {
  const grids = project.grids!;
  return grids.find((g) => g.id === project.activeGridId) ?? grids[0];
}

const snapshot = (s: Studio): Snapshot => ({
  grids: s.project.grids!,
  activeGridId: s.project.activeGridId!,
  selection: s.selection,
});

/** Drops keys that point at nothing after the cells changed under the selection. */
export function liveSelection(selection: string[], cells: readonly GridCell[]): string[] {
  const have = new Set(cells.map((c) => `${c.x},${c.y}`));
  return selection.every((k) => have.has(k)) ? selection : selection.filter((k) => have.has(k));
}

/** Edits the open grid as one undoable step. Returning null means "nothing changed". */
export function editTab(s: Studio, label: string, now: number, edit: TabEditor): Studio {
  const before = activeTab(s.project);
  const result = edit(before, s.project);
  if (!result) return s;
  let { tab } = result;
  if (tab === before) return result.selection ? { ...s, selection: result.selection } : s;
  if (tab.cells !== before.cells && tab.segments === before.segments && before.segments?.length) {
    tab = { ...tab, segments: remapSegmentsForCells(before.segments, before.cells, tab.cells) };
  }
  return {
    project: withGrids(s.project, s.project.grids!.map((g) => (g.id === before.id ? tab : g))),
    selection: result.selection ?? liveSelection(s.selection, tab.cells),
    history: record(s.history, snapshot(s), label, now),
  };
}

/** Changes the set of grids (add, remove, duplicate, rename) as one undoable step. */
export function editGrids(
  s: Studio,
  label: string,
  now: number,
  edit: (grids: GridTab[], activeId: string) => { grids: GridTab[]; activeId?: string }
): Studio {
  const { grids, activeId } = edit(s.project.grids!, s.project.activeGridId!);
  if (grids.length === 0) return s;
  const project = withGrids(s.project, grids, activeId);
  return {
    project,
    selection: project.activeGridId === s.project.activeGridId ? s.selection : [],
    history: record(s.history, snapshot(s), label, now),
  };
}

export function openTab(s: Studio, id: string): Studio {
  if (id === s.project.activeGridId || !s.project.grids!.some((g) => g.id === id)) return s;
  return { ...s, project: withGrids(s.project, s.project.grids!, id), selection: [] };
}

/** Settings, patch and other things that Undo must not touch. */
export function patchProject(s: Studio, change: (p: GridProject) => GridProject): Studio {
  const project = change(s.project);
  return project === s.project ? s : { ...s, project };
}

type Step = ReturnType<typeof undo<Snapshot>>;

/** The grid a step would change while another one is open. Opening and closing tabs does not count. */
function elsewhere(s: Studio, step: Step): string | null {
  const now = s.project.grids!;
  if (!step || step.value.grids.length !== now.length) return null;
  const then = new Map(step.value.grids.map((g) => [g.id, g]));
  if (now.some((g) => !then.has(g.id))) return null;
  const changed = now.filter((g) => then.get(g.id) !== g);
  return changed.length > 0 && changed.every((g) => g.id !== s.project.activeGridId) ? changed[0].id : null;
}

/** A grid must not change, or go to the console, unseen: the first press opens it, the next one takes the step. */
function restore(s: Studio, step: Step): Studio {
  if (!step) return s;
  const away = elsewhere(s, step);
  if (away) return openTab(s, away);
  return {
    project: withGrids(s.project, step.value.grids, step.value.activeGridId),
    selection: step.value.selection,
    history: step.history,
  };
}

export const undoStudio = (s: Studio): Studio => restore(s, undo(s.history, snapshot(s)));
export const redoStudio = (s: Studio): Studio => restore(s, redo(s.history, snapshot(s)));

const MIRROR_ID = "grid-live";

export const signatureOf = (tab: GridTab) => layoutSignature(tab.cells, tab.width, tab.height);

export interface IncomingPlan {
  width: number;
  height: number;
  cells: GridCell[];
}

function withPlan(tab: GridTab, plan: IncomingPlan): GridTab {
  const next = { ...tab, width: plan.width, height: plan.height, cells: plan.cells };
  if (tab.segments?.length) next.segments = remapSegmentsForCells(tab.segments, tab.cells, plan.cells);
  next.syncedSig = signatureOf(next);
  return next;
}

export type FollowOutcome = "same" | "applied" | "conflict";

/**
 * Takes the grid that is open on the console into the mirror tab, creating the tab the first time.
 * The console is the source here, so this is not an undo step. If the tab was edited here and the console
 * changed too, nothing is touched unless `force` says which side wins.
 */
export function followPlan(s: Studio, plan: IncomingPlan, force = false): { studio: Studio; outcome: FollowOutcome } {
  const grids = s.project.grids!;
  const mirror = grids.find((g) => g.mirror);
  if (!mirror) {
    const tab = withPlan(
      { ...DEFAULT_GRID, id: MIRROR_ID, name: "Живая сетка", csvFileName: "live.csv", mirror: true },
      plan
    );
    return {
      studio: { ...s, project: withGrids(s.project, [...grids, tab], tab.id), selection: [] },
      outcome: "applied",
    };
  }
  const incoming = layoutSignature(plan.cells, plan.width, plan.height);
  const local = signatureOf(mirror);
  const decision =
    force || (mirror.cells.length === 0 && plan.cells.length > 0)
      ? "apply"
      : decideFollow(local, mirror.syncedSig ?? null, incoming);
  if (decision === "conflict") return { studio: s, outcome: "conflict" };
  if (decision === "same") {
    if (incoming !== local || mirror.syncedSig === incoming) return { studio: s, outcome: "same" };
    const tab = { ...mirror, syncedSig: incoming };
    return {
      studio: { ...s, project: withGrids(s.project, grids.map((g) => (g === mirror ? tab : g))) },
      outcome: "same",
    };
  }
  const tab = withPlan(mirror, plan);
  const isOpen = s.project.activeGridId === mirror.id;
  return {
    studio: {
      ...s,
      project: withGrids(s.project, grids.map((g) => (g === mirror ? tab : g))),
      selection: isOpen ? followKeys(s.selection, mirror.cells, tab.cells) : s.selection,
    },
    outcome: "applied",
  };
}

/** "Keep mine": the console's current grid is taken note of, but the one here stays. */
export function keepLocal(s: Studio, plan: IncomingPlan): Studio {
  const syncedSig = layoutSignature(plan.cells, plan.width, plan.height);
  return {
    ...s,
    project: withGrids(
      s.project,
      s.project.grids!.map((g) => (g.mirror ? { ...g, syncedSig } : g))
    ),
  };
}

/** Who is in a MagicQ group, as far as this project knows. The console's web pages give only name and count. */
export interface GroupMembers {
  id: number;
  name: string;
  headNos: number[];
  headTokens?: string[];
}

export function knownGroups(grids: readonly GridTab[]): Map<number, GroupMembers> {
  const out = new Map<number, GroupMembers>();
  for (const g of grids) {
    for (const s of g.subgroups) {
      if (s.groupNo > 0 && s.headNos.length > 0 && !out.has(s.groupNo)) {
        out.set(s.groupNo, { id: s.groupNo, name: s.name, headNos: s.headNos, headTokens: s.headTokens });
      }
    }
  }
  for (const g of grids) {
    if (g.groupNo && g.groupNo > 0 && g.cells.length > 0 && !out.has(g.groupNo)) {
      out.set(g.groupNo, { id: g.groupNo, name: g.name, headNos: [...new Set(g.cells.map((c) => c.headNo))] });
    }
  }
  return out;
}
