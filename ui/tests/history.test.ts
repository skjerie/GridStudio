import test from "node:test";
import assert from "node:assert/strict";
import { COALESCE_MS, emptyHistory, HISTORY_LIMIT, record, redo, undo } from "../src/utils/history.ts";

test("undo and redo walk back and forth", () => {
  let h = emptyHistory<number>();
  h = record(h, 0, "a", 0);
  h = record(h, 1, "b", 10);
  const u1 = undo(h, 2)!;
  assert.equal(u1.value, 1);
  assert.equal(u1.label, "b");
  const u2 = undo(u1.history, u1.value)!;
  assert.equal(u2.value, 0);
  assert.equal(undo(u2.history, 0), null);
  const r1 = redo(u2.history, u2.value)!;
  const r2 = redo(r1.history, r1.value)!;
  assert.equal(r2.value, 2);
  assert.equal(redo(r2.history, 2), null);
});

test("a new edit clears redo", () => {
  const h = record(emptyHistory<number>(), 0, "a", 0);
  const u = undo(h, 1)!;
  assert.equal(record(u.history, 0, "c", 5).future.length, 0);
});

test("fast repeats of one edit are a single step, slow ones are not", () => {
  let h = record(emptyHistory<number>(), 0, "nudge", 1000);
  h = record(h, 1, "nudge", 1100);
  h = record(h, 2, "nudge", 1200);
  assert.equal(h.past.length, 1);
  assert.equal(undo(h, 3)!.value, 0);
  h = record(h, 3, "nudge", 1200 + COALESCE_MS + 1);
  assert.equal(h.past.length, 2);
});

test("after undo the next edit starts a new step", () => {
  const h = record(record(emptyHistory<number>(), 0, "x", 0), 1, "nudge", 5000);
  const u = undo(h, 2)!;
  assert.equal(record(u.history, 1, "x", 5001).past.length, 2);
});

test("history is bounded", () => {
  let h = emptyHistory<number>();
  for (let i = 0; i < HISTORY_LIMIT + 50; i++) h = record(h, i, `s${i}`, i);
  assert.equal(h.past.length, HISTORY_LIMIT);
  assert.equal(h.past[0].value, 50);
});
