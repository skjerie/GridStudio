import type { GridCell, OrderMode } from "../types";
import { computeGeometricOrder } from "./geometryOrder";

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
      return [{ name: "Верх", orderMode: "x_asc", cells: orderCells(cells.filter((c) => c.y <= midY), "x_asc") }];
    case "bottom_half":
      return [{ name: "Низ", orderMode: "x_asc", cells: orderCells(cells.filter((c) => c.y > midY), "x_asc") }];
    case "left_half":
      return [{ name: "Лево", orderMode: "y_asc", cells: orderCells(cells.filter((c) => c.x <= midX), "y_asc") }];
    case "right_half":
      return [{ name: "Право", orderMode: "y_asc", cells: orderCells(cells.filter((c) => c.x > midX), "y_asc") }];
    case "odd": {
      const s = orderCells(cells, "x_asc");
      return [{ name: "Нечёт", orderMode: "selection", cells: s.filter((_, i) => i % 2 === 0) }];
    }
    case "even": {
      const s = orderCells(cells, "x_asc");
      return [{ name: "Чёт", orderMode: "selection", cells: s.filter((_, i) => i % 2 === 1) }];
    }
    case "edges_in":
      return [{ name: "Края→Центр", orderMode: "edges_in", cells: orderCells(cells, "edges_in") }];
    case "rows": {
      const ys = Array.from(new Set(cells.map((c) => c.y))).sort((a, b) => a - b);
      return ys.map((y, idx) => ({
        name: `Строка Y${y} (#${idx + 1})`,
        orderMode: "x_asc" as OrderMode,
        cells: orderCells(cells.filter((c) => c.y === y), "x_asc"),
      }));
    }
    case "cols": {
      const xs = Array.from(new Set(cells.map((c) => c.x))).sort((a, b) => a - b);
      return xs.map((x, idx) => ({
        name: `Колонка X${x} (#${idx + 1})`,
        orderMode: "y_asc" as OrderMode,
        cells: orderCells(cells.filter((c) => c.x === x), "y_asc"),
      }));
    }
  }
}
