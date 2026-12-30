import test from "node:test";
import assert from "node:assert/strict";
import type { SegmentDef } from "../src/types.ts";
import { groupStateOf, outgoingCells, planGroups, widenToGroups } from "../src/utils/groupPlan.ts";
import { cell, keys } from "./helpers.ts";

const leg = [1, 2, 3].map((n) => cell(1, n, n));
const top = [4, 5, 6].map((n) => cell(n, 1, n));
const seg = (id: string, cells: typeof leg, groupId?: number): SegmentDef => ({ id, name: id, cellKeys: keys(cells), direction: "lr", groupId });
const live = (...ids: number[]) => ids.map((id) => ({ id, name: `G${id}`, count: 3 }));
const known = (id: number, headNos: number[]) => ({ id, name: `G${id}`, headNos });

test("a route goes out as its own groups, in the order of the route", () => {
  // A bigger group holds the same heads, but the operator built the route out of the small ones.
  const plan = planGroups({
    cells: [...top, ...leg],
    segments: [seg("top", top, 52), seg("leg", leg, 31)],
    known: [known(9, [1, 2, 3, 4, 5, 6])],
    live: live(9, 31, 52),
  });
  assert.deepEqual(plan, { ok: true, groups: [{ id: 52, name: "top" }, { id: 31, name: "leg" }] });
});

test("one picked stretch sends just its group", () => {
  const segments = [seg("top", top, 52), seg("leg", leg, 31)];
  const plan = planGroups({ cells: leg, segments, known: [], live: [] });
  assert.deepEqual(plan.ok && plan.groups.map((g) => g.id), [31]);
});

test("a group that is empty on the console, or was never recorded, is named instead of skipped", () => {
  const gone = planGroups({ cells: [...top, ...leg], segments: [seg("top", top, 52), seg("leg", leg, 31)], known: [], live: live(31) });
  assert.ok(!gone.ok && gone.why.includes("52") && !gone.why.includes("31"));
  const bare = planGroups({ cells: leg, segments: [seg("leg", leg)], known: [], live: [] });
  assert.ok(!bare.ok && bare.why.includes("leg"));
});

test("without a route the groups are found by their heads, and half a group is refused", () => {
  const groups = [known(1, [1, 2, 3]), known(2, [4, 5, 6])];
  const both = planGroups({ cells: [...top, ...leg], segments: null, known: groups, live: [] });
  assert.deepEqual(both.ok && both.groups.map((g) => g.id), [2, 1]);
  assert.equal(planGroups({ cells: leg.slice(1), segments: null, known: groups, live: [] }).ok, false);
});

test("picking inside a route keeps the order of the route", () => {
  assert.deepEqual(outgoingCells([...leg].reverse(), [leg[0], leg[2]]).map((c) => c.headNo), [3, 1]);
  assert.deepEqual(outgoingCells(leg, []).length, 3);
  assert.deepEqual(outgoingCells(leg, [top[0], leg[1]]).map((c) => c.headNo), [2, 4]);
});

test("a stretch turned the other way after recording is noticed", () => {
  const book = new Map([[31, known(31, [1, 2, 3])]]);
  assert.equal(groupStateOf(31, [1, 2, 3], book, live(31)), "ok");
  assert.equal(groupStateOf(31, [3, 2, 1], book, live(31)), "reordered");
  assert.equal(groupStateOf(31, [1, 2, 3], book, live(7)), "missing");
});

test("picking by groups: one touch takes the stretch, or the smallest group of the head", () => {
  const all = [...leg, ...top];
  const book = [known(9, [1, 2, 3, 4, 5, 6]), known(1, [3, 2, 1]), known(8, [2])];
  assert.deepEqual(widenToGroups(all, ["1,2"], null, book), ["1,3", "1,2", "1,1"]);
  assert.deepEqual(widenToGroups(all, ["4,1"], null, book), keys([...leg, ...top]));
  assert.deepEqual(widenToGroups(all, ["5,1"], [seg("top", top, 52)], book), keys(top));
  assert.deepEqual(widenToGroups(all, ["5,1"], null, []), ["5,1"]);
});

test("tiles picked by hand win over smaller groups with the same heads", () => {
  const book = [known(9, [1, 2, 3, 4, 5, 6]), known(1, [1, 2, 3]), known(2, [4, 5, 6])];
  const cells = [...leg, ...top];
  const ids = (chosen: number[]) => {
    const p = planGroups({ cells, segments: null, known: book, live: [], chosen });
    return p.ok && p.groups.map((g) => g.id);
  };
  assert.deepEqual(ids([9]), [9]);
  assert.deepEqual(ids([2, 1]), [2, 1]);
  assert.deepEqual(ids([]), [1, 2]);
});
