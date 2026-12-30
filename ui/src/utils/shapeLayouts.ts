import type { GridCell } from "../types";

export type ShapeKind =
  | "circle"
  | "square"
  | "rectangle"
  | "triangle"
  | "diamond"
  | "arc"
  | "portal"
  | "matrix";

export const SHAPE_OPTIONS: { value: ShapeKind; label: string; title: string }[] = [
  { value: "circle", label: "Круг", title: "Разложить выбранные приборы по окружности" },
  { value: "square", label: "Квадрат", title: "Разложить выбранные приборы по контуру квадрата" },
  { value: "rectangle", label: "Прямоугольник", title: "Разложить выбранные приборы по контуру прямоугольника 2:1" },
  { value: "triangle", label: "Треугольник", title: "Разложить выбранные приборы в треугольник / V-клин" },
  { value: "diamond", label: "Ромб", title: "Разложить выбранные приборы по контуру ромба" },
  { value: "arc", label: "Дуга", title: "Разложить выбранные приборы веером / дугой" },
  { value: "portal", label: "Портал", title: "Разложить выбранные приборы П-образным порталом (верх + стойки)" },
  { value: "matrix", label: "Матрица", title: "Упаковать выбранные приборы в плотную прямоугольную матрицу" },
];

interface Point {
  x: number;
  y: number;
}

function posKey(x: number, y: number): string {
  return `${x},${y}`;
}

function claimNearestFree(
  rawX: number,
  rawY: number,
  minX: number,
  minY: number,
  used: Set<string>,
): Point {
  const baseX = Math.max(minX, Math.round(rawX));
  const baseY = Math.max(minY, Math.round(rawY));
  if (!used.has(posKey(baseX, baseY))) {
    used.add(posKey(baseX, baseY));
    return { x: baseX, y: baseY };
  }

  for (let radius = 1; radius <= 32; radius += 1) {
    let best: Point | null = null;
    let bestDist = Infinity;
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const cx = baseX + dx;
        const cy = baseY + dy;
        if (cx < minX || cy < minY) continue;
        if (used.has(posKey(cx, cy))) continue;
        const d = (cx - rawX) ** 2 + (cy - rawY) ** 2;
        if (d < bestDist - 1e-9) {
          bestDist = d;
          best = { x: cx, y: cy };
        }
      }
    }
    if (best) {
      used.add(posKey(best.x, best.y));
      return best;
    }
  }

  let fallbackX = baseX;
  while (used.has(posKey(fallbackX, baseY))) fallbackX += 1;
  used.add(posKey(fallbackX, baseY));
  return { x: fallbackX, y: baseY };
}

function samplePolylinePoints(vertices: [number, number][], count: number, closed: boolean): Point[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: vertices[0][0], y: vertices[0][1] }];

  const segs: { ax: number; ay: number; bx: number; by: number; len: number }[] = [];
  const limit = closed ? vertices.length : vertices.length - 1;
  let totalLen = 0;

  for (let i = 0; i < limit; i += 1) {
    const [ax, ay] = vertices[i];
    const [bx, by] = vertices[(i + 1) % vertices.length];
    const len = Math.hypot(bx - ax, by - ay);
    segs.push({ ax, ay, bx, by, len });
    totalLen += len;
  }

  if (totalLen <= 1e-6) {
    return Array.from({ length: count }, () => ({ x: vertices[0][0], y: vertices[0][1] }));
  }

  const pts: Point[] = [];
  const denom = closed ? count : count - 1;
  for (let i = 0; i < count; i += 1) {
    const targetDist = denom === 0 ? 0 : (i / denom) * totalLen;
    let accum = 0;
    let placed = false;
    for (const seg of segs) {
      if (accum + seg.len >= targetDist - 1e-9 || seg === segs[segs.length - 1]) {
        const localT = seg.len > 1e-9 ? Math.max(0, Math.min(1, (targetDist - accum) / seg.len)) : 0;
        pts.push({
          x: seg.ax + (seg.bx - seg.ax) * localT,
          y: seg.ay + (seg.by - seg.ay) * localT,
        });
        placed = true;
        break;
      }
      accum += seg.len;
    }
    if (!placed) {
      const last = vertices[vertices.length - 1];
      pts.push({ x: last[0], y: last[1] });
    }
  }
  return pts;
}

function buildIdealShapePoints(n: number, shape: ShapeKind): Point[] {
  if (n <= 0) return [];
  if (n === 1) return [{ x: 0, y: 0 }];

  switch (shape) {
    case "circle": {
      const r = Math.max(2, n / (2 * Math.PI) * 1.35);
      return Array.from({ length: n }, (_, i) => {
        const theta = -Math.PI / 2 + (i / n) * 2 * Math.PI;
        return {
          x: r + r * Math.cos(theta),
          y: r + r * Math.sin(theta),
        };
      });
    }

    case "square": {
      const side = Math.max(2, Math.ceil(n / 4));
      return samplePolylinePoints(
        [
          [0, 0],
          [side, 0],
          [side, side],
          [0, side],
        ],
        n,
        true,
      );
    }

    case "rectangle": {
      const h = Math.max(2, Math.ceil(n / 6));
      const w = Math.max(h + 2, Math.ceil((n - 2 * h) / 2) + 2);
      return samplePolylinePoints(
        [
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
        ],
        n,
        true,
      );
    }

    case "triangle": {
      const side = Math.max(3, Math.ceil(n / 3) + 1);
      const h = Math.max(2, Math.round(side * 0.85));
      return samplePolylinePoints(
        [
          [side / 2, 0],
          [side, h],
          [0, h],
        ],
        n,
        true,
      );
    }

    case "diamond": {
      const half = Math.max(2, Math.ceil(n / 4));
      return samplePolylinePoints(
        [
          [half, 0],
          [half * 2, half],
          [half, half * 2],
          [0, half],
        ],
        n,
        true,
      );
    }

    case "arc": {
      const r = Math.max(3, Math.ceil(n * 0.65));
      const startAngle = (-5 * Math.PI) / 6;
      const endAngle = -Math.PI / 6;
      return Array.from({ length: n }, (_, i) => {
        const t = n <= 1 ? 0.5 : i / (n - 1);
        const theta = startAngle + t * (endAngle - startAngle);
        return {
          x: r + r * Math.cos(theta),
          y: r + r * Math.sin(theta),
        };
      });
    }

    case "portal": {
      const sideH = Math.max(2, Math.floor(n / 3));
      const topW = Math.max(3, n - sideH * 2 + 1);
      return samplePolylinePoints(
        [
          [0, sideH],
          [0, 0],
          [topW, 0],
          [topW, sideH],
        ],
        n,
        false,
      );
    }

    case "matrix": {
      const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
      return Array.from({ length: n }, (_, i) => ({
        x: i % cols,
        y: Math.floor(i / cols),
      }));
    }
  }
}

export function arrangeCellsInShape(
  cells: GridCell[],
  shape: ShapeKind,
  originX?: number,
  originY?: number,
): GridCell[] {
  if (cells.length === 0) return [];

  const minX = Math.max(
    1,
    originX ?? cells.reduce((min, c) => Math.min(min, c.x), cells[0].x),
  );
  const minY = Math.max(
    1,
    originY ?? cells.reduce((min, c) => Math.min(min, c.y), cells[0].y),
  );

  // Preserve predictable reading order before reshaping
  const orderedInput = [...cells].sort((a, b) => a.y - b.y || a.x - b.x || a.headNo - b.headNo);
  const rawPts = buildIdealShapePoints(orderedInput.length, shape);

  // Normalize rawPts so min coordinate starts at (0, 0)
  const rawMinX = rawPts.reduce((m, p) => Math.min(m, p.x), rawPts[0].x);
  const rawMinY = rawPts.reduce((m, p) => Math.min(m, p.y), rawPts[0].y);

  const used = new Set<string>();
  return orderedInput.map((cell, idx) => {
    const targetX = minX + (rawPts[idx].x - rawMinX);
    const targetY = minY + (rawPts[idx].y - rawMinY);
    const placed = claimNearestFree(targetX, targetY, minX, minY, used);
    return {
      ...cell,
      x: placed.x,
      y: placed.y,
    };
  });
}

/**
 * Same shapes, but a multi-element fixture is one point of the shape: its elements stay together.
 */
export function arrangeHeadsInShape(
  cells: GridCell[],
  shape: ShapeKind,
  minX: number,
  minY: number,
): GridCell[] {
  const byHead = new Map<number, GridCell[]>();
  for (const c of cells) {
    const list = byHead.get(c.headNo);
    if (list) list.push(c);
    else byHead.set(c.headNo, [c]);
  }
  const blocks = new Map(
    [...byHead.entries()].map(([head, list]) => {
      const x = Math.min(...list.map((c) => c.x));
      const y = Math.min(...list.map((c) => c.y));
      return [head, { x, y, list }] as const;
    }),
  );
  const all = [...blocks.values()];
  const stepX = Math.max(...all.map((b) => Math.max(...b.list.map((c) => c.x)) - b.x + 1));
  const stepY = Math.max(...all.map((b) => Math.max(...b.list.map((c) => c.y)) - b.y + 1));
  const points = arrangeCellsInShape(
    all.map((b) => ({ ...b.list[0], x: b.x, y: b.y })),
    shape,
    minX,
    minY,
  );
  return points.flatMap((p) => {
    const b = blocks.get(p.headNo)!;
    return b.list.map((c) => ({
      ...c,
      x: minX + (p.x - minX) * stepX + (c.x - b.x),
      y: minY + (p.y - minY) * stepY + (c.y - b.y),
    }));
  });
}
