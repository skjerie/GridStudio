import test from "node:test";
import assert from "node:assert/strict";
import { splitSteps, viewOfSegments, viewOfSelection } from "../src/utils/orderView.ts";
import { groupsCovering } from "../src/utils/groupMatch.ts";
import { assignModelColors, getModelColorCss, modelShares } from "../src/utils/fixtureColors.ts";
import { cellToken } from "../src/utils/multiElement.ts";
import { bar, cell } from "./helpers.ts";

const heads = (cells: { headNo: number }[]) => [...new Set(cells.map((c) => c.headNo))];

test("in head mode a bar is one step of the order", () => {
  const cells = [...bar(1, 1, 30, 4), ...bar(5, 1, 20, 4), ...bar(9, 1, 10, 4)];
  const v = viewOfSelection(cells, "head", "x_desc", 1, null);
  assert.deepEqual(heads(v.ordered), [10, 20, 30]);
  assert.equal(v.ordered.length, 12);
  assert.equal(v.badges.size, 3);
  assert.equal(v.badges.get("9,1")!.text, "1");
  assert.equal(v.ranks.get("12,1"), 1);
  assert.equal(viewOfSelection(cells, "cell", "x_desc", 1, null).badges.size, 12);
});

test("centre out over bars gives both sides the same wave", () => {
  const cells = [...bar(1, 1, 1, 3), ...bar(4, 1, 2, 3), ...bar(7, 1, 3, 3), ...bar(10, 1, 4, 3)];
  const v = viewOfSelection(cells, "head", "center_out_x", 1, null);
  assert.equal(v.ranks.get("4,1"), v.ranks.get("7,1"));
  assert.equal(v.ranks.get("1,1"), v.ranks.get("10,1"));
  assert.ok(v.ranks.get("1,1")! > v.ranks.get("4,1")!);
});

test("picking order is kept for whole fixtures", () => {
  const cells = [...bar(1, 1, 7, 2), cell(5, 1, 3), cell(4, 1, 9)];
  const v = viewOfSelection([cells[2], cells[1], cells[0], cells[3]], "head", "selection", 1, null);
  assert.deepEqual(v.ordered.map(cellToken), ["3", "7.1", "7.2", "9"]);
});

test("every order mode returns every cell exactly once, with bars in the mix", () => {
  const cells = [...bar(1, 1, 1, 5), ...bar(7, 1, 2, 5), cell(3, 3, 3), cell(4, 3, 4), cell(9, 5, 5)];
  const modes = ["selection", "x_asc", "y_desc", "edges_in", "center_out", "center_out_portal", "radial_out",
    "odd_even", "snake_x", "snake_y", "clock_cw", "spiral_in", "diag_tl_br", "box_out", "diamond_in",
    "v_wave_up", "checkerboard", "cross_x", "random_geo"] as const;
  for (const unit of ["head", "cell"] as const)
    for (const mode of modes) {
      const v = viewOfSelection(cells, unit, mode, 3, null);
      assert.deepEqual(v.ordered.map(cellToken).sort(), cells.map(cellToken).sort(), `${unit} ${mode}`);
    }
});

test("segments give a route with its own colours", () => {
  const cells = [cell(1, 1, 1), cell(2, 1, 2), cell(5, 1, 3), cell(5, 2, 4)];
  const v = viewOfSegments(cells, [
    { id: "a", name: "A", cellKeys: ["1,1", "2,1"], direction: "rl", color: 0x111111 },
    { id: "b", name: "B", cellKeys: ["5,1", "5,2"], direction: "tb", color: 0x222222 },
  ]);
  assert.deepEqual(heads(v.ordered), [2, 1, 3, 4]);
  assert.equal(v.badges.get("5,2")!.color, 0x222222);
  assert.ok(v.arrows.some((a) => a.jump));
});

test("splitting never tears a fixture in head mode", () => {
  const cells = [1, 2, 3, 4].flatMap((n) => bar(n * 3, 1, n, 3));
  const steps = splitSteps(cells, "head", 1, 2, 1);
  assert.deepEqual(steps.map(heads), [[1, 3], [2, 4]]);
  assert.ok(steps.every((s) => s.length === 6));
});

test("groups are sent only when they cover the selection exactly", () => {
  const sel = [1, 2, 3, 4].map((n) => cell(n, 1, n));
  const g = (id: number, headNos: number[], headTokens?: string[]) => ({ id, name: `G${id}`, headNos, headTokens });
  const ids = (l: { id: number }[]) => l.map((x) => x.id);
  assert.deepEqual(ids(groupsCovering(sel, [g(1, [3, 4]), g(2, [1, 2])])), [2, 1]);
  assert.deepEqual(ids(groupsCovering(sel, [g(1, [1, 2])])), []);
  assert.deepEqual(ids(groupsCovering(sel, [g(1, [1, 2, 3, 4, 5])])), []);
  assert.deepEqual(ids(groupsCovering(sel, [g(1, [1, 2, 3, 4]), g(2, [1, 2])])), [1]);
  assert.deepEqual(ids(groupsCovering(sel, [g(9, [1, 2, 3, 4]), g(1, [1, 2]), g(2, [3, 4])])), [1, 2]);
  assert.deepEqual(ids(groupsCovering(sel, [g(1, [1, 2, 3, 4], ["1.1", "2.1", "3.1", "4.1"])])), []);
});

test("models get different gels until the gels run out, and shares count fixtures, not elements", () => {
  const models = Array.from({ length: 12 }, (_, i) => `Model ${i}`);
  assignModelColors(models);
  assert.equal(new Set(models.map(getModelColorCss)).size, 12);
  const shares = modelShares([
    ...bar(1, 1, 1, 9).map((c) => ({ ...c, modelName: "Model 1" })),
    { ...cell(1, 2, 2), modelName: "Model 2" },
    { ...cell(2, 2, 3), modelName: "Model 2" },
  ]);
  assert.deepEqual(shares.map((s) => [s.model, s.count]), [["Model 2", 2], ["Model 1", 1]]);
});

test("route numbers run on from stretch to stretch; halves from the centre share theirs", () => {
  const cells = [1, 2, 3, 4].map((x) => cell(x, 1, x)).concat([cell(6, 1, 5), cell(7, 1, 6)]);
  const v = viewOfSegments(cells, [
    { id: "a", name: "A", cellKeys: ["1,1", "2,1", "3,1", "4,1"], direction: "center_out", color: 1 },
    { id: "b", name: "B", cellKeys: ["6,1", "7,1"], direction: "lr", color: 2 },
  ]);
  assert.deepEqual(["1,1", "2,1", "3,1", "4,1", "6,1", "7,1"].map((k) => v.badges.get(k)!.text), ["2", "1", "1", "2", "3", "4"]);
  assert.equal(v.ranks.get("7,1"), 4);
});
