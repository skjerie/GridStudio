import test from "node:test";
import assert from "node:assert/strict";
import { bindRecorded, findRecorded, groupsBaseline, subgroupOf } from "../src/utils/recordQueue.ts";
import { bar, cell } from "./helpers.ts";

const g = (id: number, name: string, count: number) => ({ id, name, count });

test("the recorded slot is found by what changed on the console", () => {
  const before = groupsBaseline([g(1, "Front", 4), g(2, "Back", 6)]);
  assert.equal(findRecorded(before, [g(1, "Front", 4), g(2, "Back", 6)], 3), null);
  assert.equal(findRecorded(before, [g(1, "Front", 4), g(2, "Back", 6), g(9, "", 3)], 3)!.id, 9);
  assert.equal(findRecorded(before, [g(1, "Front", 3), g(2, "Back", 6)], 3)!.id, 1);
  // Two changed, one fits.
  assert.equal(findRecorded(before, [g(1, "Front", 5), g(2, "Back", 3)], 3)!.id, 2);
  // Two changed, none or both fit: do not guess.
  assert.equal(findRecorded(before, [g(1, "Front", 5), g(2, "Back", 7)], 3), null);
  assert.equal(findRecorded(before, [g(1, "Front", 3), g(2, "Back", 3)], 3), null);
});

test("a saved selection keeps elements only when elements were meant", () => {
  const cells = [...bar(1, 1, 7, 3), cell(5, 1, 9)];
  const whole = subgroupOf({ label: "A", cells, unit: "head" }, "id");
  assert.deepEqual(whole.headNos, [7, 9]);
  assert.equal(whole.headTokens, undefined);
  assert.equal(whole.dmxKeys.length, 2);
  const parts = subgroupOf({ label: "A", cells: cells.slice(0, 2), unit: "cell" }, "id");
  assert.deepEqual(parts.headTokens, ["7.1", "7.2"]);
  assert.equal(parts.dmxKeys.length, 2);
});

test("binding reuses the source entry and frees the slot from its old owner", () => {
  const old = subgroupOf({ label: "Old", cells: [cell(1, 1, 1)], unit: "head" }, "old", 40);
  const mine = subgroupOf({ label: "Mine", cells: [cell(2, 1, 2)], unit: "head" }, "mine");
  const job = { label: "Mine", cells: [cell(2, 1, 2)], unit: "head" as const, subgroupId: "mine" };
  const r = bindRecorded([old, mine], job, g(40, "Named", 1), "new");
  assert.deepEqual(r.map((s) => [s.id, s.groupNo, s.name]), [["old", 0, "Old"], ["mine", 40, "Named"]]);

  const fresh = bindRecorded([], { ...job, subgroupId: undefined }, g(41, "", 1), "new");
  assert.deepEqual(fresh.map((s) => [s.id, s.groupNo, s.name]), [["new", 41, "Mine"]]);
});
