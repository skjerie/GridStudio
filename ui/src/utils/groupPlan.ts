import type { GridCell, OccupiedGroup, SegmentDef } from "../types";
import type { GroupMembers } from "../state/studio.ts";
import { cellsOfGroup, groupsCovering } from "./groupMatch.ts";
import { getSegmentOrderedCells } from "./segmentOrder.ts";

export type GroupPlan = { ok: true; groups: { id: number; name: string }[] } | { ok: false; why: string };

const keyOf = (c: { x: number; y: number }) => `${c.x},${c.y}`;

/**
 * What goes to the console from a route. Nothing picked: the whole route. Something picked: only that,
 * still in the order of the route; heads outside the route follow at the end.
 */
export function outgoingCells(ordered: readonly GridCell[], picked: readonly GridCell[]): GridCell[] {
  if (picked.length === 0) return [...ordered];
  const want = new Map(picked.map((c) => [keyOf(c), c]));
  const out = ordered.filter((c) => want.delete(keyOf(c)));
  return [...out, ...want.values()];
}

/**
 * The console groups that stand for the cells being sent, in the order to select them. Says why when it cannot
 * be done: sending something else instead would leave the operator with a selection they did not ask for.
 */
export function planGroups(input: {
  cells: readonly GridCell[];
  /** The stretches of the route, or nothing when the order is a plain wave. */
  segments: readonly SegmentDef[] | null;
  known: Iterable<GroupMembers>;
  /** What the console has right now; empty when it has not been read. */
  live: readonly OccupiedGroup[];
  /** Groups the operator picked by their tiles: when they make up the cells, they are the answer. */
  chosen?: readonly number[];
}): GroupPlan {
  const { cells, segments, live } = input;
  const sent = new Set(cells.map(keyOf));
  let groups: { id: number; name: string }[] = [];

  const parts = segments?.filter((s) => s.cellKeys.some((k) => sent.has(k))) ?? [];
  const inParts = new Set(parts.flatMap((s) => s.cellKeys));
  const wholeParts = parts.length > 0 && parts.every((s) => s.cellKeys.every((k) => sent.has(k))) && cells.every((c) => inParts.has(keyOf(c)));
  if (wholeParts) {
    const bare = parts.filter((s) => !s.groupId);
    if (bare.length > 0) return { ok: false, why: `Без группы: ${bare.map((s) => `«${s.name}»`).join(", ")}. Запиши участок или впиши номер группы.` };
    groups = parts.map((s) => ({ id: s.groupId!, name: s.name }));
  } else {
    const known = [...input.known];
    const heads = new Set(cells.map((c) => c.headNo));
    const chosen = (input.chosen ?? []).map((id) => known.find((g) => g.id === id)).filter((g): g is GroupMembers => Boolean(g));
    const union = new Set(chosen.flatMap((g) => g.headNos));
    const same = union.size === heads.size && [...heads].every((h) => union.has(h));
    groups = (same ? chosen : groupsCovering(cells, known)).map((g) => ({ id: g.id, name: g.name }));
    if (groups.length === 0) return { ok: false, why: "Это выделение не складывается из записанных групп целиком. Запиши его группой или отправь головами." };
  }

  groups = groups.filter((g, i) => groups.findIndex((x) => x.id === g.id) === i);
  if (live.length > 0) {
    const there = new Set(live.map((g) => g.id));
    const gone = groups.filter((g) => !there.has(g.id));
    if (gone.length > 0) {
      return { ok: false, why: `На пульте пусто: ${gone.map((g) => `группа ${g.id} «${g.name}»`).join(", ")}. Поправь номер или запиши заново.` };
    }
  }
  return { ok: true, groups };
}

/**
 * Picking by groups: a touched head stands for its whole group. On a route that is its stretch, otherwise the
 * smallest known group it belongs to. A head without a group stays by itself.
 */
export function widenToGroups(
  cells: readonly GridCell[],
  keys: readonly string[],
  segments: readonly SegmentDef[] | null,
  known: Iterable<GroupMembers>
): string[] {
  const at = new Map(cells.map((c) => [keyOf(c), c]));
  const groups = [...known]
    .filter((g) => !g.headTokens?.some((t) => t.includes(".")))
    .sort((a, b) => Number(a.headNos.length === 1) - Number(b.headNos.length === 1) || a.headNos.length - b.headNos.length || a.id - b.id);
  const out = new Set<string>();
  for (const k of keys) {
    const c = at.get(k);
    if (!c || out.has(k)) continue;
    const seg = segments?.find((s) => s.cellKeys.includes(k));
    const group = seg ? undefined : groups.find((g) => g.headNos.includes(c.headNo));
    const whole = seg
      ? getSegmentOrderedCells([...cells], seg)
      : group ? cellsOfGroup(cells, group) : cells.filter((x) => x.headNo === c.headNo);
    for (const w of whole) out.add(keyOf(w));
  }
  return [...out];
}

export type GroupState = "ok" | "missing" | "reordered";

/** Whether a stretch still matches the group recorded from it. */
export function groupStateOf(
  groupId: number,
  heads: readonly number[],
  known: ReadonlyMap<number, GroupMembers>,
  live: readonly OccupiedGroup[]
): GroupState {
  if (live.length > 0 && !live.some((g) => g.id === groupId)) return "missing";
  const was = known.get(groupId)?.headNos;
  if (was && was.join() !== [...new Set(heads)].join()) return "reordered";
  return "ok";
}
