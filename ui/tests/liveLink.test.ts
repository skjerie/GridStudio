import test from "node:test";
import assert from "node:assert/strict";
import {
  decideFollow,
  isSpareTail,
  maybeSpares,
  withoutSpares,
  dressPlanCells,
  layoutSignature,
  mergePatch,
  pushTargetOf,
  sameHeads,
  samePatch,
} from "../src/utils/liveLink.ts";
import { bar, cell, head } from "./helpers.ts";

test("the signature sees places and elements, not names or cell order", () => {
  const a = [cell(1, 1, 1), ...bar(2, 1, 5, 2)];
  const b = [...a].reverse().map((c) => ({ ...c, label: "other", dmx: "" }));
  assert.equal(layoutSignature(a, 4, 2), layoutSignature(b, 4, 2));
  assert.notEqual(layoutSignature(a, 4, 2), layoutSignature(a, 5, 2));
  assert.notEqual(layoutSignature([cell(1, 1, 5, 2)], 1, 1), layoutSignature([cell(1, 1, 5)], 1, 1));
  // The console prints the first section either way.
  assert.equal(layoutSignature([cell(1, 1, 5, 1)], 1, 1), layoutSignature([cell(1, 1, 5)], 1, 1));
});

test("follow takes changes from the console only when nobody edited here", () => {
  assert.equal(decideFollow("A", "A", "A"), "same");
  assert.equal(decideFollow("A", "A", "B"), "apply");
  assert.equal(decideFollow("A2", "A", "A"), "same");
  assert.equal(decideFollow("A2", "A", "B"), "conflict");
  assert.equal(decideFollow("A", null, "B"), "conflict");
});

test("group grids go to slot 100+N, own grids to their number, everything else nowhere", () => {
  assert.equal(pushTargetOf({ groupNo: 23, csvFileName: "x.csv" }), 123);
  assert.equal(pushTargetOf({ csvFileName: "grid4.csv" }), 4);
  assert.equal(pushTargetOf({ csvFileName: "Grid 12" }), 12);
  assert.equal(pushTargetOf({ csvFileName: "stage left.csv" }), 0);
  assert.equal(pushTargetOf({ csvFileName: "grid0.csv" }), 0);
  assert.equal(pushTargetOf({ csvFileName: "grid99999.csv" }), 0);
});

test("a re-read patch keeps the element counts", () => {
  const known = [head(1, 1), head(2, 12, "Bar"), head(3, 12, "Bar")];
  const fresh = [head(1), head(2, 1, "Bar"), head(3, 1, "Bar"), head(4, 1, "Bar")];
  assert.deepEqual(mergePatch(fresh, known).map((h) => h.elementCount ?? 1), [1, 12, 12, 12]);
  // One bar seen on the console grid tells about every bar of that model.
  assert.deepEqual(mergePatch(fresh, [], { "2": 18 }).map((h) => h.elementCount ?? 1), [1, 18, 18, 18]);
  assert.ok(samePatch(mergePatch(known, known), known));
  assert.ok(!samePatch(fresh, known));
});

test("plan cells get names from the patch; heads missing from it are marked", () => {
  const r = dressPlanCells([cell(1, 1, 2, 3), cell(2, 1, 77)], [head(2, 12, "Bar")]);
  assert.equal(r[0].label, "2.3 Bar");
  assert.equal(r[0].missing, false);
  assert.equal(r[1].missing, true);
});

test("moving heads keeps it the same grid, other heads make it another one", () => {
  const a = [cell(1, 1, 1), cell(2, 1, 2, 1), cell(3, 1, 2, 2)];
  assert.ok(sameHeads(a, [cell(5, 5, 2, 2), cell(1, 1, 1), cell(2, 1, 2, 1)]));
  assert.ok(!sameHeads(a, a.slice(1)));
  assert.ok(!sameHeads(a, [cell(1, 1, 1), cell(2, 1, 2, 1), cell(3, 1, 2, 3)]));
});

test("the console's own section count replaces a guess", () => {
  const fresh = [{ ...head(2, 18, "Bar"), multiElement: true }];
  assert.deepEqual(mergePatch(fresh, [head(2, 24, "Bar")]).map((h) => h.elementCount), [18]);
});

test("selected heads printed under the grid are not taken for the grid", () => {
  const grid = [cell(2, 1, 1), cell(3, 2, 2)];
  const spares = [cell(1, 3, 10), cell(2, 3, 11), cell(3, 3, 12), cell(1, 4, 13)];
  const plan = { width: 3, height: 4, cells: [...grid, ...spares] };
  assert.deepEqual(withoutSpares(plan, { width: 3, height: 2 }), { width: 3, height: 2, cells: grid });
  assert.equal(withoutSpares({ width: 3, height: 3, cells: grid }, { width: 3, height: 2 }).height, 2);
  assert.ok(!maybeSpares({ width: 3, height: 3, cells: grid }, undefined));
  assert.ok(maybeSpares(plan, undefined));
  assert.equal(withoutSpares(plan, { width: 5, height: 2 }), plan);
  // A gap, or a head that is on the grid already, means these are rows of the grid itself.
  assert.ok(!isSpareTail({ width: 3, height: 3, cells: [...grid, cell(2, 3, 10)] }, 2));
  assert.ok(!isSpareTail({ width: 3, height: 3, cells: [...grid, cell(1, 3, 1)] }, 2));
  // The same size as before: nothing hangs under it.
  assert.ok(!maybeSpares(plan, { width: 3, height: 4 }));
});
