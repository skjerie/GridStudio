import type { GridCell } from "../types";
import { cellToken } from "./multiElement.ts";

/**
 * Pure operations on a grid. Every operation keeps two promises:
 *  - nothing is ever lost: a cell that stands in the way moves to a free slot instead of blocking or disappearing;
 *  - a multi-element head that stands in the way moves as one piece.
 */

export const MAX_GRID = 240;

export interface GridState {
  width: number;
  height: number;
  cells: GridCell[];
}

export interface GridEdit extends GridState {
  /** Keys of the edited cells in their new places, in the order they were passed in. */
  selected: string[];
  /** How many other cells had to make room. */
  displaced: number;
}

export type PickUnit = "head" | "cell";
export type Axis = "x" | "y";

const keyOf = (x: number, y: number) => `${x},${y}`;
export const cellKeyOf = (c: { x: number; y: number }) => keyOf(c.x, c.y);

export function parseKey(key: string): { x: number; y: number } {
  const [x, y] = key.split(",");
  return { x: Number(x), y: Number(y) };
}

export function boundsOfCells(cells: readonly { x: number; y: number }[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of cells) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Cells for the keys, in key order; keys of empty slots are skipped. */
export function cellsForKeys(cells: readonly GridCell[], keys: readonly string[]): GridCell[] {
  const byKey = new Map(cells.map((c) => [cellKeyOf(c), c]));
  const out: GridCell[] = [];
  for (const k of keys) {
    const c = byKey.get(k);
    if (c) out.push(c);
  }
  return out;
}

/** Adds the remaining elements of every picked head. Heads keep the order in which they were first picked. */
export function expandToHeads(cells: readonly GridCell[], keys: readonly string[]): string[] {
  const picked = cellsForKeys(cells, keys);
  if (picked.length === 0) return [...keys];
  const byHead = new Map<number, GridCell[]>();
  for (const c of cells) {
    const list = byHead.get(c.headNo);
    if (list) list.push(c);
    else byHead.set(c.headNo, [c]);
  }
  const out: string[] = [];
  const done = new Set<number>();
  for (const c of picked) {
    if (done.has(c.headNo)) continue;
    done.add(c.headNo);
    const all = [...byHead.get(c.headNo)!].sort(
      (a, b) => a.elementNo - b.elementNo || a.y - b.y || a.x - b.x
    );
    for (const e of all) out.push(cellKeyOf(e));
  }
  return out;
}

function growToFit(grid: GridState, cells: readonly GridCell[]): { width: number; height: number } {
  let { width, height } = grid;
  for (const c of cells) {
    if (c.x > width) width = c.x;
    if (c.y > height) height = c.y;
  }
  // A grid that came in bigger than the limit keeps its size, it only does not grow further.
  return {
    width: Math.max(grid.width, Math.min(MAX_GRID, width)),
    height: Math.max(grid.height, Math.min(MAX_GRID, height)),
  };
}

/** Nearest shift that puts the whole shape on free slots. Searches in rings, inside the grid first. */
function nearestFreeShift(
  shape: readonly GridCell[],
  taken: ReadonlySet<string>,
  width: number,
  height: number
): { dx: number; dy: number } | null {
  const b = boundsOfCells(shape);
  const maxR = width + height + shape.length + 2;
  const fits = (dx: number, dy: number, w: number, h: number) =>
    b.minX + dx >= 1 &&
    b.minY + dy >= 1 &&
    b.maxX + dx <= w &&
    b.maxY + dy <= h &&
    shape.every((c) => !taken.has(keyOf(c.x + dx, c.y + dy)));

  for (const [w, h] of [
    [width, height],
    [MAX_GRID, MAX_GRID],
  ]) {
    for (let r = 0; r <= maxR; r++) {
      let best: { dx: number; dy: number; d: number } | null = null;
      for (let dy = -r; dy <= r; dy++) {
        const onEdge = Math.abs(dy) === r;
        for (let dx = -r; dx <= r; dx += onEdge || r === 0 ? 1 : 2 * r) {
          if (!fits(dx, dy, w, h)) continue;
          const d = dx * dx + dy * dy;
          if (!best || d < best.d) best = { dx, dy, d };
        }
      }
      if (best) return best;
    }
  }
  return null;
}

/**
 * Puts the given cells on new coordinates. `targets` is parallel to `sources`.
 * `swapTo` may name a preferred slot for a displaced single cell (a true swap when moving a block).
 */
function settle(
  grid: GridState,
  sources: readonly GridCell[],
  targets: readonly GridCell[],
  swapTo?: (from: { x: number; y: number }) => { x: number; y: number }
): GridEdit {
  const sourceKeys = new Set(sources.map(cellKeyOf));
  const targetKeys = new Set(targets.map(cellKeyOf));
  const rest = grid.cells.filter((c) => !sourceKeys.has(cellKeyOf(c)));

  const inTheWay = new Set(rest.filter((c) => targetKeys.has(cellKeyOf(c))).map((c) => c.headNo));
  const headSize = new Map<number, number>();
  for (const c of rest) headSize.set(c.headNo, (headSize.get(c.headNo) ?? 0) + 1);

  const kept: GridCell[] = [];
  const pushed = new Map<number, GridCell[]>();
  for (const c of rest) {
    if (!inTheWay.has(c.headNo)) {
      kept.push(c);
      continue;
    }
    const list = pushed.get(c.headNo);
    if (list) list.push(c);
    else pushed.set(c.headNo, [c]);
  }

  const taken = new Set<string>([...targetKeys, ...kept.map(cellKeyOf)]);
  let size = growToFit(grid, targets);
  const movedAway: GridCell[] = [];

  // Single cells first: they take the slots that have just been vacated.
  const order = [...pushed.entries()].sort(
    ([a], [b]) => (headSize.get(a) ?? 1) - (headSize.get(b) ?? 1)
  );
  for (const [, shape] of order) {
    if (swapTo) {
      // A swap is best: the whole head goes to the place the block has just left.
      const slots = shape.map(swapTo);
      const dx = slots[0].x - shape[0].x;
      const dy = slots[0].y - shape[0].y;
      const rigid = slots.every((s, i) => s.x - shape[i].x === dx && s.y - shape[i].y === dy);
      const free = slots.every(
        (s) => s.x >= 1 && s.y >= 1 && s.x <= size.width && s.y <= size.height && !taken.has(keyOf(s.x, s.y))
      );
      if (rigid && free) {
        shape.forEach((c, i) => {
          taken.add(keyOf(slots[i].x, slots[i].y));
          movedAway.push({ ...c, ...slots[i] });
        });
        continue;
      }
    }
    const shift = nearestFreeShift(shape, taken, size.width, size.height);
    if (!shift) {
      // The grid is full to the limit: leave everything as it was.
      return { ...grid, selected: sources.map(cellKeyOf), displaced: 0 };
    }
    for (const c of shape) {
      const next = { ...c, x: c.x + shift.dx, y: c.y + shift.dy };
      taken.add(cellKeyOf(next));
      movedAway.push(next);
    }
    size = growToFit({ ...grid, ...size }, movedAway);
  }

  return {
    ...size,
    cells: [...kept, ...movedAway, ...targets],
    selected: targets.map(cellKeyOf),
    displaced: movedAway.length,
  };
}

/** Shift that keeps the whole block on the grid: it stops at the top-left edge and may grow the grid right and down. */
export function clampShift(
  cells: readonly { x: number; y: number }[],
  dx: number,
  dy: number
): { dx: number; dy: number } {
  if (cells.length === 0) return { dx: 0, dy: 0 };
  const b = boundsOfCells(cells);
  return {
    dx: Math.min(MAX_GRID - b.maxX, Math.max(1 - b.minX, dx)),
    dy: Math.min(MAX_GRID - b.maxY, Math.max(1 - b.minY, dy)),
  };
}

/** Moves the selection as one block. Cells it lands on swap into the place it left. */
export function moveCells(grid: GridState, keys: readonly string[], dx: number, dy: number): GridEdit {
  const sources = cellsForKeys(grid.cells, keys);
  const shift = clampShift(sources, dx, dy);
  if (sources.length === 0 || (shift.dx === 0 && shift.dy === 0)) {
    return { ...grid, selected: [...keys], displaced: 0 };
  }
  const targets = sources.map((c) => ({ ...c, x: c.x + shift.dx, y: c.y + shift.dy }));
  const targetKeys = new Set(targets.map(cellKeyOf));
  return settle(grid, sources, targets, (from) => {
    let { x, y } = from;
    do {
      x -= shift.dx;
      y -= shift.dy;
    } while (targetKeys.has(keyOf(x, y)));
    return { x, y };
  });
}

/** A run of single steps with the arrow keys. */
export interface Walk {
  base: GridState;
  keys: readonly string[];
  dx: number;
  dy: number;
  /** What the last step produced: the run goes on only while nothing else has touched the grid. */
  result: GridEdit;
}

/**
 * One more step of a run. Every step is counted from where the run began, so heads that are only walked
 * over end up exactly where they were, the same as when the block is dragged there in one go.
 */
export function stepWalk(walk: Walk | null, grid: GridState, keys: readonly string[], dx: number, dy: number): Walk {
  const goesOn = walk && walk.result.cells === grid.cells && walk.result.selected.join(" ") === keys.join(" ");
  const from = goesOn ? walk : { base: grid, keys, dx: 0, dy: 0 };
  const shift = clampShift(cellsForKeys(from.base.cells, from.keys), from.dx + dx, from.dy + dy);
  return { base: from.base, keys: from.keys, ...shift, result: moveCells(from.base, from.keys, shift.dx, shift.dy) };
}

/** Replaces the coordinates of the selection (rotate, mirror, shapes...). Shifts the result back inside the grid. */
export function retargetCells(
  grid: GridState,
  sources: readonly GridCell[],
  targets: readonly GridCell[]
): GridEdit {
  if (sources.length === 0) return { ...grid, selected: [], displaced: 0 };
  const b = boundsOfCells(targets);
  const sx = b.minX < 1 ? 1 - b.minX : 0;
  const sy = b.minY < 1 ? 1 - b.minY : 0;
  const shifted = sx || sy ? targets.map((c) => ({ ...c, x: c.x + sx, y: c.y + sy })) : targets;
  const unique = new Set(shifted.map(cellKeyOf));
  const nb = boundsOfCells(shifted);
  if (unique.size !== shifted.length || nb.maxX > MAX_GRID || nb.maxY > MAX_GRID) {
    return { ...grid, selected: sources.map(cellKeyOf), displaced: 0 };
  }
  return settle(grid, sources, shifted);
}

/**
 * Puts new cells on the grid. A head stands on it once, so its previous place is given up; everything else
 * that is in the way makes room. Returns null when there is no room at all.
 */
export function insertCells(grid: GridState, incoming: readonly GridCell[]): GridEdit | null {
  const b = boundsOfCells(incoming);
  if (incoming.length === 0 || b.minX < 1 || b.minY < 1 || b.maxX > MAX_GRID || b.maxY > MAX_GRID) return null;
  const tokens = new Set(incoming.map(cellToken));
  const whole = new Set(incoming.filter((c) => c.elementNo === 0).map((c) => c.headNo));
  const split = new Set(incoming.filter((c) => c.elementNo > 0).map((c) => c.headNo));
  const rest = grid.cells.filter(
    (c) => !tokens.has(cellToken(c)) && !whole.has(c.headNo) && !(split.has(c.headNo) && c.elementNo === 0)
  );
  const r = settle({ ...grid, cells: rest }, [], incoming);
  return r.selected.length === incoming.length ? r : null;
}

export function removeCells(grid: GridState, keys: readonly string[]): GridEdit {
  const drop = new Set(keys);
  return { ...grid, cells: grid.cells.filter((c) => !drop.has(cellKeyOf(c))), selected: [], displaced: 0 };
}

// ---- Shapes of the selection -------------------------------------------------------------------

export function rotated(cells: readonly GridCell[]): GridCell[] {
  if (cells.length === 0) return [];
  const b = boundsOfCells(cells);
  const h = b.maxY - b.minY;
  return cells.map((c) => ({ ...c, x: b.minX + (h - (c.y - b.minY)), y: b.minY + (c.x - b.minX) }));
}

export function transposed(cells: readonly GridCell[]): GridCell[] {
  if (cells.length === 0) return [];
  const b = boundsOfCells(cells);
  return cells.map((c) => ({ ...c, x: b.minX + (c.y - b.minY), y: b.minY + (c.x - b.minX) }));
}

export function mirrored(cells: readonly GridCell[], axis: Axis): GridCell[] {
  if (cells.length === 0) return [];
  const b = boundsOfCells(cells);
  return cells.map((c) => ({
    ...c,
    x: axis === "x" ? b.minX + b.maxX - c.x : c.x,
    y: axis === "y" ? b.minY + b.maxY - c.y : c.y,
  }));
}

function blocksOf(cells: readonly GridCell[], unit: PickUnit): GridCell[][] {
  if (unit === "cell") return cells.map((c) => [c]);
  const byHead = new Map<number, GridCell[]>();
  for (const c of cells) {
    const list = byHead.get(c.headNo);
    if (list) list.push(c);
    else byHead.set(c.headNo, [c]);
  }
  return [...byHead.values()];
}

/**
 * Evens out the spacing along both axes: `gap` empty columns/rows between neighbours.
 * In head mode a multi-element fixture counts as one wide item and is never pulled apart.
 */
export function spacedOut(
  cells: readonly GridCell[],
  gapX: number | null,
  gapY: number | null,
  unit: PickUnit
): GridCell[] {
  if (cells.length === 0) return [];
  const blocks = blocksOf(cells, unit);
  const remap = (axis: Axis, gap: number): Map<number, number> => {
    const spans = blocks
      .map((b) => {
        const v = b.map((c) => c[axis]);
        return [Math.min(...v), Math.max(...v)] as [number, number];
      })
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: [number, number][] = [];
    for (const [from, to] of spans) {
      const last = merged[merged.length - 1];
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else merged.push([from, to]);
    }
    const map = new Map<number, number>();
    let at = merged[0][0];
    for (const [from, to] of merged) {
      for (let v = from; v <= to; v++) map.set(v, at + (v - from));
      at += to - from + 1 + gap;
    }
    return map;
  };
  const mx = gapX === null ? null : remap("x", gapX);
  const my = gapY === null ? null : remap("y", gapY);
  return cells.map((c) => ({
    ...c,
    x: mx ? mx.get(c.x)! : c.x,
    y: my ? my.get(c.y)! : c.y,
  }));
}

/** Current spacing (empty columns between items) along an axis, used to open the gap one step wider. */
export function currentGap(cells: readonly GridCell[], axis: Axis, unit: PickUnit): number {
  const spans = blocksOf(cells, unit)
    .map((b) => {
      const v = b.map((c) => c[axis]);
      return [Math.min(...v), Math.max(...v)];
    })
    .sort((a, b) => a[0] - b[0]);
  let min = Infinity;
  let end = -Infinity;
  for (const [from, to] of spans) {
    if (from > end && end !== -Infinity) min = Math.min(min, from - end - 1);
    end = Math.max(end, to);
  }
  return min === Infinity ? 0 : min;
}

/** Puts the selection on one row (axis "y") or one column (axis "x"); clashes slide along the line. */
export function aligned(cells: readonly GridCell[], axis: Axis): GridCell[] {
  if (cells.length === 0) return [];
  const b = boundsOfCells(cells);
  const line = axis === "y" ? b.minY : b.minX;
  const along: Axis = axis === "y" ? "x" : "y";
  const sorted = cells
    .map((c, i) => ({ c, i }))
    .sort((p, q) => p.c[along] - q.c[along] || p.c[axis] - q.c[axis]);
  const out: GridCell[] = new Array(cells.length);
  let next = -Infinity;
  for (const { c, i } of sorted) {
    const pos = Math.max(c[along], next);
    next = pos + 1;
    out[i] = { ...c, [along]: pos, [axis]: line } as GridCell;
  }
  return out;
}

/**
 * Reverses who stands where while the outline stays. In head mode whole fixtures change places and their
 * elements keep their direction; when the fixtures differ in shape it falls back to cell by cell.
 */
export function reversed(cells: readonly GridCell[], unit: PickUnit): GridCell[] {
  if (cells.length < 2) return [...cells];
  const b = boundsOfCells(cells);
  const horizontal = b.maxX - b.minX >= b.maxY - b.minY;
  const byLine = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    horizontal ? p.x - q.x || p.y - q.y : p.y - q.y || p.x - q.x;

  let blocks = blocksOf(cells, unit).map((list) => {
    const bb = boundsOfCells(list);
    return { x: bb.minX, y: bb.minY, w: bb.maxX - bb.minX, h: bb.maxY - bb.minY, cells: list };
  });
  if (blocks.some((q) => q.w !== blocks[0].w || q.h !== blocks[0].h)) {
    blocks = cells.map((c) => ({ x: c.x, y: c.y, w: 0, h: 0, cells: [c] }));
  }
  blocks.sort(byLine);
  const moved = new Map<GridCell, GridCell>();
  blocks.forEach((blk, i) => {
    const to = blocks[blocks.length - 1 - i];
    for (const c of blk.cells) moved.set(c, { ...c, x: c.x + to.x - blk.x, y: c.y + to.y - blk.y });
  });
  return cells.map((c) => moved.get(c)!);
}

// ---- Rows, columns and size of the grid --------------------------------------------------------

export function insertLine(grid: GridState, axis: Axis, at: number): GridState {
  const size = axis === "x" ? grid.width : grid.height;
  if (size >= MAX_GRID) return grid;
  const pos = Math.max(1, Math.min(size + 1, at));
  return {
    width: grid.width + (axis === "x" ? 1 : 0),
    height: grid.height + (axis === "y" ? 1 : 0),
    cells: grid.cells.map((c) => (c[axis] >= pos ? { ...c, [axis]: c[axis] + 1 } : c)),
  };
}

/** Removes a row or column. Only an empty one: with cells in it, the grid is returned unchanged. */
export function removeLine(grid: GridState, axis: Axis, at: number): GridState {
  const size = axis === "x" ? grid.width : grid.height;
  if (size <= 1 || at < 1 || at > size || grid.cells.some((c) => c[axis] === at)) return grid;
  return {
    width: grid.width - (axis === "x" ? 1 : 0),
    height: grid.height - (axis === "y" ? 1 : 0),
    cells: grid.cells.map((c) => (c[axis] > at ? { ...c, [axis]: c[axis] - 1 } : c)),
  };
}

/** Cuts the empty margins: the layout starts at 1,1 and the grid ends with the last head. */
export function trimGrid(grid: GridState): GridState {
  if (grid.cells.length === 0) return grid;
  const b = boundsOfCells(grid.cells);
  return {
    width: b.maxX - b.minX + 1,
    height: b.maxY - b.minY + 1,
    cells: grid.cells.map((c) => ({ ...c, x: c.x - b.minX + 1, y: c.y - b.minY + 1 })),
  };
}

/** New size of the grid; never smaller than what is on it. */
export function resizeGrid(grid: GridState, width: number, height: number): GridState {
  const b = grid.cells.length > 0 ? boundsOfCells(grid.cells) : { maxX: 1, maxY: 1 };
  return {
    width: Math.min(MAX_GRID, Math.max(1, b.maxX, Math.round(width))),
    height: Math.min(MAX_GRID, Math.max(1, b.maxY, Math.round(height))),
    cells: grid.cells,
  };
}

/** Row by row, left to right: the order of a selection made with one sweep. */
export const byReading = (a: { x: number; y: number }, b: { x: number; y: number }) => a.y - b.y || a.x - b.x;

export function keysOfLine(cells: readonly GridCell[], axis: Axis, at: number): string[] {
  const along: Axis = axis === "x" ? "y" : "x";
  return cells
    .filter((c) => c[axis] === at)
    .sort((a, b) => a[along] - b[along])
    .map(cellKeyOf);
}

/** Carries keys (selection, segments) over to the new places of the same head elements. */
export function followKeys(
  keys: readonly string[],
  before: readonly GridCell[],
  after: readonly GridCell[]
): string[] {
  const oldByKey = new Map(before.map((c) => [cellKeyOf(c), cellToken(c)]));
  const newByToken = new Map(after.map((c) => [cellToken(c), cellKeyOf(c)]));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    const token = oldByKey.get(k);
    const next = token ? newByToken.get(token) : undefined;
    if (next && !seen.has(next)) {
      seen.add(next);
      out.push(next);
    }
  }
  return out;
}

/** Cells on the straight way from one to the other, both ends included. */
export function lineCells(from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number }[] {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: Math.round(from.x + ((to.x - from.x) * i) / Math.max(1, steps)),
    y: Math.round(from.y + ((to.y - from.y) * i) / Math.max(1, steps)),
  }));
}
