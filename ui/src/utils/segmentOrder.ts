import type {
  GridCell,
  SegmentDef,
  SegmentDirection,
  SegmentPresetKind,
  SubgroupDef,
} from "../types";
import type {
  FlowArrow,
  GroupBucketInput,
  OrderedStep,
  SelectionBounds,
} from "./geometryOrder.ts";
import { cellToken } from "./multiElement.ts";

export const SEGMENT_COLORS = [
  0x38bdf8,
  0xf59e0b,
  0x34d399,
  0xe879f9,
  0xfb7185,
  0xa3e635,
  0x60a5fa,
  0xfbbf24,
];

export interface SegmentArrow extends FlowArrow {
  color: number;
  segmentId: string;
}

export interface TransitionArrow {
  from: GridCell;
  to: GridCell;
}

export interface ResolvedSegment {
  segment: SegmentDef;
  color: number;
  cells: GridCell[];
  bounds: SelectionBounds;
  steps: OrderedStep[];
  globalSteps: OrderedStep[];
  arrows: SegmentArrow[];
}

export interface CompositeSegmentResult {
  resolved: ResolvedSegment[];
  combined: OrderedStep[];
  transitionArrows: TransitionArrow[];
}

function posKey(x: number, y: number): string {
  return `${x},${y}`;
}

function cellCoordKey(c: GridCell): string {
  return `${c.x},${c.y}`;
}

function boundsOf(cells: GridCell[]): SelectionBounds {
  if (cells.length === 0) {
    return {
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      width: 0,
      height: 0,
      cx: 0,
      cy: 0,
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of cells) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

export function isLinearSegmentDirection(dir: SegmentDirection): boolean {
  return dir === "lr" || dir === "rl" || dir === "tb" || dir === "bt";
}

export function flipSegmentDirection(dir: SegmentDirection): SegmentDirection {
  switch (dir) {
    case "lr":
      return "rl";
    case "rl":
      return "lr";
    case "tb":
      return "bt";
    case "bt":
      return "tb";
    case "center_out":
      return "center_in";
    case "center_in":
      return "center_out";
  }
}

export function toggleSegmentCenterMode(dir: SegmentDirection): SegmentDirection {
  return dir === "center_out" ? "center_in" : "center_out";
}

export function getSegmentDirectionLabel(dir: SegmentDirection): string {
  switch (dir) {
    case "lr":
      return "вправо";
    case "rl":
      return "влево";
    case "tb":
      return "вниз";
    case "bt":
      return "вверх";
    case "center_out":
      return "из центра";
    case "center_in":
      return "к центру";
  }
}

export function defaultDirectionForCells(cells: GridCell[]): SegmentDirection {
  const b = boundsOf(cells);
  return b.height > b.width ? "tb" : "lr";
}

export function orderSegmentCells(
  cells: GridCell[],
  direction: SegmentDirection,
): { bounds: SelectionBounds; steps: OrderedStep[] } {
  const bounds = boundsOf(cells);
  if (cells.length === 0) return { bounds, steps: [] };

  const copy = [...cells];
  // In a filled block the light runs line after line. A truss, an arch or a slope is one line whatever its shape.
  const rows = new Set(cells.map((c) => c.x)).size * 1.5 <= cells.length;
  const cols = new Set(cells.map((c) => c.y)).size * 1.5 <= cells.length;

  if (direction === "lr") {
    copy.sort((a, b) => (rows ? a.y - b.y : 0) || a.x - b.x || a.y - b.y || a.headNo - b.headNo);
    return {
      bounds,
      steps: copy.map((cell, i) => ({
        cell,
        key: cellCoordKey(cell),
        stepIndex: i + 1,
        waveRank: i + 1,
      })),
    };
  }

  if (direction === "rl") {
    copy.sort((a, b) => (rows ? a.y - b.y : 0) || b.x - a.x || a.y - b.y || a.headNo - b.headNo);
    return {
      bounds,
      steps: copy.map((cell, i) => ({
        cell,
        key: cellCoordKey(cell),
        stepIndex: i + 1,
        waveRank: i + 1,
      })),
    };
  }

  if (direction === "tb") {
    copy.sort((a, b) => (cols ? a.x - b.x : 0) || a.y - b.y || a.x - b.x || a.headNo - b.headNo);
    return {
      bounds,
      steps: copy.map((cell, i) => ({
        cell,
        key: cellCoordKey(cell),
        stepIndex: i + 1,
        waveRank: i + 1,
      })),
    };
  }

  if (direction === "bt") {
    copy.sort((a, b) => (cols ? a.x - b.x : 0) || b.y - a.y || a.x - b.x || a.headNo - b.headNo);
    return {
      bounds,
      steps: copy.map((cell, i) => ({
        cell,
        key: cellCoordKey(cell),
        stepIndex: i + 1,
        waveRank: i + 1,
      })),
    };
  }

  const axisMetric = (c: GridCell): number => {
    if (bounds.width > bounds.height) return Math.abs(c.x - bounds.cx);
    if (bounds.height > bounds.width) return Math.abs(c.y - bounds.cy);
    return Math.hypot(c.x - bounds.cx, c.y - bounds.cy);
  };

  if (direction === "center_out") {
    copy.sort(
      (a, b) =>
        axisMetric(a) - axisMetric(b) ||
        a.y - b.y ||
        a.x - b.x ||
        a.headNo - b.headNo,
    );
  } else {
    copy.sort(
      (a, b) =>
        axisMetric(b) - axisMetric(a) ||
        a.y - b.y ||
        a.x - b.x ||
        a.headNo - b.headNo,
    );
  }

  let wave = 0;
  let prev = NaN;
  const steps: OrderedStep[] = copy.map((cell, i) => {
    const d = axisMetric(cell);
    if (i === 0 || Math.abs(d - prev) > 1e-4) {
      wave++;
      prev = d;
    }
    return {
      cell,
      key: cellCoordKey(cell),
      stepIndex: i + 1,
      waveRank: wave,
    };
  });

  return { bounds, steps };
}

export function computeSegmentArrows(
  steps: OrderedStep[],
  direction: SegmentDirection,
  bounds: SelectionBounds,
): FlowArrow[] {
  if (steps.length < 2) return [];

  if (isLinearSegmentDirection(direction)) {
    const arrows: FlowArrow[] = [];
    for (let i = 0; i < steps.length - 1; i++) {
      const from = steps[i].cell;
      const to = steps[i + 1].cell;
      if (Math.hypot(to.x - from.x, to.y - from.y) <= 3.5) {
        arrows.push({ from, to, wing: "main" });
      }
    }
    return arrows;
  }

  const splitVertical = bounds.height > bounds.width;
  const wingA: OrderedStep[] = [];
  const wingB: OrderedStep[] = [];

  for (const s of steps) {
    if (splitVertical) {
      if (s.cell.y <= bounds.cy + 1e-4) wingA.push(s);
      else wingB.push(s);
    } else {
      if (s.cell.x <= bounds.cx + 1e-4) wingA.push(s);
      else wingB.push(s);
    }
  }

  const buildWing = (wingSteps: OrderedStep[], wing: "left" | "right"): FlowArrow[] => {
    const out: FlowArrow[] = [];
    for (let i = 0; i < wingSteps.length; i++) {
      const u = wingSteps[i];
      let best: OrderedStep | null = null;
      let bestDist = Infinity;
      let bestDelta = Infinity;
      for (let j = i + 1; j < wingSteps.length; j++) {
        const v = wingSteps[j];
        const d = Math.hypot(v.cell.x - u.cell.x, v.cell.y - u.cell.y);
        if (d > 1.5) continue;
        const delta = j - i;
        if (d < bestDist - 1e-6 || (Math.abs(d - bestDist) < 1e-6 && delta < bestDelta)) {
          best = v;
          bestDist = d;
          bestDelta = delta;
        }
      }
      if (best) out.push({ from: u.cell, to: best.cell, wing });
    }
    return out;
  };

  return [...buildWing(wingA, "left"), ...buildWing(wingB, "right")];
}

export function detectGridSegments(cells: GridCell[]): SegmentDef[] {
  if (cells.length === 0) return [];

  const allByCoord = new Map<string, GridCell>();
  for (const c of cells) allByCoord.set(posKey(c.x, c.y), c);

  const hasVerticalNeighbor = (c: GridCell): boolean =>
    allByCoord.has(posKey(c.x, c.y - 1)) || allByCoord.has(posKey(c.x, c.y + 1));

  const hasHorizontalNeighbor = (c: GridCell): boolean =>
    allByCoord.has(posKey(c.x - 1, c.y)) || allByCoord.has(posKey(c.x + 1, c.y));

  const remaining = new Map<string, GridCell>(allByCoord);
  const rawGroups: { cells: GridCell[]; orientation: "h" | "v" }[] = [];

  // Phase 1A: pure contiguous horizontal runs (no touching vertical legs)
  const sortedH = [...remaining.values()].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const start of sortedH) {
    const sk = cellCoordKey(start);
    if (!remaining.has(sk) || hasVerticalNeighbor(start)) continue;
    if (allByCoord.has(posKey(start.x - 1, start.y)) && remaining.has(posKey(start.x - 1, start.y))) {
      continue;
    }
    const run: GridCell[] = [start];
    let curX = start.x + 1;
    while (true) {
      const next = remaining.get(posKey(curX, start.y));
      if (!next || hasVerticalNeighbor(next)) break;
      run.push(next);
      curX++;
    }
    if (run.length >= 2) {
      for (const c of run) remaining.delete(cellCoordKey(c));
      rawGroups.push({ cells: run, orientation: "h" });
    }
  }

  // Phase 1B: pure contiguous vertical runs (no touching horizontal bars)
  const sortedV = [...remaining.values()].sort((a, b) => a.x - b.x || a.y - b.y);
  for (const start of sortedV) {
    const sk = cellCoordKey(start);
    if (!remaining.has(sk) || hasHorizontalNeighbor(start)) continue;
    if (allByCoord.has(posKey(start.x, start.y - 1)) && remaining.has(posKey(start.x, start.y - 1))) {
      continue;
    }
    const run: GridCell[] = [start];
    let curY = start.y + 1;
    while (true) {
      const next = remaining.get(posKey(start.x, curY));
      if (!next || hasHorizontalNeighbor(next)) break;
      run.push(next);
      curY++;
    }
    if (run.length >= 2) {
      for (const c of run) remaining.delete(cellCoordKey(c));
      rawGroups.push({ cells: run, orientation: "v" });
    }
  }

  // Phase 2: greedy longest orthogonal runs for L-junctions or squares
  while (remaining.size > 0) {
    let bestRun: GridCell[] = [];
    let bestOrientation: "h" | "v" = "h";

    for (const c of remaining.values()) {
      if (!remaining.has(posKey(c.x - 1, c.y))) {
        const hRun: GridCell[] = [c];
        let x = c.x + 1;
        while (remaining.has(posKey(x, c.y))) {
          hRun.push(remaining.get(posKey(x, c.y))!);
          x++;
        }
        if (hRun.length > bestRun.length) {
          bestRun = hRun;
          bestOrientation = "h";
        }
      }

      if (!remaining.has(posKey(c.x, c.y - 1))) {
        const vRun: GridCell[] = [c];
        let y = c.y + 1;
        while (remaining.has(posKey(c.x, y))) {
          vRun.push(remaining.get(posKey(c.x, y))!);
          y++;
        }
        if (vRun.length > bestRun.length) {
          bestRun = vRun;
          bestOrientation = "v";
        }
      }
    }

    if (bestRun.length === 0) break;
    for (const c of bestRun) remaining.delete(cellCoordKey(c));
    rawGroups.push({ cells: bestRun, orientation: bestOrientation });
  }

  const stageBounds = boundsOf(cells);
  rawGroups.sort((a, b) => {
    const ba = boundsOf(a.cells);
    const bb = boundsOf(b.cells);
    return ba.cx - bb.cx || ba.minY - bb.minY || ba.minX - bb.minX;
  });

  let legCount = 0;
  let topCount = 0;
  let botCount = 0;
  let rowCount = 0;

  return rawGroups.map((g, idx) => {
    const b = boundsOf(g.cells);
    let name: string;
    if (b.height > b.width) {
      legCount++;
      name = `Стойка ${legCount}`;
    } else if (stageBounds.height > 2 && b.cy <= stageBounds.cy - stageBounds.height * 0.15) {
      topCount++;
      name = topCount === 1 ? "Верх 1" : `Верх ${topCount}`;
    } else if (stageBounds.height > 2 && b.cy >= stageBounds.cy + stageBounds.height * 0.15) {
      botCount++;
      name = botCount === 1 ? "Низ" : `Низ ${botCount}`;
    } else {
      rowCount++;
      name = `Ряд ${rowCount}`;
    }

    return {
      id: `seg-${idx + 1}`,
      name,
      cellKeys: g.cells.map(cellCoordKey),
      direction: defaultDirectionForCells(g.cells),
      color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
    };
  });
}

function chainContourDirections(orderedSegs: SegmentDef[], cellByKey: Map<string, GridCell>, reverseScan: boolean): SegmentDef[] {
  if (orderedSegs.length === 0) return [];

  let prevEnd: GridCell | null = null;
  return orderedSegs.map((seg, idx) => {
    const segCells = seg.cellKeys.map((k) => cellByKey.get(k)).filter((c): c is GridCell => Boolean(c));
    const b = boundsOf(segCells);
    const isVertical = b.height > b.width;
    const optA: SegmentDirection = isVertical ? "bt" : "lr";
    const optB: SegmentDirection = isVertical ? "tb" : "rl";

    let chosenDir: SegmentDirection;
    if (idx === 0 || !prevEnd) {
      chosenDir = isVertical ? "bt" : reverseScan ? "rl" : "lr";
    } else {
      const ordA = orderSegmentCells(segCells, optA).steps;
      const ordB = orderSegmentCells(segCells, optB).steps;
      const startA = ordA[0]?.cell;
      const startB = ordB[0]?.cell;
      const distA = startA ? Math.hypot(startA.x - prevEnd.x, startA.y - prevEnd.y) : Infinity;
      const distB = startB ? Math.hypot(startB.x - prevEnd.x, startB.y - prevEnd.y) : Infinity;
      chosenDir = distA <= distB ? optA : optB;
    }

    const ordered = orderSegmentCells(segCells, chosenDir).steps;
    if (ordered.length > 0) prevEnd = ordered[ordered.length - 1].cell;
    return {
      ...seg,
      direction: chosenDir,
    };
  });
}

export function buildSegmentPreset(
  cells: GridCell[],
  preset: SegmentPresetKind,
  groups?: GroupBucketInput[],
): SegmentDef[] {
  if (cells.length === 0) return [];

  const cellByKey = new Map<string, GridCell>();
  for (const c of cells) cellByKey.set(cellCoordKey(c), c);

  if (preset === "from_groups" && groups && groups.length > 0) {
    const unassigned = new Map<string, GridCell>(cellByKey);
    const groupSegs: { seg: SegmentDef; cx: number; minY: number }[] = [];

    for (const g of groups) {
      const headSet = new Set(g.headNos);
      const dmxSet = new Set(g.dmxKeys.filter(Boolean));
      const hits: GridCell[] = [];
      for (const [k, c] of unassigned.entries()) {
        if ((c.dmx && dmxSet.has(c.dmx)) || headSet.has(c.headNo)) {
          hits.push(c);
          unassigned.delete(k);
        }
      }
      if (hits.length > 0) {
        const b = boundsOf(hits);
        groupSegs.push({
          cx: b.cx,
          minY: b.minY,
          seg: {
            id: `seg-g${g.id}`,
            name: g.name || `G${g.id}`,
            cellKeys: hits.map(cellCoordKey),
            direction: defaultDirectionForCells(hits),
            groupId: g.id,
          },
        });
      }
    }

    if (groupSegs.length > 0) {
      groupSegs.sort((a, b) => a.cx - b.cx || a.minY - b.minY);
      return groupSegs.map((item, idx) => ({
        ...item.seg,
        color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
      }));
    }
  }

  const base = detectGridSegments(cells);
  const stage = boundsOf(cells);

  if (preset === "contour_lr") {
    return chainContourDirections(base, cellByKey, false);
  }

  if (preset === "contour_rl") {
    const rev = [...base].reverse().map((s, i) => ({
      ...s,
      color: SEGMENT_COLORS[i % SEGMENT_COLORS.length],
    }));
    return chainContourDirections(rev, cellByKey, true);
  }

  if (preset === "portal_center_out") {
    return base.map((seg) => {
      const segCells = seg.cellKeys.map((k) => cellByKey.get(k)).filter((c): c is GridCell => Boolean(c));
      const b = boundsOf(segCells);
      let direction: SegmentDirection;
      if (b.height > b.width) {
        direction = "tb";
      } else if (b.minX <= stage.cx + 0.5 && b.maxX >= stage.cx - 0.5) {
        direction = "center_out";
      } else if (b.cx < stage.cx) {
        direction = "rl";
      } else {
        direction = "lr";
      }
      return { ...seg, direction };
    });
  }

  if (preset === "portal_center_in") {
    return base.map((seg) => {
      const segCells = seg.cellKeys.map((k) => cellByKey.get(k)).filter((c): c is GridCell => Boolean(c));
      const b = boundsOf(segCells);
      let direction: SegmentDirection;
      if (b.height > b.width) {
        direction = "bt";
      } else if (b.minX <= stage.cx + 0.5 && b.maxX >= stage.cx - 0.5) {
        direction = "center_in";
      } else if (b.cx < stage.cx) {
        direction = "lr";
      } else {
        direction = "rl";
      }
      return { ...seg, direction };
    });
  }

  if (preset === "legs_alt") {
    let vIdx = 0;
    return base.map((seg) => {
      const segCells = seg.cellKeys.map((k) => cellByKey.get(k)).filter((c): c is GridCell => Boolean(c));
      const b = boundsOf(segCells);
      if (b.height > b.width) {
        const dir: SegmentDirection = vIdx % 2 === 0 ? "tb" : "bt";
        vIdx++;
        return { ...seg, direction: dir };
      }
      const straddlesCenter = b.minX <= stage.cx + 0.5 && b.maxX >= stage.cx - 0.5;
      return { ...seg, direction: straddlesCenter ? "center_out" : "lr" };
    });
  }

  return base;
}

export function computeCompositeSegmentOrder(
  allCells: GridCell[],
  segments: SegmentDef[],
): CompositeSegmentResult {
  if (allCells.length === 0 || segments.length === 0) {
    return { resolved: [], combined: [], transitionArrows: [] };
  }

  const byKey = new Map<string, GridCell>();
  for (const c of allCells) byKey.set(cellCoordKey(c), c);

  const usedGlobalKeys = new Set<string>();
  const resolved: ResolvedSegment[] = [];
  const combined: OrderedStep[] = [];
  const transitionArrows: TransitionArrow[] = [];
  let globalIdx = 1;

  segments.forEach((seg, idx) => {
    const segCells = seg.cellKeys
      .map((k) => byKey.get(k))
      .filter((c): c is GridCell => Boolean(c));
    if (segCells.length === 0) return;

    const color = seg.color ?? SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
    const { bounds, steps } = orderSegmentCells(segCells, seg.direction);
    const localArrows = computeSegmentArrows(steps, seg.direction, bounds).map((a) => ({
      ...a,
      color,
      segmentId: seg.id,
    }));

    const globalSteps: OrderedStep[] = [];
    for (const st of steps) {
      if (usedGlobalKeys.has(st.key)) continue;
      usedGlobalKeys.add(st.key);
      const gs: OrderedStep = {
        cell: st.cell,
        key: st.key,
        stepIndex: globalIdx++,
        waveRank: st.waveRank,
      };
      globalSteps.push(gs);
      combined.push(gs);
    }

    resolved.push({
      segment: seg,
      color,
      cells: segCells,
      bounds,
      steps,
      globalSteps,
      arrows: localArrows,
    });
  });

  for (let i = 0; i < resolved.length - 1; i++) {
    const cur = resolved[i];
    const next = resolved[i + 1];
    if (
      !isLinearSegmentDirection(cur.segment.direction) ||
      !isLinearSegmentDirection(next.segment.direction)
    ) {
      continue;
    }
    const endCell = cur.steps[cur.steps.length - 1]?.cell;
    const startCell = next.steps[0]?.cell;
    if (!endCell || !startCell) continue;
    if (Math.hypot(startCell.x - endCell.x, startCell.y - endCell.y) <= 4.5) {
      transitionArrows.push({ from: endCell, to: startCell });
    }
  }

  return { resolved, combined, transitionArrows };
}

export function remapSegmentsForCells(
  segments: SegmentDef[],
  prevCells: GridCell[],
  nextCells: GridCell[],
): SegmentDef[] {
  if (segments.length === 0) return segments;
  if (nextCells.length === 0) return [];

  // By head element, never by address: all elements of one fixture share the same DMX address.
  const tokenAt = new Map(prevCells.map((c) => [cellCoordKey(c), cellToken(c)]));
  const placeOf = new Map(nextCells.map((c) => [cellToken(c), cellCoordKey(c)]));
  const nextKeys = new Set(nextCells.map(cellCoordKey));

  const out: SegmentDef[] = [];
  for (const seg of segments) {
    const moved = seg.cellKeys.map((key) => {
      const token = tokenAt.get(key);
      return token ? placeOf.get(token) : nextKeys.has(key) ? key : undefined;
    });
    const mappedKeys = [...new Set(moved.filter((k): k is string => Boolean(k)))];
    if (mappedKeys.length > 0) {
      out.push({
        ...seg,
        cellKeys: mappedKeys,
      });
    }
  }
  return out;
}

/**
 * Returns cells of a single segment ordered according to its direction.
 */
export function getSegmentOrderedCells(
  allCells: GridCell[],
  segment: SegmentDef,
): GridCell[] {
  const byCoord = new Map<string, GridCell>();
  for (const c of allCells) byCoord.set(cellCoordKey(c), c);

  const segCells: GridCell[] = [];
  const seen = new Set<string>();
  for (const k of segment.cellKeys) {
    const c = byCoord.get(k);
    if (!c || seen.has(k)) continue;
    seen.add(k);
    segCells.push(c);
  }
  if (segCells.length === 0) return [];
  return orderSegmentCells(segCells, segment.direction).steps.map((s) => s.cell);
}

/**
 * Converts a single segment into a SubgroupDef preserving its exact ordered headNos and dmxKeys.
 */
export function buildSubgroupFromSegment(
  allCells: GridCell[],
  segment: SegmentDef,
  idFactory?: () => string,
): SubgroupDef | null {
  const ordered = getSegmentOrderedCells(allCells, segment);
  if (ordered.length === 0) return null;
  return {
    id: idFactory ? idFactory() : Math.random().toString(36).slice(2, 10),
    name: segment.name,
    groupNo: segment.groupId && segment.groupId > 0 ? segment.groupId : 0,
    orderMode: "selection",
    headNos: ordered.map((c) => c.headNo),
    headTokens: ordered.map(cellToken),
    dmxKeys: ordered.map((c) => c.dmx),
    enabled: true,
  };
}

/**
 * Inserts or updates subgroups from an ordered list of segments without creating duplicates.
 */
export function upsertSubgroupsFromSegments(
  allCells: GridCell[],
  segments: SegmentDef[],
  existingSubgroups: SubgroupDef[],
  idFactory?: () => string,
): { nextSubgroups: SubgroupDef[]; addedCount: number; updatedCount: number } {
  const nextSubgroups = [...existingSubgroups];
  let addedCount = 0;
  let updatedCount = 0;

  for (const seg of segments) {
    const candidate = buildSubgroupFromSegment(allCells, seg, idFactory);
    if (!candidate) continue;

    const matchName = candidate.name.trim().toLowerCase();
    const matchIdx = nextSubgroups.findIndex(
      (s) =>
        (candidate.groupNo > 0 && s.groupNo === candidate.groupNo) ||
        s.name.trim().toLowerCase() === matchName,
    );

    if (matchIdx >= 0) {
      const prev = nextSubgroups[matchIdx];
      nextSubgroups[matchIdx] = {
        ...prev,
        orderMode: "selection",
        headNos: candidate.headNos,
        headTokens: candidate.headTokens,
        dmxKeys: candidate.dmxKeys,
        groupNo: candidate.groupNo || prev.groupNo,
      };
      updatedCount++;
    } else {
      nextSubgroups.push(candidate);
      addedCount++;
    }
  }

  return { nextSubgroups, addedCount, updatedCount };
}
