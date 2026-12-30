import test from "node:test";
import assert from "node:assert/strict";
import { betterAxis, foldedHeads, foldHeads, maskedTokens, sectionCounts, unfoldHeads } from "../src/utils/sections.ts";
import { bar, cell, draw, head } from "./helpers.ts";

const counts = (o: Record<number, number>) => (n: number) => o[n] ?? 1;

test("the same sections of several heads go as one mask", () => {
  assert.deepEqual(maskedTokens(["6.1", "6.2", "5.2", "5.1"], counts({ 5: 18, 6: 18 })), ["6.1", "6.2", "5.1", "5.2"]);
  assert.deepEqual(maskedTokens(["5", "6"], counts({})), ["5", "6"]);
});

test("different sections cannot be sent, whole heads of different size can", () => {
  const c = counts({ 5: 18, 6: 18, 7: 4 });
  assert.equal(maskedTokens(["5.1", "6.2"], c), null);
  assert.equal(maskedTokens(["5", "6.2"], c), null);
  const all5 = Array.from({ length: 18 }, (_, i) => `5.${i + 1}`);
  const r = maskedTokens([...all5, "7.1", "7.2", "7.3", "7.4", "1"], c)!;
  assert.equal(r.filter((t) => t.startsWith("7.")).length, 18);
  assert.equal(r.at(-1), "1");
  // The strobe would light up whole when only a part of it was picked.
  assert.equal(maskedTokens([...all5, "7.1", "7.2"], c), null);
});

test("section counts come from the patch or from the grid", () => {
  const c = sectionCounts([head(1, 18), head(2)], [cell(1, 1, 2, 4), cell(1, 2, 3)]);
  assert.deepEqual([c(1), c(2), c(3), c(9)], [18, 4, 1, 1]);
});

test("a folded bar grows where it stands when there is room", () => {
  const grid = { width: 6, height: 2, cells: [cell(1, 1, 5, 1), cell(1, 2, 6)] };
  assert.deepEqual(foldedHeads(grid.cells, counts({ 5: 3, 6: 3 })), [5, 6]);
  const r = unfoldHeads(grid, [5, 6], counts({ 5: 3, 6: 3 }), "x")!;
  assert.deepEqual(draw(r.cells), { "1,1": "5.1", "2,1": "5.2", "3,1": "5.3", "1,2": "6.1", "2,2": "6.2", "3,2": "6.3" });
  assert.deepEqual(foldedHeads(r.cells, counts({ 5: 3, 6: 3 })), []);
});

test("bars side by side move apart and keep order and rows", () => {
  const grid = { width: 5, height: 2, cells: [cell(1, 1, 1), cell(2, 1, 2), cell(5, 1, 3), cell(2, 2, 4)] };
  const r = unfoldHeads(grid, [1, 2, 3, 4], () => 2, "x")!;
  assert.deepEqual(draw(r.cells), {
    "1,1": "1.1", "2,1": "1.2", "3,1": "2.1", "4,1": "2.2", "7,1": "3.1", "8,1": "3.2", "3,2": "4.1", "4,2": "4.2",
  });
  assert.equal(r.width, 8);
  assert.deepEqual(draw(foldHeads(r, [1, 2, 3, 4])!.cells), draw(grid.cells));
});

test("a rig of bars turns from lying to upright and back without leaving holes", () => {
  const cells = [1, 2, 3].flatMap((y) => [1, 2, 5, 6].map((x) => cell(x, y, y * 10 + x)));
  const grid = { width: 6, height: 4, cells };
  const heads = cells.map((c) => c.headNo);
  const lying = unfoldHeads(grid, heads, () => 18, "x")!;
  assert.deepEqual([lying.width, lying.height], [74, 4]);
  const upright = unfoldHeads(lying, heads, () => 18, "y")!;
  assert.deepEqual([upright.width, upright.height, upright.cells.length], [6, 55, 216]);
  assert.deepEqual(draw(upright.cells), draw(unfoldHeads(grid, heads, () => 18, "y")!.cells));
  const back = foldHeads(upright, heads)!;
  assert.deepEqual([back.width, back.height, draw(back.cells)], [6, 4, draw(cells)]);
  assert.equal(betterAxis(grid, heads, () => 18), "y");
});

test("folding goes back to one cell per head", () => {
  const r = foldHeads({ width: 6, height: 1, cells: [...bar(1, 1, 5, 3), cell(5, 1, 9)] }, [5, 9])!;
  assert.deepEqual(draw(r.cells), { "1,1": "5", "3,1": "9" });
});
