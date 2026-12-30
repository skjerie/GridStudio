import type { GridCell, OrderMode } from "../types";

export interface SelectionBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface GeometryCellMetric {
  cell: GridCell;
  key: string;
  dx: number;
  dy: number;
  distX: number;
  distY: number;
  distRadial: number;
  distTopCenter: number;
  distBox: number;
  distDiamond: number;
  distBottomCenter: number;
  vWaveDown: number;
  vWaveUp: number;
  angleClock: number;
  diagTlBr: number;
  diagTrBl: number;
  diagBlTr: number;
  diagBrTl: number;
  crossDist: number;
  checkerParity: number;
}

export interface SelectionGeometry {
  bounds: SelectionBounds;
  metrics: GeometryCellMetric[];
}

export interface OrderedStep {
  cell: GridCell;
  key: string;
  stepIndex: number;
  waveRank: number;
}

export interface FlowArrow {
  from: GridCell;
  to: GridCell;
  wing: "left" | "right" | "main";
}

export interface GroupBucketInput {
  id: number;
  name: string;
  headNos: number[];
  dmxKeys: string[];
}

export interface GroupedGeometryOrder {
  groupId: number;
  groupName: string;
  bounds: SelectionBounds;
  steps: OrderedStep[];
  arrows: FlowArrow[];
}

function makeKey(c: GridCell): string {
  return `${c.x},${c.y}`;
}

export function isSymmetricalOrderMode(mode: OrderMode): boolean {
  return (
    mode === "center_out_portal" ||
    mode === "center_in_portal" ||
    mode === "center_out_x" ||
    mode === "center_in_x" ||
    mode === "center_out_y" ||
    mode === "center_in_y" ||
    mode === "center_out" ||
    mode === "edges_in" ||
    mode === "radial_out" ||
    mode === "radial_in" ||
    mode === "box_out" ||
    mode === "box_in" ||
    mode === "diamond_out" ||
    mode === "diamond_in" ||
    mode === "v_wave_down" ||
    mode === "v_wave_up"
  );
}

/** A straight front crossing the grid: whole columns or rows light at once. */
function isFrontMode(mode: OrderMode): boolean {
  return mode === "x_asc" || mode === "x_desc" || mode === "y_asc" || mode === "y_desc";
}

export function isWaveBadgeMode(mode: OrderMode): boolean {
  return (
    isSymmetricalOrderMode(mode) ||
    isFrontMode(mode) ||
    mode === "diag_tl_br" ||
    mode === "diag_tr_bl" ||
    mode === "diag_bl_tr" ||
    mode === "diag_br_tl" ||
    mode === "checkerboard" ||
    mode === "cross_x"
  );
}

function normalizeClockwiseAngle(dx: number, dy: number): number {
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return 0;
  let angle = Math.atan2(dx, -dy);
  if (angle < 0) angle += Math.PI * 2;
  if (angle >= Math.PI * 2 - 1e-9) angle = 0;
  return angle;
}

function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeSpiralInMetrics(metrics: GeometryCellMetric[]): GeometryCellMetric[] {
  let remaining = [...metrics];
  const ordered: GeometryCellMetric[] = [];

  while (remaining.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const m of remaining) {
      if (m.cell.x < minX) minX = m.cell.x;
      if (m.cell.x > maxX) maxX = m.cell.x;
      if (m.cell.y < minY) minY = m.cell.y;
      if (m.cell.y > maxY) maxY = m.cell.y;
    }

    const ring: GeometryCellMetric[] = [];
    const inner: GeometryCellMetric[] = [];

    for (const m of remaining) {
      const onPerimeter =
        m.cell.x === minX || m.cell.x === maxX || m.cell.y === minY || m.cell.y === maxY;
      if (onPerimeter) ring.push(m);
      else inner.push(m);
    }

    const edgeSide = (m: GeometryCellMetric): number => {
      if (m.cell.y === minY) return 0; // Top: left -> right
      if (m.cell.x === maxX) return 1; // Right: top -> bottom
      if (m.cell.y === maxY) return 2; // Bottom: right -> left
      return 3; // Left: bottom -> top
    };

    ring.sort((a, b) => {
      const sa = edgeSide(a);
      const sb = edgeSide(b);
      if (sa !== sb) return sa - sb;
      if (sa === 0) return a.cell.x - b.cell.x || a.cell.headNo - b.cell.headNo;
      if (sa === 1) return a.cell.y - b.cell.y || a.cell.headNo - b.cell.headNo;
      if (sa === 2) return b.cell.x - a.cell.x || a.cell.headNo - b.cell.headNo;
      return b.cell.y - a.cell.y || a.cell.headNo - b.cell.headNo;
    });

    ordered.push(...ring);
    remaining = inner;
  }

  return ordered;
}

export function computeSelectionGeometry(cells: GridCell[]): SelectionGeometry {
  if (cells.length === 0) {
    return {
      bounds: {
        minX: 0,
        maxX: 0,
        minY: 0,
        maxY: 0,
        width: 0,
        height: 0,
        cx: 0,
        cy: 0,
      },
      metrics: [],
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

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);

  const metrics: GeometryCellMetric[] = cells.map((cell) => {
    const dx = cell.x - cx;
    const dy = cell.y - cy;
    const distX = Math.abs(dx);
    const distY = Math.abs(dy);
    const u = maxX > minX ? (cell.x - minX) / spanX : 0.5;
    const v = maxY > minY ? (cell.y - minY) / spanY : 0.5;
    const rawCross = Math.min(Math.abs(u - v), Math.abs(u + v - 1));

    return {
      cell,
      key: makeKey(cell),
      dx,
      dy,
      distX,
      distY,
      // dx, dy are multiples of 0.5, so dx*dx+dy*dy is exact; sqrt of equal sums is bit-identical.
      // (Math.hypot rounds differently for equal radii such as (1,12) and (8,9).)
      distRadial: Math.sqrt(dx * dx + dy * dy),
      distTopCenter: distX + (cell.y - minY),
      distBox: Math.max(distX, distY),
      distDiamond: distX + distY,
      distBottomCenter: distX + (maxY - cell.y),
      vWaveDown: (cell.y - minY) + distX * 0.5,
      vWaveUp: (maxY - cell.y) + distX * 0.5,
      angleClock: normalizeClockwiseAngle(dx, dy),
      diagTlBr: (cell.x - minX) + (cell.y - minY),
      diagTrBl: (maxX - cell.x) + (cell.y - minY),
      diagBlTr: (cell.x - minX) + (maxY - cell.y),
      diagBrTl: (maxX - cell.x) + (maxY - cell.y),
      crossDist: Math.round(rawCross * 100) / 100,
      checkerParity: (cell.x - minX + (cell.y - minY)) % 2,
    };
  });

  return {
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
      cx,
      cy,
    },
    metrics,
  };
}

function assignWaveRanks(
  items: GeometryCellMetric[],
  metricFn: (m: GeometryCellMetric) => number,
  groupEqual: boolean,
): OrderedStep[] {
  if (!groupEqual) {
    return items.map((m, idx) => ({
      cell: m.cell,
      key: m.key,
      stepIndex: idx + 1,
      waveRank: idx + 1,
    }));
  }

  let wave = 0;
  let prevDist = NaN;
  return items.map((m, idx) => {
    const d = metricFn(m);
    if (idx === 0 || Math.abs(d - prevDist) > 1e-4) {
      wave++;
      prevDist = d;
    }
    return {
      cell: m.cell,
      key: m.key,
      stepIndex: idx + 1,
      waveRank: wave,
    };
  });
}

/**
 * Splits cells into odd / even by position ALONG the dominant axis (1st, 3rd, 5th column vs
 * 2nd, 4th, 6th), not by index in the flattened list. Otherwise on a 2D grid the result depends on
 * how many cells sit in each column (6x4 picked whole rows, 5x5 a checkerboard).
 * Single rows and columns behave as before: [1,3,5] then [2,4,6].
 */
export function splitOddEven(cells: GridCell[]): { odds: GridCell[]; evens: GridCell[] } {
  if (cells.length === 0) return { odds: [], evens: [] };
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const c of cells) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }
  const horizontalDominant = maxX - minX >= maxY - minY;
  const line = (c: GridCell) => (horizontalDominant ? c.x : c.y);
  const sorted = [...cells].sort((a, b) =>
    horizontalDominant
      ? a.x - b.x || a.y - b.y || a.headNo - b.headNo
      : a.y - b.y || a.x - b.x || a.headNo - b.headNo,
  );
  const rank = new Map<number, number>();
  for (const c of sorted) if (!rank.has(line(c))) rank.set(line(c), rank.size);
  return {
    odds: sorted.filter((c) => rank.get(line(c))! % 2 === 0),
    evens: sorted.filter((c) => rank.get(line(c))! % 2 === 1),
  };
}

export function computeGeometricOrder(
  cells: GridCell[],
  mode: OrderMode,
  selectionOrder?: string[],
  seed = 1,
): OrderedStep[] {
  if (cells.length === 0) return [];

  const { bounds, metrics } = computeSelectionGeometry(cells);
  const copy = [...metrics];

  switch (mode) {
    case "selection": {
      if (selectionOrder && selectionOrder.length > 0) {
        const rank = new Map<string, number>();
        selectionOrder.forEach((k, i) => rank.set(k, i));
        copy.sort((a, b) => (rank.get(a.key) ?? 999999) - (rank.get(b.key) ?? 999999));
      }
      return assignWaveRanks(copy, () => 0, false);
    }

    // Line after line, the way text is read.
    case "rows_lr":
      copy.sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x || a.cell.headNo - b.cell.headNo);
      return assignWaveRanks(copy, () => 0, false);

    case "rows_rl":
      copy.sort((a, b) => a.cell.y - b.cell.y || b.cell.x - a.cell.x || a.cell.headNo - b.cell.headNo);
      return assignWaveRanks(copy, () => 0, false);

    case "cols_tb":
      copy.sort((a, b) => a.cell.x - b.cell.x || a.cell.y - b.cell.y || a.cell.headNo - b.cell.headNo);
      return assignWaveRanks(copy, () => 0, false);

    case "cols_bt":
      copy.sort((a, b) => a.cell.x - b.cell.x || b.cell.y - a.cell.y || a.cell.headNo - b.cell.headNo);
      return assignWaveRanks(copy, () => 0, false);

    // A front that moves across: everything it meets at once shares a number.
    case "x_asc":
      copy.sort((a, b) => a.cell.x - b.cell.x || a.cell.y - b.cell.y || a.cell.headNo - b.cell.headNo);
      return assignWaveRanks(copy, (m) => m.cell.x, true);

    case "x_desc":
      copy.sort((a, b) => b.cell.x - a.cell.x || a.cell.y - b.cell.y || a.cell.headNo - b.cell.headNo);
      return assignWaveRanks(copy, (m) => m.cell.x, true);

    case "y_asc":
      copy.sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x || a.cell.headNo - b.cell.headNo);
      return assignWaveRanks(copy, (m) => m.cell.y, true);

    case "y_desc":
      copy.sort((a, b) => b.cell.y - a.cell.y || a.cell.x - b.cell.x || a.cell.headNo - b.cell.headNo);
      return assignWaveRanks(copy, (m) => m.cell.y, true);

    case "center_out_portal":
      copy.sort(
        (a, b) =>
          a.distTopCenter - b.distTopCenter ||
          a.cell.y - b.cell.y ||
          a.distX - b.distX ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distTopCenter, true);

    case "center_in_portal":
      copy.sort(
        (a, b) =>
          b.distTopCenter - a.distTopCenter ||
          b.cell.y - a.cell.y ||
          b.distX - a.distX ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distTopCenter, true);

    case "center_out":
      copy.sort(
        (a, b) =>
          a.distTopCenter - b.distTopCenter ||
          a.cell.y - b.cell.y ||
          a.distX - b.distX ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distTopCenter, true);

    case "center_out_x":
      copy.sort(
        (a, b) =>
          a.distX - b.distX ||
          a.cell.y - b.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distX, true);

    case "center_out_y":
      copy.sort(
        (a, b) =>
          a.distY - b.distY ||
          a.distX - b.distX ||
          a.cell.y - b.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distY, true);

    case "edges_in":
      copy.sort(
        (a, b) =>
          b.distTopCenter - a.distTopCenter ||
          b.cell.y - a.cell.y ||
          b.distX - a.distX ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distTopCenter, true);

    case "center_in_x":
      copy.sort(
        (a, b) =>
          b.distX - a.distX ||
          b.cell.y - a.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distX, true);

    case "center_in_y":
      copy.sort(
        (a, b) =>
          b.distY - a.distY ||
          b.distX - a.distX ||
          a.cell.y - b.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distY, true);

    case "radial_out":
      copy.sort(
        (a, b) =>
          a.distRadial - b.distRadial ||
          a.distX - b.distX ||
          a.distY - b.distY ||
          a.cell.x - b.cell.x ||
          a.cell.y - b.cell.y ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distRadial, true);

    case "radial_in":
      copy.sort(
        (a, b) =>
          b.distRadial - a.distRadial ||
          b.distX - a.distX ||
          b.distY - a.distY ||
          a.cell.x - b.cell.x ||
          a.cell.y - b.cell.y ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distRadial, true);

    case "odd_even": {
      const { odds, evens } = splitOddEven(copy.map((m) => m.cell));
      const byKey = new Map(copy.map((m) => [m.key, m]));
      const ordered = [...odds, ...evens].map((c) => byKey.get(makeKey(c))!);
      return assignWaveRanks(ordered, () => 0, false);
    }

    case "snake_x": {
      const rows = new Map<number, GeometryCellMetric[]>();
      for (const m of copy) {
        const list = rows.get(m.cell.y);
        if (list) list.push(m);
        else rows.set(m.cell.y, [m]);
      }
      const ys = [...rows.keys()].sort((a, b) => a - b);
      const out: GeometryCellMetric[] = [];
      ys.forEach((y, rowIdx) => {
        const row = rows.get(y)!;
        row.sort((a, b) =>
          rowIdx % 2 === 0
            ? a.cell.x - b.cell.x || a.cell.headNo - b.cell.headNo
            : b.cell.x - a.cell.x || a.cell.headNo - b.cell.headNo,
        );
        out.push(...row);
      });
      return assignWaveRanks(out, () => 0, false);
    }

    case "snake_y": {
      const cols = new Map<number, GeometryCellMetric[]>();
      for (const m of copy) {
        const list = cols.get(m.cell.x);
        if (list) list.push(m);
        else cols.set(m.cell.x, [m]);
      }
      const xs = [...cols.keys()].sort((a, b) => a - b);
      const out: GeometryCellMetric[] = [];
      xs.forEach((x, colIdx) => {
        const col = cols.get(x)!;
        col.sort((a, b) =>
          colIdx % 2 === 0
            ? a.cell.y - b.cell.y || a.cell.headNo - b.cell.headNo
            : b.cell.y - a.cell.y || a.cell.headNo - b.cell.headNo,
        );
        out.push(...col);
      });
      return assignWaveRanks(out, () => 0, false);
    }

    case "clock_cw":
      copy.sort(
        (a, b) =>
          a.angleClock - b.angleClock ||
          a.distRadial - b.distRadial ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, () => 0, false);

    case "clock_ccw": {
      const ccwScore = (ang: number) => (ang <= 1e-9 ? 0 : Math.PI * 2 - ang);
      copy.sort(
        (a, b) =>
          ccwScore(a.angleClock) - ccwScore(b.angleClock) ||
          a.distRadial - b.distRadial ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, () => 0, false);
    }

    case "spiral_in":
      return assignWaveRanks(computeSpiralInMetrics(copy), () => 0, false);

    case "spiral_out":
      return assignWaveRanks(computeSpiralInMetrics(copy).reverse(), () => 0, false);

    case "diag_tl_br":
      copy.sort(
        (a, b) =>
          a.diagTlBr - b.diagTlBr ||
          a.cell.y - b.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.diagTlBr, true);

    case "diag_tr_bl":
      copy.sort(
        (a, b) =>
          a.diagTrBl - b.diagTrBl ||
          a.cell.y - b.cell.y ||
          b.cell.x - a.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.diagTrBl, true);

    case "diag_bl_tr":
      copy.sort(
        (a, b) =>
          a.diagBlTr - b.diagBlTr ||
          b.cell.y - a.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.diagBlTr, true);

    case "diag_br_tl":
      copy.sort(
        (a, b) =>
          a.diagBrTl - b.diagBrTl ||
          b.cell.y - a.cell.y ||
          b.cell.x - a.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.diagBrTl, true);

    case "box_out":
      copy.sort(
        (a, b) =>
          a.distBox - b.distBox ||
          a.cell.y - b.cell.y ||
          a.distX - b.distX ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distBox, true);

    case "box_in":
      copy.sort(
        (a, b) =>
          b.distBox - a.distBox ||
          b.cell.y - a.cell.y ||
          b.distX - a.distX ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distBox, true);

    case "diamond_out":
      copy.sort(
        (a, b) =>
          a.distDiamond - b.distDiamond ||
          a.cell.y - b.cell.y ||
          a.distX - b.distX ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distDiamond, true);

    case "diamond_in":
      copy.sort(
        (a, b) =>
          b.distDiamond - a.distDiamond ||
          b.cell.y - a.cell.y ||
          b.distX - a.distX ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.distDiamond, true);

    case "v_wave_down":
      copy.sort(
        (a, b) =>
          a.vWaveDown - b.vWaveDown ||
          a.distX - b.distX ||
          a.cell.y - b.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.vWaveDown, true);

    case "v_wave_up":
      copy.sort(
        (a, b) =>
          a.vWaveUp - b.vWaveUp ||
          a.distX - b.distX ||
          b.cell.y - a.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.vWaveUp, true);

    case "checkerboard":
      copy.sort(
        (a, b) =>
          a.checkerParity - b.checkerParity ||
          a.cell.y - b.cell.y ||
          a.cell.x - b.cell.x ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.checkerParity, true);

    case "cross_x":
      copy.sort(
        (a, b) =>
          a.crossDist - b.crossDist ||
          a.distRadial - b.distRadial ||
          a.angleClock - b.angleClock ||
          a.cell.headNo - b.cell.headNo,
      );
      return assignWaveRanks(copy, (m) => m.crossDist, true);

    case "random_geo": {
      copy.sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x || a.cell.headNo - b.cell.headNo);
      const rng = mulberry32(seed);
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      return assignWaveRanks(copy, () => 0, false);
    }
  }
}

/**
 * Generates clean local flow arrows along each fixture wing/truss without drawing
 * noisy crossing lines across empty stage gaps or opposing symmetry halves.
 */
export function computeVisualFlowArrows(
  steps: OrderedStep[],
  mode: OrderMode,
  bounds: SelectionBounds,
): FlowArrow[] {
  if (steps.length < 2) return [];

  // Scatter / parity modes should stay crisp without cross-stage spiderweb lines
  if (mode === "odd_even" || mode === "checkerboard" || mode === "random_geo" || mode === "cross_x") {
    return [];
  }

  // Diagonal wavefronts: point from each cell to the closest cell in the next wave
  if (
    isFrontMode(mode) ||
    mode === "diag_tl_br" ||
    mode === "diag_tr_bl" ||
    mode === "diag_bl_tr" ||
    mode === "diag_br_tl"
  ) {
    const arrows: FlowArrow[] = [];
    for (let i = 0; i < steps.length; i++) {
      const u = steps[i];
      let best: OrderedStep | null = null;
      let bestDist = Infinity;
      for (let j = i + 1; j < steps.length; j++) {
        const v = steps[j];
        if (v.waveRank !== u.waveRank + 1) continue;
        const d = Math.hypot(v.cell.x - u.cell.x, v.cell.y - u.cell.y);
        if (d <= 2.25 && d < bestDist - 1e-6) {
          bestDist = d;
          best = v;
        }
      }
      if (best) arrows.push({ from: u.cell, to: best.cell, wing: "main" });
    }
    return arrows;
  }

  // Clockwise / counter-clockwise closed perimeter loop
  if (mode === "clock_cw" || mode === "clock_ccw") {
    const maxStepDist = Math.max(4.5, Math.hypot(bounds.width, bounds.height) * 0.65);
    const arrows: FlowArrow[] = [];
    for (let i = 0; i < steps.length - 1; i++) {
      const from = steps[i].cell;
      const to = steps[i + 1].cell;
      if (Math.hypot(to.x - from.x, to.y - from.y) <= maxStepDist) {
        arrows.push({ from, to, wing: "main" });
      }
    }
    const last = steps[steps.length - 1].cell;
    const first = steps[0].cell;
    if (steps.length >= 3 && Math.hypot(first.x - last.x, first.y - last.y) <= maxStepDist) {
      arrows.push({ from: last, to: first, wing: "main" });
    }
    return arrows;
  }

  // Spirals connect consecutively along the winding path
  if (mode === "spiral_in" || mode === "spiral_out") {
    const maxStepDist = Math.max(4, Math.hypot(bounds.width, bounds.height) * 0.55);
    const arrows: FlowArrow[] = [];
    for (let i = 0; i < steps.length - 1; i++) {
      const from = steps[i].cell;
      const to = steps[i + 1].cell;
      if (Math.hypot(to.x - from.x, to.y - from.y) <= maxStepDist) {
        arrows.push({ from, to, wing: "main" });
      }
    }
    return arrows;
  }

  if (!isSymmetricalOrderMode(mode)) {
    const maxDist = mode === "selection" ? 4.5 : 3.5;
    const arrows: FlowArrow[] = [];
    for (let i = 0; i < steps.length - 1; i++) {
      const from = steps[i].cell;
      const to = steps[i + 1].cell;
      // Lines are read one by one; an arrow back to the start of the next line only adds noise.
      if (mode.startsWith("rows_") && to.y !== from.y) continue;
      if (mode.startsWith("cols_") && to.x !== from.x) continue;
      if (Math.hypot(to.x - from.x, to.y - from.y) <= maxDist) {
        arrows.push({ from, to, wing: "main" });
      }
    }
    return arrows;
  }

  const splitVertical = mode === "center_out_y" || mode === "center_in_y";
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

  const buildWingArrows = (wingSteps: OrderedStep[], wing: "left" | "right"): FlowArrow[] => {
    const out: FlowArrow[] = [];
    for (let i = 0; i < wingSteps.length; i++) {
      const u = wingSteps[i];
      let best: OrderedStep | null = null;
      let bestDist = Infinity;
      let bestOrderDelta = Infinity;

      for (let j = i + 1; j < wingSteps.length; j++) {
        const v = wingSteps[j];
        const dist = Math.hypot(v.cell.x - u.cell.x, v.cell.y - u.cell.y);
        if (dist > 1.5) continue;
        const orthDist = dist <= 1.05 ? 1 : 2;
        const bestOrth = best ? (bestDist <= 1.05 ? 1 : 2) : 99;
        const orderDelta = j - i;
        if (orthDist < bestOrth || (orthDist === bestOrth && orderDelta < bestOrderDelta)) {
          best = v;
          bestDist = dist;
          bestOrderDelta = orderDelta;
        }
      }

      if (best) {
        out.push({ from: u.cell, to: best.cell, wing });
      }
    }
    return out;
  };

  return [...buildWingArrows(wingA, "left"), ...buildWingArrows(wingB, "right")];
}

export function computeGroupedGeometricOrders(
  cells: GridCell[],
  mode: OrderMode,
  groups: GroupBucketInput[],
  selectionOrder?: string[],
  seed = 1,
): { buckets: GroupedGeometryOrder[]; combined: OrderedStep[] } {
  if (cells.length === 0) return { buckets: [], combined: [] };

  const unassigned = new Map<string, GridCell>();
  for (const c of cells) unassigned.set(makeKey(c), c);

  const rawBuckets: { id: number; name: string; cells: GridCell[] }[] = [];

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
      rawBuckets.push({ id: g.id, name: g.name, cells: hits });
    }
  }

  if (unassigned.size > 0) {
    rawBuckets.push({
      id: 0,
      name: "Остальные",
      cells: [...unassigned.values()],
    });
  }

  const buckets: GroupedGeometryOrder[] = [];
  const combined: OrderedStep[] = [];
  let globalIdx = 1;

  for (const b of rawBuckets) {
    const geom = computeSelectionGeometry(b.cells);
    const localSteps = computeGeometricOrder(b.cells, mode, selectionOrder, seed);
    const arrows = computeVisualFlowArrows(localSteps, mode, geom.bounds);
    buckets.push({
      groupId: b.id,
      groupName: b.name,
      bounds: geom.bounds,
      steps: localSteps,
      arrows,
    });
    for (const st of localSteps) {
      combined.push({
        cell: st.cell,
        key: st.key,
        stepIndex: globalIdx++,
        waveRank: st.waveRank,
      });
    }
  }

  return { buckets, combined };
}

const ORDER_LABELS: Record<OrderMode, string> = {
  selection: "Как выделил",
  rows_lr: "Слева направо",
  rows_rl: "Справа налево",
  cols_tb: "Сверху вниз",
  cols_bt: "Снизу вверх",
  x_asc: "Волна вправо",
  x_desc: "Волна влево",
  y_asc: "Волна вниз",
  y_desc: "Волна вверх",
  center_out_portal: "Портал, из центра",
  center_in_portal: "Портал, к центру",
  center_out: "Из центра",
  edges_in: "К центру",
  center_out_x: "Из центра вбок",
  center_in_x: "С боков к центру",
  center_out_y: "Из центра вверх и вниз",
  center_in_y: "Сверху и снизу к центру",
  radial_out: "Кругами наружу",
  radial_in: "Кругами внутрь",
  odd_even: "Через один",
  snake_x: "Змейка рядами",
  snake_y: "Змейка столбцами",
  clock_cw: "По часовой",
  clock_ccw: "Против часовой",
  spiral_out: "Спираль наружу",
  spiral_in: "Спираль внутрь",
  diag_tl_br: "Диагональ вправо вниз",
  diag_tr_bl: "Диагональ влево вниз",
  diag_bl_tr: "Диагональ вправо вверх",
  diag_br_tl: "Диагональ влево вверх",
  box_out: "Рамки наружу",
  box_in: "Рамки внутрь",
  diamond_out: "Ромбом наружу",
  diamond_in: "Ромбом внутрь",
  v_wave_down: "Клин вниз",
  v_wave_up: "Клин вверх",
  checkerboard: "Шахматы",
  cross_x: "Крест",
  random_geo: "Случайно",
};

export function getOrderModeLabel(mode: OrderMode): string {
  return ORDER_LABELS[mode];
}

export function flipOrderMode(mode: OrderMode): OrderMode {
  switch (mode) {
    case "rows_lr":
      return "rows_rl";
    case "rows_rl":
      return "rows_lr";
    case "cols_tb":
      return "cols_bt";
    case "cols_bt":
      return "cols_tb";
    case "x_asc":
      return "x_desc";
    case "x_desc":
      return "x_asc";
    case "y_asc":
      return "y_desc";
    case "y_desc":
      return "y_asc";
    case "center_out_portal":
      return "center_in_portal";
    case "center_in_portal":
      return "center_out_portal";
    case "center_out":
      return "edges_in";
    case "edges_in":
      return "center_out";
    case "center_out_x":
      return "center_in_x";
    case "center_in_x":
      return "center_out_x";
    case "center_out_y":
      return "center_in_y";
    case "center_in_y":
      return "center_out_y";
    case "radial_out":
      return "radial_in";
    case "radial_in":
      return "radial_out";
    case "clock_cw":
      return "clock_ccw";
    case "clock_ccw":
      return "clock_cw";
    case "spiral_in":
      return "spiral_out";
    case "spiral_out":
      return "spiral_in";
    case "diag_tl_br":
      return "diag_br_tl";
    case "diag_br_tl":
      return "diag_tl_br";
    case "diag_tr_bl":
      return "diag_bl_tr";
    case "diag_bl_tr":
      return "diag_tr_bl";
    case "box_out":
      return "box_in";
    case "box_in":
      return "box_out";
    case "diamond_out":
      return "diamond_in";
    case "diamond_in":
      return "diamond_out";
    case "v_wave_down":
      return "v_wave_up";
    case "v_wave_up":
      return "v_wave_down";
    default:
      return mode;
  }
}
