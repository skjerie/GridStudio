import type { GridCell, PatchHead } from "../types";
import type { PickUnit } from "./gridOps.ts";

/**
 * One layout engine for everything that lays heads out: dropping from the patch, the ghost preview and
 * re-arranging what is already on the grid. The preview is therefore always exactly what a click will do.
 */
export interface LayoutOptions {
  /** Direction in which a line is filled. */
  axis: "horizontal" | "vertical";
  /** Fixtures per line; 0 takes as many as fit into `room`, or all of them when there is no limit. */
  perLine: number;
  /** Length of the grid along the line, for automatic wrapping. */
  room?: number;
  /** Empty cells between lines. */
  lineGap: number;
  /** Empty cells between fixtures in a line. */
  itemGap: number;
  /** Every second line runs backwards, the way the cable goes. */
  snake: boolean;
  reverse: boolean;
  /** How the elements of one fixture stand. */
  elementAxis: "horizontal" | "vertical";
  /** Elements per line inside a fixture; 0 puts them all on one line (a bar), 6 for 12 elements gives 6x2. */
  elementsPerLine: number;
  /** A multi-element fixture from the patch takes one cell instead of one per element. */
  whole: boolean;
}

export const DEFAULT_LAYOUT: LayoutOptions = {
  axis: "horizontal",
  perLine: 0,
  lineGap: 0,
  itemGap: 0,
  snake: false,
  reverse: false,
  elementAxis: "horizontal",
  elementsPerLine: 0,
  whole: false,
};

export interface Slot {
  /** Index of the fixture in the original order. */
  item: number;
  /** Index of the element inside the fixture. */
  element: number;
  dx: number;
  dy: number;
}

/** Places fixtures with the given element counts. Offsets start at 0,0. */
export function layoutSlots(elementCounts: readonly number[], o: LayoutOptions): Slot[] {
  const order = elementCounts.map((_, i) => i);
  if (o.reverse) order.reverse();

  // Everything is computed as "along the line / across the lines" and turned at the very end.
  const elementsAlong = o.elementAxis === o.axis;
  const sizeOf = (n: number) => {
    const run = o.elementsPerLine > 0 ? Math.min(o.elementsPerLine, n) : n;
    const rows = Math.ceil(n / Math.max(1, run));
    return elementsAlong ? { along: run, across: rows, run } : { along: rows, across: run, run };
  };

  const fitting = () => {
    if (!o.room) return order.length;
    let used = 0;
    const over = order.findIndex((i, n) => {
      used += sizeOf(elementCounts[i]).along + (n > 0 ? o.itemGap : 0);
      return used > o.room!;
    });
    return over < 0 ? order.length : over;
  };
  const per = Math.max(1, o.perLine > 0 ? o.perLine : fitting());

  const lines: number[][] = [];
  for (let i = 0; i < order.length; i += per) lines.push(order.slice(i, i + per));
  const lengthOf = (line: number[]) =>
    line.reduce((sum, i) => sum + sizeOf(elementCounts[i]).along, 0) + Math.max(0, line.length - 1) * o.itemGap;
  const longest = Math.max(0, ...lines.map(lengthOf));

  const out: Slot[] = [];
  let across = 0;
  lines.forEach((line, li) => {
    const backwards = o.snake && li % 2 === 1;
    const thickness = Math.max(1, ...line.map((i) => sizeOf(elementCounts[i]).across));
    let along = backwards ? longest : 0;
    for (const item of line) {
      const n = elementCounts[item];
      const s = sizeOf(n);
      if (backwards) along -= s.along;
      for (let e = 0; e < n; e++) {
        const a = elementsAlong ? e % s.run : Math.floor(e / s.run);
        const c = elementsAlong ? Math.floor(e / s.run) : e % s.run;
        out.push({
          item,
          element: e,
          dx: o.axis === "horizontal" ? along + a : across + c,
          dy: o.axis === "horizontal" ? across + c : along + a,
        });
      }
      along += backwards ? -o.itemGap : s.along + o.itemGap;
    }
    across += thickness + o.lineGap;
  });
  return out;
}

export interface PlacedHead {
  head: PatchHead;
  elementNo: number;
  dx: number;
  dy: number;
}

/** Lays out heads from the patch; a multi-element head brings all its elements unless one element was picked or it is to stay whole. */
export function placeHeads(heads: readonly PatchHead[], o: LayoutOptions): PlacedHead[] {
  const single = (h: PatchHead) => Boolean(h.elementNo && h.elementNo > 0);
  // Loose elements of one head that were picked together stay together as one item.
  const items: { head: PatchHead; elements: number[] }[] = [];
  for (const h of heads) {
    const count = Math.max(1, h.elementCount ?? 1);
    if (single(h)) {
      const last = items[items.length - 1];
      if (last && last.head.headNo === h.headNo && last.elements[0] > 0) last.elements.push(h.elementNo!);
      else items.push({ head: h, elements: [h.elementNo!] });
    } else {
      items.push({ head: h, elements: count > 1 && !o.whole ? Array.from({ length: count }, (_, i) => i + 1) : [0] });
    }
  }
  return layoutSlots(
    items.map((i) => i.elements.length),
    o
  ).map((s) => ({
    head: items[s.item].head,
    elementNo: items[s.item].elements[s.element],
    dx: s.dx,
    dy: s.dy,
  }));
}

export interface StampedHead {
  head: PatchHead;
  elementNo: number;
  x: number;
  y: number;
}

/**
 * Lays heads along a path drawn over the grid, in the order of the path: each takes the next cell where it fits whole.
 * Cells of other heads are stepped over, so a stroke across a truss fills only what is free. Heads that found no
 * cell are simply not in the result.
 */
export function stampHeads(
  heads: readonly PatchHead[],
  path: readonly { x: number; y: number }[],
  cells: readonly GridCell[],
  o: LayoutOptions,
  max: number
): StampedHead[] {
  const owner = new Map(cells.map((c) => [`${c.x},${c.y}`, c.headNo]));
  const used = new Set<string>();
  /** Heads of this stroke that stood somewhere else: their old cells are free now. */
  const moved = new Set<number>();
  const queue = o.reverse ? [...heads].reverse() : heads;
  const out: StampedHead[] = [];
  let next = 0;
  for (const p of path) {
    if (next >= queue.length) break;
    const head = queue[next];
    const block = placeHeads([head], o).map((c) => ({ head, elementNo: c.elementNo, x: p.x + c.dx, y: p.y + c.dy }));
    const fits = block.every((c) => {
      const key = `${c.x},${c.y}`;
      const who = owner.get(key);
      return c.x >= 1 && c.y >= 1 && c.x <= max && c.y <= max && !used.has(key) && (who === undefined || who === head.headNo || moved.has(who));
    });
    if (!fits) continue;
    for (const c of block) used.add(`${c.x},${c.y}`);
    moved.add(head.headNo);
    out.push(...block);
    next += 1;
  }
  return out;
}

/** The path of a stroke after the pointer reached `to`. Going back over it takes the end off again. */
export function extendPath(path: readonly { x: number; y: number }[], to: { x: number; y: number }): { x: number; y: number }[] {
  const at = path.findIndex((p) => p.x === to.x && p.y === to.y);
  return at >= 0 ? path.slice(0, at + 1) : [...path, to];
}

/** Re-lays cells that are already on the grid, starting at the top-left corner of the block. */
export function arrangeCells(
  cells: readonly GridCell[],
  o: LayoutOptions,
  unit: PickUnit,
  order: "patch" | "position" = "patch"
): GridCell[] {
  if (cells.length === 0) return [];
  const minX = Math.min(...cells.map((c) => c.x));
  const minY = Math.min(...cells.map((c) => c.y));
  const byElement = (a: GridCell, b: GridCell) => a.headNo - b.headNo || a.elementNo - b.elementNo;
  const byPlace = (a: GridCell, b: GridCell) => a.y - b.y || a.x - b.x;
  const sorted = [...cells].sort(order === "patch" ? byElement : byPlace);

  const items: GridCell[][] = [];
  if (unit === "cell") {
    for (const c of sorted) items.push([c]);
  } else {
    const byHead = new Map<number, GridCell[]>();
    for (const c of sorted) {
      let list = byHead.get(c.headNo);
      if (!list) {
        list = [];
        byHead.set(c.headNo, list);
        items.push(list);
      }
      list.push(c);
    }
    for (const list of items) list.sort((a, b) => a.elementNo - b.elementNo);
  }
  return layoutSlots(
    items.map((i) => i.length),
    o
  ).map((s) => ({ ...items[s.item][s.element], x: minX + s.dx, y: minY + s.dy }));
}
