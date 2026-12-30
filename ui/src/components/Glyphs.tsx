import React, { useMemo } from "react";
import type { GridCell, OrderMode } from "../types";
import { computeGeometricOrder } from "../utils/geometryOrder";
import { arrangeCellsInShape, type ShapeKind } from "../utils/shapeLayouts";

const sample = (cols: number, rows: number): GridCell[] =>
  Array.from({ length: cols * rows }, (_, i) => ({
    x: (i % cols) + 1,
    y: Math.floor(i / cols) + 1,
    headNo: i + 1,
    elementNo: 0,
    dmx: "",
    label: "",
    role: "other",
    duplicateHeadNo: false,
    missing: false,
  }));

const FIELD = sample(7, 5);

/** The order drawn by the order itself: the sooner a dot is reached, the brighter it is. */
export const OrderGlyph: React.FC<{ mode: OrderMode }> = React.memo(({ mode }) => {
  const dots = useMemo(() => {
    const steps = computeGeometricOrder(FIELD, mode, [], 3);
    const last = Math.max(1, ...steps.map((s) => s.waveRank));
    return steps.map((s) => ({ x: s.cell.x, y: s.cell.y, k: 1 - (s.waveRank - 1) / Math.max(1, last - 1) }));
  }, [mode]);
  return (
    <svg className="glyph" viewBox="0 0 42 30" aria-hidden="true">
      {dots.map((d) => (
        <rect key={`${d.x},${d.y}`} x={d.x * 6 - 5} y={d.y * 6 - 5} width="4" height="4" rx="1.2" opacity={0.12 + d.k * 0.88} />
      ))}
    </svg>
  );
});
OrderGlyph.displayName = "OrderGlyph";

export const ShapeGlyph: React.FC<{ shape: ShapeKind }> = React.memo(({ shape }) => {
  const { cells, w, h } = useMemo(() => {
    const placed = arrangeCellsInShape(sample(shape === "matrix" ? 12 : 16, 1), shape, 1, 1);
    return { cells: placed, w: Math.max(...placed.map((c) => c.x)), h: Math.max(...placed.map((c) => c.y)) };
  }, [shape]);
  return (
    <svg className="glyph" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {cells.map((c) => (
        <rect key={c.headNo} x={c.x - 0.88} y={c.y - 0.88} width="0.76" height="0.76" rx="0.2" />
      ))}
    </svg>
  );
});
ShapeGlyph.displayName = "ShapeGlyph";
