import test from "node:test";
import assert from "node:assert/strict";
import {
  aligned,
  currentGap,
  expandToHeads,
  followKeys,
  insertCells,
  insertLine,
  mirrored,
  moveCells,
  removeLine,
  resizeGrid,
  retargetCells,
  reversed,
  rotated,
  spacedOut,
  stepWalk,
  trimGrid,
} from "../src/utils/gridOps.ts";
import { bar, cell, draw, keys, tokens } from "./helpers.ts";

test("a block stops at the edge as a whole instead of being squeezed", () => {
  const cells = [cell(2, 1, 1), cell(3, 1, 2), cell(4, 1, 3)];
  const r = moveCells({ width: 6, height: 3, cells }, keys(cells), -5, -5);
  assert.deepEqual(draw(r.cells), { "1,1": "1", "2,1": "2", "3,1": "3" });
  assert.deepEqual(r.selected, ["1,1", "2,1", "3,1"]);
});

test("moving past the right or bottom edge grows the grid", () => {
  const cells = [cell(5, 2, 1)];
  const r = moveCells({ width: 5, height: 2, cells }, ["5,2"], 3, 1);
  assert.equal(r.width, 8);
  assert.equal(r.height, 3);
  assert.deepEqual(draw(r.cells), { "8,3": "1" });
});

test("a head that stands in the way swaps into the vacated slot", () => {
  const cells = [cell(1, 1, 1), cell(2, 1, 2), cell(3, 1, 3)];
  const r = moveCells({ width: 3, height: 1, cells }, ["1,1", "2,1"], 1, 0);
  assert.deepEqual(draw(r.cells), { "1,1": "3", "2,1": "1", "3,1": "2" });
  assert.equal(r.displaced, 1);
  assert.equal(r.width, 3);
});

test("no head is ever lost, wherever a block is dropped", () => {
  const cells = Array.from({ length: 24 }, (_, i) => cell((i % 6) + 1, Math.floor(i / 6) + 1, i + 1));
  const before = tokens(cells);
  const picked = ["1,1", "2,1", "1,2", "4,3"];
  for (let dx = -7; dx <= 7; dx++) {
    for (let dy = -5; dy <= 5; dy++) {
      const r = moveCells({ width: 6, height: 4, cells }, picked, dx, dy);
      draw(r.cells); // throws on two heads in one slot
      assert.deepEqual(tokens(r.cells), before, `dx=${dx} dy=${dy}`);
      assert.ok(r.cells.every((c) => c.x >= 1 && c.y >= 1 && c.x <= r.width && c.y <= r.height));
    }
  }
});

test("a multi-element bar in the way moves as one piece", () => {
  const cells = [cell(1, 1, 1), ...bar(2, 1, 50, 4)];
  const r = moveCells({ width: 6, height: 3, cells }, ["1,1"], 2, 0);
  draw(r.cells);
  const b = r.cells.filter((c) => c.headNo === 50).sort((p, q) => p.elementNo - q.elementNo);
  assert.equal(b.length, 4);
  b.forEach((c, i) => {
    assert.equal(c.y, b[0].y);
    assert.equal(c.x, b[0].x + i);
  });
});

test("dropping a bar on a bar of the same size swaps them", () => {
  const cells = [...bar(1, 1, 10, 4), ...bar(1, 2, 11, 4)];
  const r = moveCells({ width: 4, height: 2, cells }, keys(bar(1, 1, 10, 4)), 0, 1);
  assert.deepEqual(r.cells.filter((c) => c.headNo === 11).map((c) => c.y), [1, 1, 1, 1]);
  assert.equal(r.height, 2);
});

test("expandToHeads completes a fixture and keeps the picking order of fixtures", () => {
  const cells = [...bar(1, 1, 7, 3), ...bar(1, 2, 5, 3), cell(5, 5, 1)];
  assert.deepEqual(expandToHeads(cells, ["2,2", "5,5", "3,1"]), [
    "1,2", "2,2", "3,2", "5,5", "1,1", "2,1", "3,1",
  ]);
});

test("rotating four times gives the original back, also next to the edge and among neighbours", () => {
  const sel = [cell(1, 1, 1), cell(2, 1, 2), cell(3, 1, 3), cell(3, 2, 4)];
  let g = { width: 4, height: 4, cells: [...sel, cell(1, 3, 9), cell(4, 4, 8)] };
  let picked = keys(sel);
  const all = tokens(g.cells);
  for (let i = 0; i < 4; i++) {
    const src = picked.map((k) => g.cells.find((c) => `${c.x},${c.y}` === k)!);
    const r = retargetCells(g, src, rotated(src));
    draw(r.cells);
    assert.deepEqual(tokens(r.cells), all);
    picked = r.selected;
    g = r;
  }
  assert.deepEqual(picked, keys(sel));
});

test("spacing treats a bar as one item and closes back to the same picture", () => {
  const cells = [...bar(1, 1, 10, 3), ...bar(4, 1, 11, 3), cell(7, 1, 1)];
  const open = spacedOut(cells, 1, null, "head");
  assert.deepEqual(draw(open), {
    "1,1": "10.1", "2,1": "10.2", "3,1": "10.3",
    "5,1": "11.1", "6,1": "11.2", "7,1": "11.3",
    "9,1": "1",
  });
  assert.equal(currentGap(open, "x", "head"), 1);
  assert.deepEqual(draw(spacedOut(open, 0, null, "head")), draw(cells));
});

test("reversing whole fixtures keeps the direction of their elements", () => {
  const r = reversed([...bar(1, 1, 10, 3), ...bar(4, 1, 11, 3)], "head");
  assert.deepEqual(draw(r), {
    "1,1": "11.1", "2,1": "11.2", "3,1": "11.3",
    "4,1": "10.1", "5,1": "10.2", "6,1": "10.3",
  });
  assert.deepEqual(draw(reversed(bar(1, 1, 10, 3), "cell")), { "1,1": "10.3", "2,1": "10.2", "3,1": "10.1" });
});

test("aligning never stacks two heads in one slot", () => {
  const r = aligned([cell(2, 1, 1), cell(2, 3, 2), cell(5, 2, 3)], "y");
  assert.deepEqual(draw(r), { "2,1": "1", "3,1": "2", "5,1": "3" });
});

test("mirror is its own inverse", () => {
  const cells = [cell(2, 2, 1), cell(5, 3, 2)];
  assert.deepEqual(mirrored(mirrored(cells, "x"), "x"), cells);
});

test("rows and columns: insert, remove only when empty, trim, resize never cuts heads", () => {
  const g = { width: 3, height: 2, cells: [cell(1, 1, 1), cell(3, 2, 2)] };
  const wide = insertLine(g, "x", 2);
  assert.deepEqual(draw(wide.cells), { "1,1": "1", "4,2": "2" });
  assert.equal(wide.width, 4);
  assert.deepEqual(removeLine(wide, "x", 2), g);
  assert.equal(removeLine(g, "x", 3), g);
  assert.deepEqual(resizeGrid(g, 1, 1), g);
  const t = trimGrid({ width: 10, height: 10, cells: [cell(4, 5, 1), cell(6, 5, 2)] });
  assert.equal(t.width, 3);
  assert.equal(t.height, 1);
  assert.deepEqual(draw(t.cells), { "1,1": "1", "3,1": "2" });
});

test("followKeys tracks elements, not addresses", () => {
  const before = bar(1, 1, 10, 3);
  const after = bar(5, 4, 10, 3);
  assert.deepEqual(followKeys(["2,1", "3,1"], before, after), ["6,4", "7,4"]);
});

test("new heads push the old ones aside, and a head never stands on the grid twice", () => {
  const g = { width: 4, height: 2, cells: [cell(1, 1, 1), cell(2, 1, 2), ...bar(1, 2, 9, 2)] };
  const r = insertCells(g, [cell(1, 1, 5), cell(2, 1, 1)])!;
  const where = draw(r.cells);
  assert.equal(where["1,1"], "5");
  assert.equal(where["2,1"], "1");
  assert.deepEqual(tokens(r.cells), ["1", "2", "5", "9.1", "9.2"]);
  assert.deepEqual(r.selected, ["1,1", "2,1"]);

  // Re-placing one element moves only that element; the whole head replaces its elements.
  assert.deepEqual(tokens(insertCells(g, [cell(4, 1, 9, 2)])!.cells), ["1", "2", "9.1", "9.2"]);
  assert.deepEqual(tokens(insertCells(g, [cell(4, 1, 9)])!.cells), ["1", "2", "9"]);
  assert.equal(insertCells(g, [cell(500, 1, 6)]), null);
});

test("walking a head over others with the arrow keys leaves them where they were", () => {
  const grid = { width: 3, height: 5, cells: [1, 2, 3, 4].map((n) => cell(1, n, n)) };
  let walk = stepWalk(null, grid, ["1,1"], 0, 1);
  assert.deepEqual(draw(walk.result.cells), { "1,2": "1", "1,1": "2", "1,3": "3", "1,4": "4" });
  walk = stepWalk(walk, walk.result, walk.result.selected, 0, 1);
  walk = stepWalk(walk, walk.result, walk.result.selected, 0, 2);
  assert.deepEqual(draw(walk.result.cells), { "1,2": "2", "1,3": "3", "1,4": "4", "1,5": "1" });
  walk = stepWalk(walk, walk.result, walk.result.selected, 0, -99);
  assert.deepEqual(draw(walk.result.cells), draw(grid.cells));

  // Any other edit in between ends the run.
  const edited = { ...walk.result, cells: [...walk.result.cells] };
  assert.equal(stepWalk(walk, edited, ["1,1"], 0, 1).base, edited);
});

test("a grid that came in bigger than the limit is not cut by an edit", () => {
  const grid = { width: 233, height: 200, cells: [cell(1, 1, 1), cell(200, 150, 2)] };
  const moved = moveCells(grid, ["1,1"], 1, 0);
  assert.deepEqual([moved.width, moved.height], [233, 200]);
  assert.deepEqual(draw(moved.cells), { "2,1": "1", "200,150": "2" });
});
