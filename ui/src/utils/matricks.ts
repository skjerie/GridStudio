import type { GridCell } from "../types";

/**
 * Splits grid cells into MAtricks-style sub-selections (Blocks / Wings / Groups)
 * for rapid Next/Prev stepping and symmetrical/interleaved fixture programming.
 */
export function computeMatricksSlices(
  cells: GridCell[],
  blocks: number,
  groups: number,
  wings: number
): GridCell[][] {
  if (cells.length === 0) return [];

  const b = Math.max(1, Math.floor(blocks || 1));
  const g = Math.max(1, Math.floor(groups || 1));
  const w = Math.max(1, Math.floor(wings || 1));

  // Visual X->Y scan order when starting from a set of cells
  const sorted = [...cells].sort((a, bCell) => a.x - bCell.x || a.y - bCell.y || a.headNo - bCell.headNo);

  // Step 1: Consecutive blocks of size `b`
  const chunks: GridCell[][] = [];
  for (let i = 0; i < sorted.length; i += b) {
    chunks.push(sorted.slice(i, i + b));
  }

  // Step 2: Symmetrical folding across `w` wings
  let units: GridCell[][] = chunks;
  if (w > 1 && chunks.length > 1) {
    units = [];
    if (w === 2) {
      const half = Math.ceil(chunks.length / 2);
      for (let i = 0; i < half; i++) {
        const rightIdx = chunks.length - 1 - i;
        if (i === rightIdx) {
          units.push(chunks[i]);
        } else {
          units.push([...chunks[i], ...chunks[rightIdx]]);
        }
      }
    } else {
      const segLen = Math.ceil(chunks.length / w);
      for (let i = 0; i < segLen; i++) {
        const merged: GridCell[] = [];
        for (let seg = 0; seg < w; seg++) {
          const forward = seg % 2 === 0;
          const segStart = seg * segLen;
          const segEnd = Math.min(chunks.length, (seg + 1) * segLen);
          const idx = forward ? segStart + i : segEnd - 1 - i;
          if (idx >= segStart && idx < segEnd) {
            merged.push(...chunks[idx]);
          }
        }
        if (merged.length > 0) units.push(merged);
      }
    }
  }

  // Step 3: Interleave across `g` modulo groups (or step through units directly if g === 1)
  if (g > 1) {
    const out: GridCell[][] = Array.from({ length: g }, () => []);
    units.forEach((u, idx) => {
      out[idx % g].push(...u);
    });
    return out.filter((s) => s.length > 0);
  }

  return units.filter((s) => s.length > 0);
}
