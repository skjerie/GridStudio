import test from "node:test";
import assert from "node:assert/strict";
import type { GridProject } from "../src/types.ts";
import { activeTab, DEFAULT_GRID, DEFAULT_PROJECT, editGrids, editTab, normalizeProject, openStudio, openTab, patchProject, redoStudio, undoStudio, type Studio } from "../src/state/studio.ts";
import { isDirty, takeRemote } from "../src/state/sync.ts";
import { cell, draw } from "./helpers.ts";

/** The way through the PC: text and back, with the empty fields it adds. */
const sent = (p: GridProject): GridProject => {
  const raw = JSON.parse(JSON.stringify(p));
  for (const g of raw.grids) {
    g.groupNo ??= 0;
    g.syncedSig ??= null;
  }
  return normalizeProject(raw);
};
const start = () =>
  openStudio({
    ...DEFAULT_PROJECT,
    showId: "s",
    grids: [
      { ...DEFAULT_GRID, id: "a", name: "A", cells: [cell(1, 1, 1)] },
      { ...DEFAULT_GRID, id: "b", name: "B", cells: [cell(1, 1, 2)] },
    ],
    activeGridId: "a",
  });
const add = (s: Studio, x: number, no: number, label = `add ${no}`) =>
  editTab(s, label, no * 10_000, (t) => ({ tab: { ...t, cells: [...t.cells, cell(x, 1, no)] } }));
const grid = (p: GridProject, id: string) => draw(p.grids!.find((g) => g.id === id)!.cells);

test("nothing new on the other side changes nothing here", () => {
  const s = start();
  const out = takeRemote(s, s.project, sent(s.project));
  assert.equal(out.studio, s);
  assert.equal(isDirty(out.base, s.project), false);
});

test("edits of different grids come together, and only the own ones are left to save", () => {
  const s = start();
  const pc = add(s, 2, 10);
  const pad = add(openTab(s, "b"), 2, 20);
  const out = takeRemote(pad, s.project, sent(pc.project));
  assert.deepEqual(grid(out.studio.project, "a"), { "1,1": "1", "2,1": "10" });
  assert.deepEqual(grid(out.studio.project, "b"), { "1,1": "2", "2,1": "20" });
  assert.equal(activeTab(out.studio.project).id, "b", "every device keeps its own open tab");
  assert.equal(isDirty(out.base, out.studio.project), true);
  // The PC takes that over and has nothing to save: no endless exchange.
  const back = takeRemote(pc, pc.project, sent(out.studio.project));
  assert.deepEqual(grid(back.studio.project, "b"), { "1,1": "2", "2,1": "20" });
  assert.equal(activeTab(back.studio.project).id, "a");
  assert.equal(isDirty(back.base, back.studio.project), false);
});

test("a tablet that slept takes everything and saves nothing", () => {
  const s = start();
  const pc = add(add(s, 2, 10), 3, 11);
  const out = takeRemote(s, s.project, sent(pc.project));
  assert.deepEqual(grid(out.studio.project, "a"), { "1,1": "1", "2,1": "10", "3,1": "11" });
  assert.deepEqual(draw(out.studio.project.cells), grid(out.studio.project, "a"));
  assert.equal(isDirty(out.base, out.studio.project), false);
});

test("both changed the same grid: the one here stays and goes out", () => {
  const s = start();
  const out = takeRemote(add(s, 3, 30), s.project, sent(add(s, 2, 10).project));
  assert.deepEqual(grid(out.studio.project, "a"), { "1,1": "1", "3,1": "30" });
  assert.equal(isDirty(out.base, out.studio.project), true);
  // The same edit on both sides, as when both follow the console, needs no saving.
  const twin = takeRemote(add(s, 2, 10), s.project, sent(add(s, 2, 10).project));
  assert.equal(isDirty(twin.base, twin.studio.project), false);
});

test("undo does not take back what the other device did", () => {
  const s = start();
  const mine = add(openTab(s, "b"), 2, 20);
  const out = takeRemote(mine, mine.project, sent(add(openTab(mine, "a"), 2, 10).project));
  const undone = undoStudio(out.studio);
  assert.deepEqual(grid(undone.project, "a"), { "1,1": "1", "2,1": "10" });
  assert.deepEqual(grid(undone.project, "b"), { "1,1": "2" });
  // The own edit of a grid that was replaced meanwhile has nothing to take back.
  const same = add(s, 2, 10);
  const over = takeRemote(same, same.project, sent(add(same, 3, 11).project));
  assert.equal(over.studio.history.past.length, 0);
  assert.deepEqual(grid(undoStudio(over.studio).project, "a"), { "1,1": "1", "2,1": "10", "3,1": "11" });
});

test("undo never changes a grid that is not open: it only opens it first", () => {
  const s = start();
  const b = add(openTab(s, "b"), 2, 20);
  const pc = add(openTab(b, "a"), 2, 10);
  // The tablet edits the same grid, so nothing of this device is left to take back there.
  const pad = editTab(openTab(openStudio(sent(pc.project)), "a"), "pad", 1, (t) => ({ tab: { ...t, cells: [...t.cells, cell(3, 1, 30)] } }));
  const now = takeRemote(pc, pc.project, sent(pad.project)).studio;
  const first = undoStudio(now);
  assert.equal(activeTab(first.project).id, "b");
  assert.deepEqual(grid(first.project, "b"), { "1,1": "2", "2,1": "20" }, "the first press only shows the grid");
  assert.equal(first.history, now.history);
  const second = undoStudio(first);
  assert.deepEqual(grid(second.project, "b"), { "1,1": "2" });
  assert.deepEqual(grid(second.project, "a"), { "1,1": "1", "2,1": "10", "3,1": "30" });
  // The same way forward.
  const away = redoStudio(openTab(second, "a"));
  assert.equal(activeTab(away.project).id, "b");
  assert.deepEqual(grid(away.project, "b"), { "1,1": "2" });
  assert.deepEqual(grid(redoStudio(away).project, "b"), { "1,1": "2", "2,1": "20" });
});

test("undo of a new or closed tab still takes one press", () => {
  const s = start();
  const made = editGrids(s, "new", 1, (g) => ({ grids: [...g, { ...DEFAULT_GRID, id: "c", name: "C", cells: [] }], activeId: "c" }));
  assert.equal(undoStudio(made).project.grids!.length, 2);
  const closed = editGrids(s, "close", 1, (g) => ({ grids: g.slice(1), activeId: "b" }));
  assert.equal(undoStudio(closed).project.grids!.length, 2);
});

test("tabs opened and closed on the other device", () => {
  const s = start();
  const more = editGrids(s, "new", 1, (g) => ({ grids: [...g, { ...DEFAULT_GRID, id: "c", name: "C" }], activeId: "c" }));
  const opened = takeRemote(s, s.project, sent(more.project));
  assert.deepEqual(opened.studio.project.grids!.map((g) => g.id), ["a", "b", "c"]);
  assert.equal(activeTab(opened.studio.project).id, "a");
  const less = editGrids(s, "close", 1, (g) => ({ grids: g.filter((x) => x.id !== "a") }));
  const closed = takeRemote(s, s.project, sent(less.project));
  assert.deepEqual(closed.studio.project.grids!.map((g) => g.id), ["b"]);
  assert.equal(isDirty(closed.base, closed.studio.project), false);
  // Closed there but edited here a moment ago: the work stays.
  const kept = takeRemote(add(s, 2, 10), s.project, sent(less.project));
  assert.deepEqual(kept.studio.project.grids!.map((g) => g.id).sort(), ["a", "b"]);
  // Closed here, untouched there: it stays closed.
  const mine = takeRemote(less, s.project, sent(s.project));
  assert.deepEqual(mine.studio.project.grids!.map((g) => g.id), ["b"]);
  assert.equal(isDirty(mine.base, mine.studio.project), true);
});

test("settings follow the same rule", () => {
  const s = start();
  const url = patchProject(s, (p) => ({ ...p, magicQUrl: "http://10.0.0.5:8080" }));
  const dir = patchProject(s, (p) => ({ ...p, showDir: "D:/x" }));
  const out = takeRemote(dir, s.project, sent(url.project));
  assert.equal(out.studio.project.magicQUrl, "http://10.0.0.5:8080");
  assert.equal(out.studio.project.showDir, "D:/x");
});
