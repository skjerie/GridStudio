import type { GridCell, PatchHead } from "../src/types.ts";

export function cell(x: number, y: number, headNo: number, elementNo = 0): GridCell {
  return {
    x,
    y,
    headNo,
    elementNo,
    dmx: `1-${String(headNo).padStart(3, "0")}`,
    label: `${headNo}`,
    role: "beam",
    duplicateHeadNo: false,
    missing: false,
  };
}

export function head(headNo: number, elementCount = 1, name = "Spot"): PatchHead {
  return {
    headNo,
    dmx: `1-${String(headNo).padStart(3, "0")}`,
    name,
    type: name,
    role: "beam",
    duplicateHeadNo: false,
    missing: false,
    elementCount,
  };
}

/** A bar lying horizontally: elements 1..n from x to the right. */
export function bar(x: number, y: number, headNo: number, n: number): GridCell[] {
  return Array.from({ length: n }, (_, i) => cell(x + i, y, headNo, i + 1));
}

export const keys = (cells: readonly GridCell[]) => cells.map((c) => `${c.x},${c.y}`);

export function draw(cells: readonly GridCell[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of cells) {
    const k = `${c.x},${c.y}`;
    if (out[k]) throw new Error(`Two cells at ${k}: ${out[k]} and ${c.headNo}.${c.elementNo}`);
    out[k] = c.elementNo ? `${c.headNo}.${c.elementNo}` : `${c.headNo}`;
  }
  return out;
}

export const tokens = (cells: readonly GridCell[]) =>
  cells.map((c) => (c.elementNo ? `${c.headNo}.${c.elementNo}` : `${c.headNo}`)).sort();
