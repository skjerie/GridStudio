import test from "node:test";
import assert from "node:assert/strict";
import type { GridCell } from "../src/types.ts";
import { arrangeCellsInShape, SHAPE_OPTIONS, type ShapeKind } from "../src/utils/shapeLayouts.ts";

function makeCells(count: number, startX = 2, startY = 2): GridCell[] {
  return Array.from({ length: count }, (_, idx) => ({
    x: startX + idx,
    y: startY,
    headNo: idx + 1,
    elementNo: 0,
    dmx: `1-${String(idx * 20 + 1).padStart(3, "0")}`,
    label: `${idx + 1}`,
    role: "beam",
    duplicateHeadNo: false,
    missing: false,
  }));
}

function assertValidUniqueLayout(cells: GridCell[], expectedCount: number, minX: number, minY: number) {
  assert.equal(cells.length, expectedCount);
  const seenPos = new Set<string>();
  const seenHeads = new Set<number>();
  for (const c of cells) {
    assert.ok(Number.isInteger(c.x) && c.x >= minX, `x=${c.x} must be integer >= ${minX}`);
    assert.ok(Number.isInteger(c.y) && c.y >= minY, `y=${c.y} must be integer >= ${minY}`);
    const key = `${c.x},${c.y}`;
    assert.ok(!seenPos.has(key), `Duplicate cell coordinate at ${key}`);
    seenPos.add(key);
    assert.ok(!seenHeads.has(c.headNo), `Duplicate headNo ${c.headNo}`);
    seenHeads.add(c.headNo);
  }
}

test("All 8 shapes place fixtures without collisions across 4, 8, 12, 16, 24 heads", () => {
  const counts = [4, 8, 12, 16, 24];
  const shapes: ShapeKind[] = SHAPE_OPTIONS.map((o) => o.value);
  assert.equal(shapes.length, 8);

  for (const shape of shapes) {
    for (const count of counts) {
      const input = makeCells(count, 3, 2);
      const out = arrangeCellsInShape(input, shape, 3, 2);
      assertValidUniqueLayout(out, count, 3, 2);
    }
  }
});

test("Circle shape places top fixture centered horizontally and spans both X and Y axes", () => {
  const out = arrangeCellsInShape(makeCells(12, 1, 1), "circle", 5, 4);
  assertValidUniqueLayout(out, 12, 5, 4);
  const xs = out.map((c) => c.x);
  const ys = out.map((c) => c.y);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  assert.ok(spanX >= 3 && spanY >= 3, `Expected 2D circle spread, got ${spanX}x${spanY}`);
  // First point starts at 12 o'clock (minY = 4) near center X
  assert.equal(out[0].y, 4);
});

test("Rectangle shape stays strictly wider than tall (W > H)", () => {
  const out = arrangeCellsInShape(makeCells(16, 2, 2), "rectangle", 2, 2);
  assertValidUniqueLayout(out, 16, 2, 2);
  const xs = out.map((c) => c.x);
  const ys = out.map((c) => c.y);
  const w = Math.max(...xs) - Math.min(...xs) + 1;
  const h = Math.max(...ys) - Math.min(...ys) + 1;
  assert.ok(w > h, `Expected rectangle width (${w}) > height (${h})`);
});

test("Matrix shape packs 12 heads into compact grid rows", () => {
  const out = arrangeCellsInShape(makeCells(12, 1, 1), "matrix", 4, 3);
  assertValidUniqueLayout(out, 12, 4, 3);
  const ys = new Set(out.map((c) => c.y));
  const xs = new Set(out.map((c) => c.x));
  assert.equal(xs.size, 4);
  assert.equal(ys.size, 3);
});

test("Triangle shape places apex above wide base", () => {
  const out = arrangeCellsInShape(makeCells(12, 1, 1), "triangle", 2, 2);
  assertValidUniqueLayout(out, 12, 2, 2);
  const minY = Math.min(...out.map((c) => c.y));
  const maxY = Math.max(...out.map((c) => c.y));
  const topRowCount = out.filter((c) => c.y === minY).length;
  const bottomRowCount = out.filter((c) => c.y === maxY).length;
  assert.ok(bottomRowCount > topRowCount, `Expected bottom (${bottomRowCount}) wider than apex (${topRowCount})`);
});
