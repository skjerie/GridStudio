import type { GridCell } from "../types";
import type { GroupMembers } from "../state/studio.ts";
import { cellsOfTokens } from "./multiElement.ts";

/**
 * Which console groups make up this selection exactly. Selecting groups instead of heads is what lets
 * MagicQ spread an effect "within groups". Returns nothing unless the groups cover the selection fully,
 * without overlaps and without extra heads.
 */
export function groupsCovering(
  selection: readonly GridCell[],
  groups: Iterable<GroupMembers>
): GroupMembers[] {
  const wanted = new Set(selection.map((c) => c.headNo));
  if (wanted.size === 0) return [];
  const order = new Map<number, number>();
  selection.forEach((c, i) => {
    if (!order.has(c.headNo)) order.set(c.headNo, i);
  });

  const inside: { g: GroupMembers; heads: Set<number>; first: number }[] = [];
  for (const g of groups) {
    // A group of single elements is not the same as the whole fixtures.
    if (g.headTokens?.some((t) => t.includes("."))) continue;
    const heads = new Set(g.headNos);
    if (heads.size === 0 || [...heads].some((h) => !wanted.has(h))) continue;
    inside.push({ g, heads, first: Math.min(...[...heads].map((h) => order.get(h)!)) });
  }
  const cover = (bigger: 1 | -1) => {
    const taken = new Set<number>();
    const out: typeof inside = [];
    const list = [...inside].sort(
      (a, b) => bigger * (b.heads.size - a.heads.size) || a.first - b.first || a.g.id - b.g.id
    );
    // A group of one head says nothing about the way the rig is divided: only as a last resort.
    for (const c of [...list.filter((x) => x.heads.size > 1), ...list.filter((x) => x.heads.size === 1)]) {
      if ([...c.heads].some((h) => taken.has(h))) continue;
      c.heads.forEach((h) => taken.add(h));
      out.push(c);
    }
    return taken.size === wanted.size ? out.sort((a, b) => a.first - b.first).map((c) => c.g) : [];
  };
  // The small groups are the ones a tap picks on the grid; the big ones only when the small do not add up.
  const small = cover(-1);
  return small.length > 0 ? small : cover(1);
}

export function cellsOfGroup(cells: readonly GridCell[], g: GroupMembers): GridCell[] {
  return cellsOfTokens(cells, g.headNos, g.headTokens);
}
