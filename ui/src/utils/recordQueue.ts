import type { GridCell, OccupiedGroup, SubgroupDef } from "../types";
import { cellToken, pickHeads } from "./multiElement.ts";
import type { PickUnit } from "./gridOps.ts";

export interface RecordJob {
  label: string;
  cells: GridCell[];
  unit: PickUnit;
  subgroupId?: string;
  segmentId?: string;
}

const sigOf = (g: OccupiedGroup) => `${g.name}|${g.count}`;

export function groupsBaseline(groups: readonly OccupiedGroup[]): Map<number, string> {
  return new Map(groups.map((g) => [g.id, sigOf(g)]));
}

/**
 * Finds the slot the operator has just recorded into. The console shows only name and count, so the one
 * whose count fits wins; if several changed and none fits, it is not our business to guess.
 */
export function findRecorded(
  before: ReadonlyMap<number, string>,
  after: readonly OccupiedGroup[],
  headCount: number
): OccupiedGroup | null {
  const changed = after.filter((g) => before.get(g.id) !== sigOf(g));
  const fitting = changed.filter((g) => g.count === headCount);
  if (fitting.length === 1) return fitting[0];
  return changed.length === 1 ? changed[0] : null;
}

/** A saved selection that remembers exact elements when the job was about elements. */
export function subgroupOf(job: Pick<RecordJob, "cells" | "unit" | "label">, id: string, groupNo = 0): SubgroupDef {
  const { headNos, headTokens } = pickHeads(job.cells, job.unit);
  const dmx = new Map(job.cells.map((c) => [headTokens ? cellToken(c) : String(c.headNo), c.dmx]));
  return {
    id,
    name: job.label,
    groupNo,
    orderMode: "selection",
    headNos,
    ...(headTokens ? { headTokens } : {}),
    dmxKeys: (headTokens ?? headNos.map(String)).map((t) => dmx.get(t) ?? ""),
    enabled: true,
  };
}

/** Writes the caught group number into the saved selections, reusing the entry the job came from. */
export function bindRecorded(list: readonly SubgroupDef[], job: RecordJob, group: OccupiedGroup, id: string): SubgroupDef[] {
  // The console shows an unnamed group as "G30", which says less than our own label.
  const name = group.name === `G${group.id}` ? "" : group.name;
  const fresh = subgroupOf({ ...job, label: name || job.label || `Группа ${group.id}` }, id, group.id);
  const same = list.find(
    (s) => s.id === job.subgroupId || (!job.subgroupId && s.groupNo === group.id)
  );
  // A slot belongs to one selection: recording over it frees the old owner.
  const freed = list.map((s) => (s.groupNo === group.id && s !== same ? { ...s, groupNo: 0 } : s));
  if (!same) return [...freed, fresh];
  return freed.map((s) => (s === same ? { ...fresh, id: s.id, orderMode: s.orderMode } : s));
}
