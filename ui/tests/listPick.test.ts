import test from "node:test";
import assert from "node:assert/strict";
import { lineCells } from "../src/utils/gridOps.ts";
import { headRange, swipePick } from "../src/utils/listPick.ts";

test("a swipe over the list picks everything between, in its own direction, and shrinks when it goes back", () => {
  const list = [11, 12, 13, 14, 15];
  assert.deepEqual(swipePick(list, [], 12, 14), [12, 13, 14]);
  assert.deepEqual(swipePick(list, [], 14, 12), [14, 13, 12]);
  assert.deepEqual(swipePick(list, [15, 13], 12, 14), [15, 13, 12, 14]);
  assert.deepEqual(swipePick(list, [15], 12, 12), [15, 12]);
  assert.deepEqual(swipePick(list, [15], 12, 99), [15]);
});

test("a range can be typed", () => {
  assert.deepEqual(headRange("12-40"), [12, 40]);
  assert.deepEqual(headRange(" 40 – 12 "), [12, 40]);
  assert.equal(headRange("12"), null);
  assert.equal(headRange("1-"), null);
});

test("a fast finger does not skip cells", () => {
  assert.deepEqual(lineCells({ x: 1, y: 1 }, { x: 4, y: 1 }).map((c) => c.x), [1, 2, 3, 4]);
  assert.deepEqual(lineCells({ x: 3, y: 3 }, { x: 1, y: 1 }), [{ x: 3, y: 3 }, { x: 2, y: 2 }, { x: 1, y: 1 }]);
  assert.deepEqual(lineCells({ x: 2, y: 2 }, { x: 2, y: 2 }), [{ x: 2, y: 2 }]);
});
