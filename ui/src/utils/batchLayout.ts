import type { GridCell, OrderMode } from "../types";
import type { GeneratedSlice } from "./subgroupOrder";

export interface GridWrapOptions {
  axis: "horizontal" | "vertical";
  perLine: number;
  gap: number;
  snake: boolean;
  unit: "cell" | "head";
  /**
   * "patch" (default): lay out in patch order — head number, then element (101.1, 101.2 … 102.1 …), no matter where
   * the cells currently sit. "position": keep the current on-grid reading order.
   */
  order?: "patch" | "position";
}

export interface ChunkSliceOptions {
  unit: "head" | "cell";
  axis: "horizontal" | "vertical" | "zones";
  size: number;
}

function compareHorizontal(a: GridCell, b: GridCell): number {
  return (
    a.y - b.y ||
    a.x - b.x ||
    a.headNo - b.headNo ||
    (a.elementNo ?? 0) - (b.elementNo ?? 0)
  );
}

function comparePatch(a: GridCell, b: GridCell): number {
  return (
    a.headNo - b.headNo ||
    (a.elementNo ?? 0) - (b.elementNo ?? 0) ||
    a.y - b.y ||
    a.x - b.x
  );
}

function compareVertical(a: GridCell, b: GridCell): number {
  return (
    a.x - b.x ||
    a.y - b.y ||
    a.headNo - b.headNo ||
    (a.elementNo ?? 0) - (b.elementNo ?? 0)
  );
}

function groupByHeadOrdered(cells: GridCell[]): { headNo: number; cells: GridCell[] }[] {
  const groups: { headNo: number; cells: GridCell[] }[] = [];
  const byHead = new Map<number, GridCell[]>();
  for (const c of cells) {
    let arr = byHead.get(c.headNo);
    if (!arr) {
      arr = [];
      byHead.set(c.headNo, arr);
      groups.push({ headNo: c.headNo, cells: arr });
    }
    arr.push(c);
  }
  for (const g of groups) {
    g.cells.sort(
      (a, b) =>
        (a.elementNo ?? 0) - (b.elementNo ?? 0) ||
        a.x - b.x ||
        a.y - b.y
    );
  }
  return groups;
}

/**
 * Rearranges selected/target grid cells into rows or columns of N items (units: single cells or whole multi-element heads).
 */
export function arrangeCellsInGridWrap(
  cells: GridCell[],
  opts: GridWrapOptions,
  originX?: number,
  originY?: number
): GridCell[] {
  if (cells.length === 0) return [];

  const perLine = Math.max(1, Math.round(opts.perLine));
  const gap = Math.max(0, Math.min(4, Math.round(opts.gap)));
  const minX = Math.max(1, originX ?? Math.min(...cells.map((c) => c.x)));
  const minY = Math.max(1, originY ?? Math.min(...cells.map((c) => c.y)));

  const ordered = [...cells].sort(opts.order === "position" ? compareHorizontal : comparePatch);

  if (opts.unit === "head") {
    const groups = groupByHeadOrdered(ordered);
    const stripWidth = Math.max(1, ...groups.map((g) => g.cells.length));
    const placed: GridCell[] = [];

    for (let idx = 0; idx < groups.length; idx++) {
      const line = Math.floor(idx / perLine);
      const posInLine = idx % perLine;
      const lineCount = Math.min(perLine, groups.length - line * perLine);
      const effPos =
        opts.snake && line % 2 === 1 ? lineCount - 1 - posInLine : posInLine;

      const baseX =
        opts.axis === "horizontal"
          ? minX + effPos * (stripWidth + gap)
          : minX + line * (stripWidth + gap);
      const baseY =
        opts.axis === "horizontal"
          ? minY + line * (1 + gap)
          : minY + effPos * (1 + gap);

      const gCells = groups[idx].cells;
      for (let k = 0; k < gCells.length; k++) {
        placed.push({
          ...gCells[k],
          x: baseX + k,
          y: baseY,
        });
      }
    }
    return placed;
  }

  return ordered.map((c, idx) => {
    const line = Math.floor(idx / perLine);
    const posInLine = idx % perLine;
    const lineCount = Math.min(perLine, ordered.length - line * perLine);
    const effPos =
      opts.snake && line % 2 === 1 ? lineCount - 1 - posInLine : posInLine;

    const x =
      opts.axis === "horizontal"
        ? minX + effPos
        : minX + line * (1 + gap);
    const y =
      opts.axis === "horizontal"
        ? minY + line * (1 + gap)
        : minY + effPos;

    return { ...c, x, y };
  });
}

/**
 * Splits grid cells into sequential subgroup slices of N heads, N cells, or N-element zones across heads.
 */
export function buildChunkSlices(
  cells: GridCell[],
  opts: ChunkSliceOptions
): GeneratedSlice[] {
  if (cells.length === 0) return [];
  const size = Math.max(1, Math.round(opts.size));

  if (opts.unit === "head") {
    const sorted = [...cells].sort(
      opts.axis === "vertical" ? compareVertical : compareHorizontal
    );
    const groups = groupByHeadOrdered(sorted);
    const orderMode: OrderMode = opts.axis === "vertical" ? "cols_tb" : "rows_lr";
    const slices: GeneratedSlice[] = [];

    for (let start = 0; start < groups.length; start += size) {
      const chunk = groups.slice(start, start + size);
      const firstHead = chunk[0].headNo;
      const lastHead = chunk[chunk.length - 1].headNo;
      slices.push({
        name: chunk.length === 1 ? `Прибор ${firstHead}` : `Приборы ${firstHead}–${lastHead}`,
        orderMode,
        cells: chunk.flatMap((g) => g.cells),
      });
    }
    return slices;
  }

  const hasElements = cells.some((c) => (c.elementNo ?? 0) > 0);
  if (opts.axis === "zones" && hasElements) {
    const sorted = [...cells].sort(compareHorizontal);
    const groups = groupByHeadOrdered(sorted);
    const maxEls = Math.max(1, ...groups.map((g) => g.cells.length));
    const zoneCount = Math.ceil(maxEls / size);
    const slices: GeneratedSlice[] = [];

    for (let z = 0; z < zoneCount; z++) {
      const from = z * size;
      const to = Math.min(maxEls, from + size);
      const zoneCells = groups.flatMap((g) => g.cells.slice(from, to));
      if (zoneCells.length === 0) continue;
      slices.push({
        name: `Секции ${from + 1}–${to}`,
        orderMode: "rows_lr",
        cells: zoneCells,
      });
    }
    return slices;
  }

  const sorted = [...cells].sort(
    opts.axis === "vertical" ? compareVertical : compareHorizontal
  );
  const orderMode: OrderMode = opts.axis === "vertical" ? "cols_tb" : "rows_lr";
  const slices: GeneratedSlice[] = [];

  for (let start = 0; start < sorted.length; start += size) {
    const chunk = sorted.slice(start, start + size);
    slices.push({
      name: `Часть ${slices.length + 1}`,
      orderMode,
      cells: chunk,
    });
  }
  return slices;
}
