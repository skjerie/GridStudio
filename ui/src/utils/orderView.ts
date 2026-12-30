import type { GridCell, OrderMode, SegmentDef } from "../types";
import type { GroupBucketInput, OrderedStep } from "./geometryOrder.ts";
import {
  computeGeometricOrder,
  computeGroupedGeometricOrders,
  computeSelectionGeometry,
  computeVisualFlowArrows,
  isSymmetricalOrderMode,
  isWaveBadgeMode,
} from "./geometryOrder.ts";
import type { PickUnit } from "./gridOps.ts";
import { computeMatricksSlices } from "./matricks.ts";
import { computeCompositeSegmentOrder } from "./segmentOrder.ts";

export const ORDER_COLOR = 0x5cc8e0;

export interface OrderArrow {
  from: { x: number; y: number };
  to: { x: number; y: number };
  color: number;
  /** A jump between two segments, drawn quieter than the movement itself. */
  jump?: boolean;
}

export interface OrderView {
  /** Real cells in the order in which they go to the console. */
  ordered: GridCell[];
  badges: Map<string, { text: string; color: number }>;
  arrows: OrderArrow[];
  centers: { x: number; y: number }[];
  /** When each cell lights up while the order is played back. */
  ranks: Map<string, number>;
}

const keyOf = (c: { x: number; y: number }) => `${c.x},${c.y}`;

interface Item {
  /** Stands for the item in all geometry: the cell itself or the centre of a multi-element fixture. */
  rep: GridCell;
  cells: GridCell[];
}

/** In head mode a fixture is one point, so an 18-element bar takes one step of the order and not eighteen. */
export function toItems(cells: readonly GridCell[], unit: PickUnit): Item[] {
  if (unit === "cell") return cells.map((c) => ({ rep: c, cells: [c] }));
  const byHead = new Map<number, GridCell[]>();
  for (const c of cells) {
    const list = byHead.get(c.headNo);
    if (list) list.push(c);
    else byHead.set(c.headNo, [c]);
  }
  return [...byHead.values()].map((list) => {
    if (list.length === 1) return { rep: list[0], cells: list };
    const xs = list.map((c) => c.x);
    const ys = list.map((c) => c.y);
    return {
      rep: {
        ...list[0],
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      },
      cells: [...list].sort((a, b) => a.elementNo - b.elementNo),
    };
  });
}

export const EMPTY_ORDER: OrderView = {
  ordered: [],
  badges: new Map(),
  arrows: [],
  centers: [],
  ranks: new Map(),
};

/** The order of the selection by geometry. `cells` come in the order in which they were picked. */
export function viewOfSelection(
  cells: readonly GridCell[],
  unit: PickUnit,
  mode: OrderMode,
  seed: number,
  groups: GroupBucketInput[] | null
): OrderView {
  if (cells.length === 0) return EMPTY_ORDER;
  const items = toItems(cells, unit);
  const byRep = new Map(items.map((i) => [keyOf(i.rep), i]));
  const reps = items.map((i) => i.rep);
  const picked = reps.map(keyOf);

  let steps: OrderedStep[];
  let arrows: OrderArrow[] = [];
  let centers: { x: number; y: number }[] = [];
  const showsCenter = isSymmetricalOrderMode(mode) || /^(clock|spiral|cross)/.test(mode);
  if (groups && groups.length > 0) {
    const g = computeGroupedGeometricOrders(reps, mode, groups, picked, seed);
    steps = g.combined;
    arrows = g.buckets.flatMap((b) => b.arrows).map((a) => ({ from: a.from, to: a.to, color: ORDER_COLOR }));
    centers = g.buckets.map((b) => ({ x: b.bounds.cx, y: b.bounds.cy }));
  } else {
    const { bounds } = computeSelectionGeometry(reps);
    steps = computeGeometricOrder(reps, mode, picked, seed);
    arrows = computeVisualFlowArrows(steps, mode, bounds).map((a) => ({
      from: a.from,
      to: a.to,
      color: ORDER_COLOR,
    }));
    centers = [{ x: bounds.cx, y: bounds.cy }];
  }

  const byWave = isWaveBadgeMode(mode);
  const badges: OrderView["badges"] = new Map();
  const ranks: OrderView["ranks"] = new Map();
  const ordered: GridCell[] = [];
  for (const s of steps) {
    const item = byRep.get(s.key)!;
    const rank = byWave ? s.waveRank : s.stepIndex;
    ordered.push(...item.cells);
    if (steps.length > 1) badges.set(keyOf(item.cells[0]), { text: String(rank), color: ORDER_COLOR });
    for (const c of item.cells) ranks.set(keyOf(c), rank);
  }
  return { ordered, badges, arrows, centers: showsCenter ? centers : [], ranks };
}

/** The route through the segments, one after another. */
export function viewOfSegments(cells: readonly GridCell[], segments: SegmentDef[]): OrderView {
  const comp = computeCompositeSegmentOrder([...cells], segments);
  const badges: OrderView["badges"] = new Map();
  const ranks: OrderView["ranks"] = new Map();
  const arrows: OrderArrow[] = comp.transitionArrows.map((t) => ({
    from: t.from,
    to: t.to,
    color: 0x8f969d,
    jump: true,
  }));
  // One count runs through the whole route. Inside a "from the centre" stretch both halves share a number.
  let done = 0;
  for (const seg of comp.resolved) {
    const byWave = seg.segment.direction === "center_out" || seg.segment.direction === "center_in";
    let last = 0;
    seg.steps.forEach((s, i) => {
      if (badges.has(s.key)) return;
      const n = byWave ? s.waveRank : i + 1;
      last = Math.max(last, n);
      badges.set(s.key, { text: String(done + n), color: seg.color });
      ranks.set(s.key, done + n);
    });
    done += last;
    for (const a of seg.arrows) arrows.push({ from: a.from, to: a.to, color: seg.color });
  }
  return { ordered: comp.combined.map((s) => s.cell), badges, arrows, centers: [], ranks };
}

/** Steps of a blocks / groups / wings split. Whole fixtures stay whole in head mode. */
export function splitSteps(
  cells: readonly GridCell[],
  unit: PickUnit,
  blocks: number,
  groups: number,
  wings: number
): GridCell[][] {
  const items = toItems(cells, unit);
  const byRep = new Map(items.map((i) => [keyOf(i.rep), i.cells]));
  return computeMatricksSlices(
    items.map((i) => i.rep),
    blocks,
    groups,
    wings
  ).map((slice) => slice.flatMap((r) => byRep.get(keyOf(r))!));
}
