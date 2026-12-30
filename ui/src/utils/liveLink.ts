import type { GridCell, GridTab, PatchHead } from "../types";
import { getModelKey } from "./fixtureColors.ts";
import { cellToken, formatHeadToken } from "./multiElement.ts";

/** The console prints the first section of a head as "131" or "131.1", depending on the grid: the same cell for us. */
const plainToken = (c: GridCell) => (c.elementNo === 1 ? String(c.headNo) : cellToken(c));

/** Identity of a layout: which head element stands where. Names, colours and levels do not count. */
export function layoutSignature(cells: readonly GridCell[], width: number, height: number): string {
  return `${width}x${height}|${cells
    .map((c) => `${c.x},${c.y}=${plainToken(c)}`)
    .sort()
    .join(";")}`;
}

/** MagicQ keeps the grid of group N in slot 100+N; free grids use their own number. 0 means "not linked". */
export function pushTargetOf(tab: Pick<GridTab, "groupNo" | "csvFileName">): number {
  if (tab.groupNo && tab.groupNo > 0) return 100 + tab.groupNo;
  const m = /^grid\s*(\d+)(?:\.csv)?$/i.exec((tab.csvFileName || "").trim());
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 5100 ? n : 0;
}

export type FollowDecision = "same" | "apply" | "conflict";

/**
 * What to do with a plan that came from MagicQ:
 *  - it matches what is here: nothing;
 *  - nobody touched the grid here since the last sync: take it;
 *  - both sides changed: ask, never overwrite somebody's work silently.
 */
export function decideFollow(local: string, lastSynced: string | null, incoming: string): FollowDecision {
  if (incoming === local) return "same";
  if (incoming === lastSynced) return "same";
  if (lastSynced === null) return "conflict";
  return local === lastSynced ? "apply" : "conflict";
}

/** Fills names, addresses and colours of plan cells from the patch. */
export function dressPlanCells(cells: readonly GridCell[], patch: readonly PatchHead[]): GridCell[] {
  const byHead = new Map<number, PatchHead>();
  for (const h of patch) if (!byHead.has(h.headNo)) byHead.set(h.headNo, h);
  return cells.map((c) => {
    const h = byHead.get(c.headNo);
    if (!h) return { ...c, missing: patch.length > 0 };
    return {
      ...c,
      dmx: h.dmx || c.dmx,
      modelName: getModelKey(h.name, h.type),
      role: h.role,
      label: `${formatHeadToken(h.headNo, c.elementNo)} ${h.name}`.trim(),
      duplicateHeadNo: h.duplicateHeadNo,
      missing: false,
    };
  });
}

/** A fresh patch from the console knows nothing about element counts: keep what was learned or set by hand. */
export function mergePatch(
  fresh: readonly PatchHead[],
  known: readonly PatchHead[],
  elementCounts: Readonly<Record<string, number>> = {}
): PatchHead[] {
  // Heads of one model have the same number of elements, so seeing one of them on a grid is enough.
  const byModel = new Map<string, number>();
  const note = (h: PatchHead, count: number) => {
    const model = getModelKey(h.name, h.type);
    byModel.set(model, Math.max(byModel.get(model) ?? 1, count));
  };
  // The number the console gave wins over anything guessed or typed in before.
  const told = new Set(fresh.filter((h) => (h.elementCount ?? 1) > 1).map((h) => getModelKey(h.name, h.type)));
  for (const h of known) if (!told.has(getModelKey(h.name, h.type))) note(h, h.elementCount ?? 1);
  for (const h of fresh) note(h, Math.max(h.elementCount ?? 1, elementCounts[String(h.headNo)] ?? 1));
  return fresh.map((h) => {
    const count = byModel.get(getModelKey(h.name, h.type)) ?? 1;
    return count > 1 ? { ...h, elementCount: count } : { ...h };
  });
}

export function samePatch(a: readonly PatchHead[], b: readonly PatchHead[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((h, i) => {
    const o = b[i];
    return (
      h.headNo === o.headNo &&
      h.dmx === o.dmx &&
      h.name === o.name &&
      h.type === o.type &&
      (h.elementCount ?? 1) === (o.elementCount ?? 1) &&
      Boolean(h.multiElement) === Boolean(o.multiElement)
    );
  });
}

/** The same fixtures and elements, wherever they stand. */
export function sameHeads(a: readonly GridCell[], b: readonly GridCell[]): boolean {
  const tokens = (cells: readonly GridCell[]) => cells.map(plainToken).sort().join(" ");
  return tokens(a) === tokens(b);
}

interface PlanShape {
  width: number;
  height: number;
  cells: GridCell[];
}

/**
 * Under the grid MagicQ prints the selected heads that are not on it, as extra rows with nothing to mark them.
 * They are packed from the left without gaps. Tells whether everything below `height` can be such a list.
 */
export function isSpareTail(plan: PlanShape, height: number): boolean {
  if (height < 1 || plan.height <= height) return false;
  const tail = plan.cells.filter((c) => c.y > height).sort((a, b) => a.y - b.y || a.x - b.x);
  if (tail.length === 0 || tail[tail.length - 1].y !== plan.height) return false;
  if (tail.some((c, i) => (c.y - height - 1) * plan.width + c.x !== i + 1)) return false;
  const above = new Set(plan.cells.filter((c) => c.y <= height).map((c) => c.headNo));
  return tail.every((c) => !above.has(c.headNo));
}

/** The plan without the list of spare heads, when the size of the grid is known. */
export function withoutSpares<T extends PlanShape>(plan: T, known: Pick<PlanShape, "width" | "height"> | undefined): T {
  if (!known || known.width !== plan.width) return plan;
  // With something selected the console may also add just one blank row.
  const blankRow = plan.height === known.height + 1 && plan.cells.every((c) => c.y <= known.height);
  if (!blankRow && !isSpareTail(plan, known.height)) return plan;
  return { ...plan, height: known.height, cells: plan.cells.filter((c) => c.y <= known.height) };
}

/** The last row may be spare heads and nothing here can tell. */
export const maybeSpares = (plan: PlanShape, known: Pick<PlanShape, "width" | "height"> | undefined): boolean =>
  !(known && known.width === plan.width && known.height === plan.height) && isSpareTail(plan, plan.height - 1);
