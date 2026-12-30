import type { GridCell, PatchHead } from "../types";

const cellKey = (x: number, y: number) => `${x},${y}`;

export function formatHeadToken(headNo: number, elementNo?: number): string {
  return elementNo && elementNo > 0 ? `${headNo}.${elementNo}` : `${headNo}`;
}

export function cellToken(cell: Pick<GridCell, "headNo" | "elementNo">): string {
  return formatHeadToken(cell.headNo, cell.elementNo);
}

/**
 * Expands multi-element PatchHead items (elementCount > 1) into per-element items
 * (elementNo: 1..elementCount), unless an explicit elementNo > 0 is already set.
 */
export function expandHeadsToElements(heads: PatchHead[]): PatchHead[] {
  const out: PatchHead[] = [];
  for (const h of heads) {
    if (h.elementNo && h.elementNo > 0) {
      out.push(h);
    } else if ((h.elementCount ?? 1) > 1) {
      const count = h.elementCount!;
      for (let el = 1; el <= count; el++) {
        out.push({ ...h, elementNo: el });
      }
    } else {
      out.push({ ...h, elementNo: 0 });
    }
  }
  return out;
}

function headIdentityToken(c: Pick<GridCell, "headNo" | "elementNo">): string {
  return c.elementNo > 0 ? `hd:${c.headNo}.${c.elementNo}` : `hd:${c.headNo}`;
}

function dmxIdentityToken(c: Pick<GridCell, "dmx" | "elementNo">): string | null {
  if (!c.dmx) return null;
  return c.elementNo > 0 ? `dmx:${c.dmx}.${c.elementNo}` : `dmx:${c.dmx}`;
}

/**
 * Merges incoming cells into existingCells while deduplicating per element
 * (so 101.1..185.18 remain distinct, while re-placing 101.7 moves only 101.7).
 */
export function dedupeAndMergeCells(
  existingCells: GridCell[],
  incomingCells: GridCell[],
  width: number,
  height: number
): GridCell[] {
  const incomingIds = new Set<string>();
  const incomingWholeHeads = new Set<number>();
  const incomingSplitHeads = new Set<number>();
  const incomingCoords = new Set<string>();

  for (const inc of incomingCells) {
    incomingIds.add(headIdentityToken(inc));
    const dmxTok = dmxIdentityToken(inc);
    if (dmxTok) incomingIds.add(dmxTok);
    if (inc.elementNo > 0) incomingSplitHeads.add(inc.headNo);
    else incomingWholeHeads.add(inc.headNo);
    incomingCoords.add(cellKey(inc.x, inc.y));
  }

  const kept = existingCells.filter((c) => {
    const dmxTok = dmxIdentityToken(c);
    if (dmxTok && incomingIds.has(dmxTok)) return false;
    if (incomingIds.has(headIdentityToken(c))) return false;
    if (c.elementNo === 0 && incomingSplitHeads.has(c.headNo)) return false;
    if (c.elementNo > 0 && incomingWholeHeads.has(c.headNo)) return false;
    if (incomingCoords.has(cellKey(c.x, c.y))) return false;
    return true;
  });

  const seenIds = new Set<string>();
  const seenCoords = new Set<string>();
  const validIncoming: GridCell[] = [];
  for (const inc of incomingCells) {
    if (inc.x < 1 || inc.x > width || inc.y < 1 || inc.y > height) continue;
    const hTok = headIdentityToken(inc);
    const dmxTok = dmxIdentityToken(inc);
    const coord = cellKey(inc.x, inc.y);
    if (seenIds.has(hTok) || (dmxTok && seenIds.has(dmxTok)) || seenCoords.has(coord)) continue;
    seenIds.add(hTok);
    if (dmxTok) seenIds.add(dmxTok);
    seenCoords.add(coord);
    validIncoming.push(inc);
  }

  return [...kept, ...validIncoming];
}

/** Cells of a saved selection in its own order. Elements are matched exactly; a whole head brings all its elements. */
export function cellsOfTokens(
  cells: readonly GridCell[],
  headNos: readonly number[],
  headTokens?: readonly string[]
): GridCell[] {
  const byToken = new Map<string, GridCell>();
  const byHead = new Map<number, GridCell[]>();
  for (const c of cells) {
    byToken.set(cellToken(c), c);
    const list = byHead.get(c.headNo);
    if (list) list.push(c);
    else byHead.set(c.headNo, [c]);
  }
  for (const list of byHead.values()) list.sort((a, b) => a.elementNo - b.elementNo);
  const tokens = headTokens && headTokens.length === headNos.length ? headTokens : headNos.map(String);
  const out: GridCell[] = [];
  const seen = new Set<string>();
  tokens.forEach((token, i) => {
    const exact = byToken.get(token);
    const hits = exact ? [exact] : token.includes(".") ? [] : (byHead.get(headNos[i]) ?? []);
    for (const c of hits) {
      const k = cellKey(c.x, c.y);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(c);
    }
  });
  return out;
}

export interface HeadPick {
  headNos: number[];
  /** Present only when single elements are meant, e.g. ["101.1", "101.2"]. */
  headTokens?: string[];
}

/** What to send to the console for these cells: whole fixtures in "head" mode, exact elements in "cell" mode. */
export function pickHeads(ordered: readonly GridCell[], unit: "head" | "cell"): HeadPick {
  const hasElements = ordered.some((c) => c.elementNo > 0);
  if (unit === "cell" && hasElements) {
    return { headNos: ordered.map((c) => c.headNo), headTokens: ordered.map(cellToken) };
  }
  return { headNos: [...new Set(ordered.map((c) => c.headNo))] };
}
