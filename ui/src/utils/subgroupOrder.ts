import type { GridCell, OrderMode } from "../types";
import { computeGeometricOrder, splitOddEven } from "./geometryOrder.ts";

export function orderCells(
  cells: GridCell[],
  mode: OrderMode,
  selectionOrder?: string[]
): GridCell[] {
  return computeGeometricOrder(cells, mode, selectionOrder).map((s) => s.cell);
}

export type SlicePreset =
  | "top_half"
  | "bottom_half"
  | "left_half"
  | "right_half"
  | "odd"
  | "even"
  | "edges_in"
  | "rows"
  | "cols";

export interface GeneratedSlice {
  name: string;
  orderMode: OrderMode;
  cells: GridCell[];
}

export function buildSlicesFromCells(cells: GridCell[], preset: SlicePreset): GeneratedSlice[] {
  if (cells.length === 0) return [];
  const minX = Math.min(...cells.map((c) => c.x));
  const maxX = Math.max(...cells.map((c) => c.x));
  const minY = Math.min(...cells.map((c) => c.y));
  const maxY = Math.max(...cells.map((c) => c.y));
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  switch (preset) {
    case "top_half":
      return [{ name: "Верх", orderMode: "rows_lr", cells: orderCells(cells.filter((c) => c.y <= midY), "rows_lr") }];
    case "bottom_half":
      return [{ name: "Низ", orderMode: "rows_lr", cells: orderCells(cells.filter((c) => c.y > midY), "rows_lr") }];
    case "left_half":
      return [{ name: "Левая половина", orderMode: "cols_tb", cells: orderCells(cells.filter((c) => c.x <= midX), "cols_tb") }];
    case "right_half":
      return [{ name: "Правая половина", orderMode: "cols_tb", cells: orderCells(cells.filter((c) => c.x > midX), "cols_tb") }];
    case "odd":
      return [{ name: "Нечётные", orderMode: "selection", cells: splitOddEven(cells).odds }];
    case "even":
      return [{ name: "Чётные", orderMode: "selection", cells: splitOddEven(cells).evens }];
    case "edges_in":
      return [{ name: "Края→Центр", orderMode: "edges_in", cells: orderCells(cells, "edges_in") }];
    case "rows": {
      const ys = Array.from(new Set(cells.map((c) => c.y))).sort((a, b) => a - b);
      return ys.map((y) => ({
        name: `Ряд ${y}`,
        orderMode: "rows_lr" as OrderMode,
        cells: orderCells(cells.filter((c) => c.y === y), "rows_lr"),
      }));
    }
    case "cols": {
      const xs = Array.from(new Set(cells.map((c) => c.x))).sort((a, b) => a - b);
      return xs.map((x) => ({
        name: `Столбец ${x}`,
        orderMode: "cols_tb" as OrderMode,
        cells: orderCells(cells.filter((c) => c.x === x), "cols_tb"),
      }));
    }
  }
}
