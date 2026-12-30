import type { GridCell, PatchHead } from "../types";
import { cellKeyOf, insertCells, MAX_GRID, type GridEdit, type GridState } from "./gridOps.ts";
import { formatHeadToken } from "./multiElement.ts";

export const DIFFERENT_SECTIONS =
  "У приборов выбраны разные секции. MagicQ берёт удалённо только одинаковые, поэтому на пульте ничего не изменилось.";

export type CountOf = (headNo: number) => number;

/** How many sections a head has: what the patch says or, failing that, the highest one standing on the grid. */
export function sectionCounts(patch: readonly PatchHead[], cells: readonly GridCell[]): CountOf {
  const counts = new Map<number, number>();
  const note = (headNo: number, n: number) => counts.set(headNo, Math.max(counts.get(headNo) ?? 1, n));
  for (const h of patch) note(h.headNo, h.elementCount ?? 1);
  for (const c of cells) note(c.headNo, c.elementNo);
  return (headNo) => counts.get(headNo) ?? 1;
}

/**
 * The console keeps one section mask for everything that is selected, so each head must get exactly its own sections
 * out of that mask. A section the head does not have is ignored: a bar of 18 and a strobe of 4 can go whole together.
 * Returns the tokens to send, or null when the heads need different sections.
 */
export function maskedTokens(tokens: readonly string[], countOf: CountOf): string[] | null {
  const byHead = new Map<number, Set<number>>();
  for (const t of tokens) {
    const [head, element] = t.split(".").map(Number);
    if (!byHead.has(head)) byHead.set(head, new Set());
    if (element > 0) byHead.get(head)!.add(element);
  }
  const mask = [...new Set([...byHead.values()].flatMap((s) => [...s]))].sort((a, b) => a - b);
  if (mask.length === 0) return [...tokens];
  const out: string[] = [];
  for (const [head, own] of byHead) {
    const count = Math.max(countOf(head), ...own);
    if (own.size === 0) {
      if (count > 1) return null;
      out.push(String(head));
      continue;
    }
    if (mask.some((e) => e <= count && !own.has(e))) return null;
    for (const e of mask) out.push(`${head}.${e}`);
  }
  return out;
}

const byHeadOf = (cells: readonly GridCell[]) => {
  const map = new Map<number, GridCell[]>();
  for (const c of cells) map.set(c.headNo, [...(map.get(c.headNo) ?? []), c]);
  return map;
};

/** Multi-element heads that stand on the grid with fewer cells than they have sections. */
export function foldedHeads(cells: readonly GridCell[], countOf: CountOf): number[] {
  return [...byHeadOf(cells)].filter(([head, own]) => own.length < countOf(head)).map(([head]) => head);
}

const asElement = (c: GridCell, elementNo: number, x: number, y: number): GridCell => ({
  ...c,
  x,
  y,
  elementNo,
  label: c.label.replace(/^\d+(\.\d+)?/, formatHeadToken(c.headNo, elementNo)),
});

interface Body {
  cell: GridCell;
  x: number;
  y: number;
  right: number;
  bottom: number;
}

const bodiesOf = (cells: readonly GridCell[], wanted: ReadonlySet<number>): Body[] =>
  [...byHeadOf(cells)]
    .filter(([head]) => wanted.has(head))
    .map(([, own]) => ({
      cell: own.reduce((a, b) => (b.elementNo < a.elementNo ? b : a)),
      x: Math.min(...own.map((c) => c.x)),
      y: Math.min(...own.map((c) => c.y)),
      right: Math.max(...own.map((c) => c.x)),
      bottom: Math.max(...own.map((c) => c.y)),
    }));

/**
 * New places for columns (or rows) of bodies whose size changes: the order and the empty cells between them stay.
 * `ends` are the last cells the bodies take now, `size` is what a line needs from now on.
 */
function moveLines(at: readonly number[], ends: readonly number[], size: (line: number) => number): Map<number, number> {
  const lines = [...new Set(at)].sort((a, b) => a - b);
  const place = new Map<number, number>();
  let next = lines[0];
  let end = lines[0] - 1;
  for (const line of lines) {
    next += Math.max(0, line - end - 1);
    place.set(line, next);
    next += size(line);
    at.forEach((a, i) => {
      if (a === line) end = Math.max(end, ends[i]);
    });
  }
  return place;
}

/**
 * Turns heads into bodies with all their sections. When there is room they grow where they stand; otherwise the columns
 * (or rows) move apart just enough, so heads stay in the same order and in line with each other.
 */
export function unfoldHeads(from: GridState, heads: readonly number[], countOf: CountOf, axis: "x" | "y"): GridEdit | null {
  // Bodies that lie the other way are gathered first, or their old length would stay as a gap.
  const grid = foldHeads(from, heads) ?? from;
  const bodies = bodiesOf(grid.cells, new Set(heads.filter((h) => countOf(h) > 1)));
  if (bodies.length === 0) return null;
  const n = (b: Body) => countOf(b.cell.headNo);
  const grow = (list: readonly Body[]) =>
    list.flatMap((b) =>
      Array.from({ length: n(b) }, (_, i) => asElement(b.cell, i + 1, b.x + (axis === "x" ? i : 0), b.y + (axis === "y" ? i : 0)))
    );

  const own = new Set(bodies.map((b) => b.cell.headNo));
  const rest = new Set(grid.cells.filter((c) => !own.has(c.headNo)).map(cellKeyOf));
  const here = grow(bodies);
  const free = new Set(here.map(cellKeyOf)).size === here.length && here.every((c) => !rest.has(cellKeyOf(c)));
  if (free && here.every((c) => c.x <= MAX_GRID && c.y <= MAX_GRID)) return insertCells(grid, here);

  const at = bodies.map((b) => b[axis]);
  const place = moveLines(at, at, (line) => Math.max(...bodies.filter((b) => b[axis] === line).map(n)));
  const spread = grow(bodies.map((b) => ({ ...b, [axis]: place.get(b[axis])! })));
  const side = axis === "x" ? "width" : "height";
  const margin = grid[side] - Math.max(...grid.cells.map((c) => c[axis]));
  const size = Math.min(MAX_GRID, Math.max(grid[side], Math.max(...spread.map((c) => c[axis])) + margin));
  return insertCells({ ...grid, [side]: size }, spread);
}

/** Back to one cell per head. When nothing else stands on the grid, the heads also move back together. */
export function foldHeads(grid: GridState, heads: readonly number[]): GridEdit | null {
  const bodies = bodiesOf(grid.cells, new Set(heads));
  if (bodies.every((b) => b.x === b.right && b.y === b.bottom && b.cell.elementNo === 0)) return null;
  const alone = bodies.length === byHeadOf(grid.cells).size;
  const one = () => 1;
  const px = alone ? moveLines(bodies.map((b) => b.x), bodies.map((b) => b.right), one) : null;
  const py = alone ? moveLines(bodies.map((b) => b.y), bodies.map((b) => b.bottom), one) : null;
  const cells = bodies.map((b) => asElement(b.cell, 0, px?.get(b.x) ?? b.x, py?.get(b.y) ?? b.y));
  if (!alone) return insertCells(grid, cells);
  // The empty margin on the right and below stays as wide as it was.
  const last = (list: readonly number[]) => Math.max(...list);
  const width = grid.width - last(bodies.map((b) => b.right)) + last(cells.map((c) => c.x));
  const height = grid.height - last(bodies.map((b) => b.bottom)) + last(cells.map((c) => c.y));
  return insertCells({ width, height, cells: [] }, cells);
}

/** The direction in which the grid stays closer to a square, so that it can be seen whole. */
export function betterAxis(grid: GridState, heads: readonly number[], countOf: CountOf): "x" | "y" {
  const longest = (axis: "x" | "y") => {
    const r = unfoldHeads(grid, heads, countOf, axis);
    return r ? Math.max(r.width, r.height) : Infinity;
  };
  return longest("y") < longest("x") ? "y" : "x";
}
