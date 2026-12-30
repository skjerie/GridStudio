import test from "node:test";
import assert from "node:assert/strict";
import type { GridProject } from "../src/types.ts";
import {
  activeTab,
  DEFAULT_PROJECT,
  editGrids,
  editTab,
  followPlan,
  keepLocal,
  knownGroups,
  normalizeProject,
  openStudio,
  openTab,
  patchProject,
  redoStudio,
  undoStudio,
} from "../src/state/studio.ts";
import { moveCells } from "../src/utils/gridOps.ts";
import { bar, cell, draw } from "./helpers.ts";

const start = () => {
  const s = openStudio({ ...DEFAULT_PROJECT, grids: undefined, cells: [cell(1, 1, 1), ...bar(1, 2, 5, 3)] });
  return { ...s, selection: ["1,2", "2,2", "3,2"] };
};

test("an edit, undo and redo carry cells, selection and segments together", () => {
  let s = editTab(start(), "seg", 0, (tab) => ({
    tab: { ...tab, segments: [{ id: "a", name: "A", cellKeys: ["1,2", "3,2"], direction: "lr" }] },
  }));
  const before = s;
  s = editTab(s, "move", 5000, (tab) => {
    const r = moveCells(tab, ["1,2", "2,2", "3,2"], 4, 3);
    return { tab: { ...tab, ...r }, selection: r.selected };
  });
  assert.deepEqual(s.selection, ["5,5", "6,5", "7,5"]);
  assert.deepEqual(activeTab(s.project).segments![0].cellKeys, ["5,5", "7,5"]);
  assert.equal(s.project.cells, activeTab(s.project).cells);

  const back = undoStudio(s);
  assert.deepEqual(draw(back.project.cells), draw(before.project.cells));
  assert.deepEqual(back.selection, before.selection);
  assert.deepEqual(activeTab(back.project).segments![0].cellKeys, ["1,2", "3,2"]);
  assert.deepEqual(draw(redoStudio(back).project.cells), draw(s.project.cells));
});

test("undo leaves settings and patch alone", () => {
  let s = editTab(start(), "clear", 0, (tab) => ({ tab: { ...tab, cells: [] } }));
  assert.deepEqual(s.selection, []);
  s = patchProject(s, (p) => ({ ...p, magicQUrl: "http://10.0.0.2:8080" }));
  s = undoStudio(s);
  assert.equal(s.project.cells.length, 4);
  assert.equal(s.project.magicQUrl, "http://10.0.0.2:8080");
});

test("a deleted grid comes back with undo, on the same tab", () => {
  let s = editGrids(start(), "add", 0, (grids) => ({
    grids: [...grids, { ...grids[0], id: "two", name: "Two", cells: [cell(1, 1, 9)] }],
    activeId: "two",
  }));
  s = editGrids(s, "delete", 5000, (grids) => ({ grids: grids.filter((g) => g.id !== "two") }));
  assert.equal(s.project.grids!.length, 1);
  s = undoStudio(s);
  assert.equal(activeTab(s.project).name, "Two");
  s = openTab(s, "grid-1");
  assert.equal(s.project.cells.length, 4);
  assert.deepEqual(s.selection, []);
});

test("a no-op edit does not fill the history", () => {
  const s = start();
  assert.equal(editTab(s, "x", 0, () => null), s);
  assert.equal(editTab(s, "x", 0, (tab) => ({ tab })), s);
});

test("old and damaged projects open", () => {
  const p = normalizeProject({ cells: [cell(1, 1, 1), cell(1, 1, 2)], width: 0 } as unknown as GridProject);
  assert.equal(p.grids!.length, 1);
  assert.equal(p.cells.length, 1);
  assert.equal(p.osc.oscPort, 8000);
});

test("known groups come from saved selections first, then from grids bound to a group", () => {
  const s = start();
  const tab = activeTab(s.project);
  const g = knownGroups([
    { ...tab, groupNo: 31 },
    {
      ...tab,
      id: "b",
      subgroups: [
        { id: "s", name: "Ends", groupNo: 40, orderMode: "selection", headNos: [5, 5], headTokens: ["5.1", "5.3"], dmxKeys: [], enabled: true },
        { id: "t", name: "Free", groupNo: 0, orderMode: "selection", headNos: [1], dmxKeys: [], enabled: true },
      ],
    },
  ]);
  assert.deepEqual([...g.keys()].sort(), [31, 40]);
  assert.deepEqual(g.get(40)!.headTokens, ["5.1", "5.3"]);
  assert.deepEqual(g.get(31)!.headNos, [1, 5]);
});

test("following the console: first plan opens a tab, later ones update it and keep the selection", () => {
  const plan = (cells: ReturnType<typeof bar>) => ({ width: 6, height: 4, cells });
  let r = followPlan(start(), plan(bar(1, 1, 5, 3)));
  assert.equal(r.outcome, "applied");
  assert.equal(activeTab(r.studio.project).mirror, true);
  assert.equal(r.studio.project.grids!.length, 2);

  let s = { ...r.studio, selection: ["2,1"] };
  assert.equal(followPlan(s, plan(bar(1, 1, 5, 3))).studio, s);
  r = followPlan(s, plan(bar(1, 3, 5, 3)));
  assert.equal(r.outcome, "applied");
  assert.deepEqual(r.studio.selection, ["2,3"]);

  // Edited here, console unchanged: the edit stays.
  s = editTab(r.studio, "move", 0, (tab) => ({ tab: { ...tab, ...moveCells(tab, ["1,3", "2,3", "3,3"], 1, 0) } }));
  assert.equal(followPlan(s, plan(bar(1, 3, 5, 3))).outcome, "same");
  assert.equal(followPlan(s, plan(bar(1, 3, 5, 3))).studio, s);
  // Both changed: ask.
  const other = plan(bar(1, 4, 5, 3));
  assert.equal(followPlan(s, other).outcome, "conflict");
  assert.equal(followPlan(s, other).studio, s);
  assert.equal(followPlan(keepLocal(s, other), other).outcome, "same");
  const forced = followPlan(s, other, true);
  assert.equal(forced.outcome, "applied");
  assert.deepEqual(draw(activeTab(forced.studio.project).cells), draw(other.cells));
  // The console caught up with the edit made here: from now on it is followed again.
  const caught = followPlan(s, plan(bar(2, 3, 5, 3))).studio;
  assert.equal(followPlan(caught, other).outcome, "applied");
});
