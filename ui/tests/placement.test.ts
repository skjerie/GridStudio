import test from "node:test";
import assert from "node:assert/strict";
import { arrangeCells, DEFAULT_LAYOUT, extendPath, layoutSlots, placeHeads, stampHeads } from "../src/utils/placement.ts";
import { bar, cell, draw, head } from "./helpers.ts";

const opts = (p: Partial<typeof DEFAULT_LAYOUT>) => ({ ...DEFAULT_LAYOUT, ...p });
const map = (items: { dx: number; dy: number; head: { headNo: number }; elementNo: number }[]) =>
  draw(items.map((i) => cell(i.dx, i.dy, i.head.headNo, i.elementNo)));

test("one line by default, reversed on request", () => {
  const heads = [head(1), head(2), head(3)];
  assert.deepEqual(map(placeHeads(heads, DEFAULT_LAYOUT)), { "0,0": "1", "1,0": "2", "2,0": "3" });
  assert.deepEqual(map(placeHeads(heads, opts({ reverse: true, axis: "vertical" }))), { "0,0": "3", "0,1": "2", "0,2": "1" });
});

test("rows of N with a gap, and serpentine that starts under the end of the previous row", () => {
  const heads = [1, 2, 3, 4, 5].map((n) => head(n));
  assert.deepEqual(map(placeHeads(heads, opts({ perLine: 3, lineGap: 1 }))), {
    "0,0": "1", "1,0": "2", "2,0": "3", "0,2": "4", "1,2": "5",
  });
  assert.deepEqual(map(placeHeads(heads, opts({ perLine: 3, snake: true }))), {
    "0,0": "1", "1,0": "2", "2,0": "3", "2,1": "4", "1,1": "5",
  });
});

test("a 12-element bar can stand as a line, as 6x2 and upright", () => {
  const h = [head(9, 12)];
  const size = (o: Partial<typeof DEFAULT_LAYOUT>) => {
    const p = placeHeads(h, opts(o));
    draw(p.map((i) => cell(i.dx, i.dy, 9, i.elementNo)));
    return [Math.max(...p.map((i) => i.dx)) + 1, Math.max(...p.map((i) => i.dy)) + 1];
  };
  assert.deepEqual(size({}), [12, 1]);
  assert.deepEqual(size({ elementsPerLine: 6 }), [6, 2]);
  assert.deepEqual(size({ elementAxis: "vertical" }), [1, 12]);
  assert.deepEqual(size({ axis: "vertical" }), [12, 1]);
  assert.deepEqual(size({ elementAxis: "vertical", elementsPerLine: 6 }), [2, 6]);
});

test("mixed fixtures in rows never overlap, in every combination of options", () => {
  const heads = [head(1), head(2, 4), head(3), head(4, 18), head(5, 2), head(6), head(7, 7)];
  for (const axis of ["horizontal", "vertical"] as const)
    for (const elementAxis of ["horizontal", "vertical"] as const)
      for (const snake of [false, true])
        for (const reverse of [false, true])
          for (const perLine of [0, 1, 2, 3])
            for (const elementsPerLine of [0, 1, 3, 6])
              for (const itemGap of [0, 2]) {
                const p = placeHeads(heads, { axis, elementAxis, snake, reverse, perLine, elementsPerLine, itemGap, lineGap: 1 });
                assert.equal(p.length, 34);
                draw(p.map((i) => cell(i.dx, i.dy, i.head.headNo, i.elementNo)));
                assert.ok(p.every((i) => i.dx >= 0 && i.dy >= 0));
              }
});

test("a single picked element is placed alone", () => {
  const p = placeHeads([{ ...head(9, 12), elementNo: 5 }], DEFAULT_LAYOUT);
  assert.deepEqual(p.map((i) => [i.elementNo, i.dx, i.dy]), [[5, 0, 0]]);
});

test("arrangeCells re-lays scrambled bars in patch order and keeps the corner", () => {
  const cells = [...bar(4, 6, 12, 3), ...bar(10, 3, 11, 3), ...bar(4, 9, 10, 3)];
  const r = arrangeCells(cells, opts({ perLine: 1 }), "head");
  assert.deepEqual(draw(r), {
    "4,3": "10.1", "5,3": "10.2", "6,3": "10.3",
    "4,4": "11.1", "5,4": "11.2", "6,4": "11.3",
    "4,5": "12.1", "5,5": "12.2", "6,5": "12.3",
  });
});

test("empty input gives empty output", () => {
  assert.deepEqual(layoutSlots([], DEFAULT_LAYOUT), []);
  assert.deepEqual(arrangeCells([], DEFAULT_LAYOUT, "head"), []);
});

test("without a set length, lines wrap at the edge of the grid", () => {
  const rows = (heads: ReturnType<typeof head>[], room: number, itemGap = 0) => {
    const placed = placeHeads(heads, opts({ room, itemGap }));
    return Math.max(...placed.map((p) => p.dy)) + 1;
  };
  const bars = [1, 2, 3, 4, 5, 6].map((n) => head(n, 12));
  assert.equal(rows(bars, 12), 6);
  assert.equal(rows(bars, 24), 3);
  assert.equal(rows(bars, 24, 1), 6);
  assert.equal(rows(bars, 5), 6, "a bar wider than the grid still gets its own row");
  assert.equal(rows([1, 2, 3].map((n) => head(n)), 12), 1);
});

test("a multi-element fixture goes down in sections or whole, as chosen", () => {
  const heads = [head(1, 3), head(2), head(3, 3)];
  assert.deepEqual(map(placeHeads(heads, DEFAULT_LAYOUT)), {
    "0,0": "1.1", "1,0": "1.2", "2,0": "1.3", "3,0": "2", "4,0": "3.1", "5,0": "3.2", "6,0": "3.3",
  });
  assert.deepEqual(map(placeHeads(heads, opts({ whole: true }))), { "0,0": "1", "1,0": "2", "2,0": "3" });
});

const at = (list: string) => list.split(" ").map((p) => ({ x: Number(p.split(",")[0]), y: Number(p.split(",")[1]) }));
const seen = (items: { x: number; y: number; head: { headNo: number }; elementNo: number }[]) =>
  draw(items.map((i) => cell(i.x, i.y, i.head.headNo, i.elementNo)));

test("a stroke fills its free cells in order and steps over what stands there; the rest stays in hand", () => {
  const heads = [1, 2, 3, 4, 5].map((n) => head(n));
  const cells = [cell(2, 1, 90), cell(3, 1, 91)];
  assert.deepEqual(seen(stampHeads(heads, at("1,3 1,2 1,1 2,1 3,1 4,1"), cells, DEFAULT_LAYOUT, 240)), { "1,3": "1", "1,2": "2", "1,1": "3", "4,1": "4" });
  assert.deepEqual(seen(stampHeads(heads, at("7,1 7,2"), [], opts({ reverse: true }), 240)), { "7,1": "5", "7,2": "4" });
  // Outside the grid nothing is put down.
  assert.deepEqual(seen(stampHeads(heads, at("0,1 1,1 1,0 241,1"), [], DEFAULT_LAYOUT, 240)), { "1,1": "1" });
});

test("heads that already stand on the grid give their old cells to the stroke", () => {
  const cells = [cell(1, 1, 1), cell(2, 1, 2)];
  assert.deepEqual(seen(stampHeads([head(2), head(1)], at("1,1 2,1 3,1"), cells, DEFAULT_LAYOUT, 240)), { "2,1": "2", "3,1": "1" });
  assert.deepEqual(seen(stampHeads([head(1), head(2)], at("3,1 1,1"), cells, DEFAULT_LAYOUT, 240)), { "3,1": "1", "1,1": "2" });
});

test("bars go down whole: one per row along a leg, end to end along a row", () => {
  const heads = [head(1, 3), head(2, 3)];
  assert.deepEqual(seen(stampHeads(heads, at("1,1 1,2"), [], DEFAULT_LAYOUT, 240)), { "1,1": "1.1", "2,1": "1.2", "3,1": "1.3", "1,2": "2.1", "2,2": "2.2", "3,2": "2.3" });
  assert.deepEqual(seen(stampHeads(heads, at("1,1 2,1 3,1 4,1"), [], DEFAULT_LAYOUT, 240)), { "1,1": "1.1", "2,1": "1.2", "3,1": "1.3", "4,1": "2.1", "5,1": "2.2", "6,1": "2.3" });
  assert.deepEqual(seen(stampHeads(heads, at("1,1 2,1"), [], opts({ whole: true }), 240)), { "1,1": "1", "2,1": "2" });
});

test("going back along a stroke takes its end off", () => {
  assert.deepEqual(extendPath(at("1,1 2,1 3,1"), { x: 2, y: 1 }), at("1,1 2,1"));
  assert.deepEqual(extendPath(at("1,1"), { x: 1, y: 2 }), at("1,1 1,2"));
});
