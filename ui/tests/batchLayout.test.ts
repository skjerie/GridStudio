import test from "node:test";
import assert from "node:assert/strict";
import type { GridCell } from "../src/types.ts";
import { arrangeCellsInGridWrap, buildChunkSlices } from "../src/utils/batchLayout.ts";

function makeOrdinaryCells(count: number): GridCell[] {
  return Array.from({ length: count }, (_, i) => ({
    x: i + 1,
    y: 1,
    headNo: i + 1,
    elementNo: 0,
    dmx: `1-${String(i + 1).padStart(3, "0")}`,
    label: String(i + 1),
    role: "beam",
    duplicateHeadNo: false,
    missing: false,
  }));
}

function makeMultiBars(barCount: number, elsPerBar: number): GridCell[] {
  const out: GridCell[] = [];
  for (let b = 0; b < barCount; b++) {
    const headNo = 101 + b;
    for (let e = 1; e <= elsPerBar; e++) {
      out.push({
        x: e,
        y: b + 1,
        headNo,
        elementNo: e,
        dmx: `9-001`,
        label: `${headNo}.${e}`,
        role: "wash",
        duplicateHeadNo: false,
        missing: false,
      });
    }
  }
  return out;
}

test("arrangeCellsInGridWrap arranges 24 ordinary heads horizontally and vertically by 10 without overlaps", () => {
  const cells = makeOrdinaryCells(24);

  const horiz = arrangeCellsInGridWrap(
    cells,
    { axis: "horizontal", perLine: 10, gap: 0, snake: false, unit: "cell" },
    2,
    3
  );
  assert.equal(horiz.length, 24);
  assert.deepEqual({ x: horiz[0].x, y: horiz[0].y }, { x: 2, y: 3 });
  assert.deepEqual({ x: horiz[9].x, y: horiz[9].y }, { x: 11, y: 3 });
  assert.deepEqual({ x: horiz[10].x, y: horiz[10].y }, { x: 2, y: 4 });
  assert.deepEqual({ x: horiz[23].x, y: horiz[23].y }, { x: 5, y: 5 });
  assert.equal(new Set(horiz.map((c) => `${c.x},${c.y}`)).size, 24);

  const vertGapSnake = arrangeCellsInGridWrap(
    cells,
    { axis: "vertical", perLine: 10, gap: 1, snake: true, unit: "cell" },
    1,
    1
  );
  assert.equal(vertGapSnake.length, 24);
  // First col: x=1, y=1..10
  assert.deepEqual({ x: vertGapSnake[0].x, y: vertGapSnake[0].y }, { x: 1, y: 1 });
  assert.deepEqual({ x: vertGapSnake[9].x, y: vertGapSnake[9].y }, { x: 1, y: 10 });
  // Second col with gap=1 -> x=3, reversed due to snake=true (idx 10 starts at bottom y=10)
  assert.deepEqual({ x: vertGapSnake[10].x, y: vertGapSnake[10].y }, { x: 3, y: 10 });
  assert.deepEqual({ x: vertGapSnake[19].x, y: vertGapSnake[19].y }, { x: 3, y: 1 });
  // Third partial col (4 heads) -> x=5, y=1..4
  assert.deepEqual({ x: vertGapSnake[20].x, y: vertGapSnake[20].y }, { x: 5, y: 1 });
  assert.deepEqual({ x: vertGapSnake[23].x, y: vertGapSnake[23].y }, { x: 5, y: 4 });
  assert.equal(new Set(vertGapSnake.map((c) => `${c.x},${c.y}`)).size, 24);
});

test("arrangeCellsInGridWrap packs 30 x 18-element bars as whole heads vertically by 10 and horizontally by 2", () => {
  const bars = makeMultiBars(30, 18);

  const vert = arrangeCellsInGridWrap(
    bars,
    { axis: "vertical", perLine: 10, gap: 0, snake: false, unit: "head" },
    1,
    1
  );
  assert.equal(vert.length, 540);
  assert.equal(new Set(vert.map((c) => `${c.x},${c.y}`)).size, 540);
  assert.equal(Math.max(...vert.map((c) => c.x)), 54);
  assert.equal(Math.max(...vert.map((c) => c.y)), 10);

  // Bar 111 (index 10) starts column 2 at x=19, y=1..18
  const bar111 = vert.filter((c) => c.headNo === 111).sort((a, b) => a.elementNo! - b.elementNo!);
  assert.equal(bar111[0].x, 19);
  assert.equal(bar111[0].y, 1);
  assert.equal(bar111[17].x, 36);
  assert.equal(bar111[17].y, 1);

  const horiz = arrangeCellsInGridWrap(
    bars,
    { axis: "horizontal", perLine: 2, gap: 0, snake: false, unit: "head" },
    1,
    1
  );
  assert.equal(new Set(horiz.map((c) => `${c.x},${c.y}`)).size, 540);
  assert.equal(Math.max(...horiz.map((c) => c.x)), 36);
  assert.equal(Math.max(...horiz.map((c) => c.y)), 15);
});

test("buildChunkSlices slices heads by 8, ordinary cells by 8 (horiz/vert), and bar elements by 6-element zones", () => {
  const bars = makeMultiBars(30, 18);
  const headChunks = buildChunkSlices(bars, { unit: "head", axis: "horizontal", size: 8 });
  assert.equal(headChunks.length, 4);
  assert.deepEqual(
    headChunks.map((s) => new Set(s.cells.map((c) => c.headNo)).size),
    [8, 8, 8, 6]
  );

  const zoneChunks = buildChunkSlices(bars, { unit: "cell", axis: "zones", size: 6 });
  assert.equal(zoneChunks.length, 3);
  assert.equal(zoneChunks[0].cells.length, 180);
  assert.equal(zoneChunks[1].cells.length, 180);
  assert.equal(zoneChunks[2].cells.length, 180);
  assert.ok(zoneChunks[0].cells.every((c) => c.elementNo! >= 1 && c.elementNo! <= 6));
  assert.ok(zoneChunks[1].cells.every((c) => c.elementNo! >= 7 && c.elementNo! <= 12));
  assert.ok(zoneChunks[2].cells.every((c) => c.elementNo! >= 13 && c.elementNo! <= 18));

  const ord = makeOrdinaryCells(24);
  const ordHoriz = buildChunkSlices(ord, { unit: "cell", axis: "horizontal", size: 8 });
  assert.equal(ordHoriz.length, 3);
  assert.deepEqual(
    ordHoriz.map((s) => s.cells.length),
    [8, 8, 8]
  );

  // Arrange ordinary 24 cells into 2 cols x 12 rows, verify vertical slice pulls column-first
  const gridOrd = arrangeCellsInGridWrap(ord, { axis: "horizontal", perLine: 6, gap: 0, snake: false, unit: "cell" }, 1, 1);
  const ordVert = buildChunkSlices(gridOrd, { unit: "cell", axis: "vertical", size: 8 });
  assert.equal(ordVert.length, 3);
  assert.deepEqual(
    ordVert[0].cells.map((c) => `${c.x},${c.y}`),
    ["1,1", "1,2", "1,3", "1,4", "2,1", "2,2", "2,3", "2,4"]
  );
});

test("arrangeCellsInGridWrap lays out in patch order even when cells sit scrambled on the grid", () => {
  // 30 heads x 3 elements, positions deliberately shuffled
  const cells: GridCell[] = [];
  let n = 0;
  for (let h = 101; h < 131; h++) {
    for (let e = 1; e <= 3; e++) {
      const k = (n++ * 37) % 90;
      cells.push({ x: (k % 10) + 1, y: Math.floor(k / 10) + 1, headNo: h, elementNo: e, label: `${h}.${e}`, dmx: "" } as GridCell);
    }
  }
  const out = arrangeCellsInGridWrap(cells, { axis: "vertical", perLine: 10, gap: 0, snake: false, unit: "cell" }, 1, 1);
  const at = (x: number, y: number) => out.find((c) => c.x === x && c.y === y)!;
  assert.equal(at(1, 1).headNo, 101);
  assert.equal(at(1, 1).elementNo, 1);
  assert.equal(at(1, 3).elementNo, 3);
  assert.equal(at(1, 4).headNo, 102); // continues down the column
  assert.equal(at(1, 10).headNo, 104); // 10th cell of column 1
  assert.equal(at(2, 1).headNo, 104); // column 2 continues the sequence
  assert.equal(at(2, 1).elementNo, 2);
  assert.equal(new Set(out.map((c) => `${c.x},${c.y}`)).size, out.length); // no overlaps
});
