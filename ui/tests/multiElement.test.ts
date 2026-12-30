import test from "node:test";
import assert from "node:assert/strict";
import type { GridCell, PatchHead } from "../src/types.ts";
import {
  cellsOfTokens,
  cellToken,
  dedupeAndMergeCells,
  expandHeadsToElements,
  formatHeadToken,
  pickHeads,
} from "../src/utils/multiElement.ts";

function mkHead(headNo: number, elementCount = 1, elementNo?: number): PatchHead {
  return {
    headNo,
    dmx: `1-${String(headNo).padStart(3, "0")}`,
    name: "Bar1812PixIP",
    type: "Bar1812PixIP 72ch",
    role: "wash",
    duplicateHeadNo: false,
    missing: false,
    elementCount,
    elementNo,
  };
}

function mkCell(x: number, y: number, headNo: number, elementNo = 0): GridCell {
  return {
    x,
    y,
    headNo,
    elementNo,
    dmx: "1-001",
    label: formatHeadToken(headNo, elementNo),
    role: "wash",
    duplicateHeadNo: false,
    missing: false,
  };
}

test("formatHeadToken and cellToken format ordinary and multi-element heads", () => {
  assert.equal(formatHeadToken(12), "12");
  assert.equal(formatHeadToken(12, 0), "12");
  assert.equal(formatHeadToken(101, 7), "101.7");
  assert.equal(cellToken(mkCell(1, 1, 101, 18)), "101.18");
  assert.equal(cellToken(mkCell(1, 1, 5, 0)), "5");
});

test("expandHeadsToElements expands multi-element fixtures and preserves single element picks", () => {
  const expanded = expandHeadsToElements([mkHead(101, 18)]);
  assert.equal(expanded.length, 18);
  assert.equal(expanded[0].elementNo, 1);
  assert.equal(expanded[17].elementNo, 18);

  const single = expandHeadsToElements([mkHead(101, 18, 7)]);
  assert.equal(single.length, 1);
  assert.equal(single[0].elementNo, 7);

  const ordinary = expandHeadsToElements([mkHead(10, 1)]);
  assert.equal(ordinary.length, 1);
  assert.equal(ordinary[0].elementNo, 0);
});

test("dedupeAndMergeCells keeps all 18 elements of one head and moves individual elements cleanly", () => {
  const incoming = Array.from({ length: 18 }, (_, i) => mkCell(i + 1, 1, 101, i + 1));
  const merged = dedupeAndMergeCells([], incoming, 20, 10);
  assert.equal(merged.length, 18);

  // Move 101.7 from (7,1) to (7,2): sibling elements 101.1..185.18 must remain intact
  const moved7 = dedupeAndMergeCells(merged, [mkCell(7, 2, 101, 7)], 20, 10);
  assert.equal(moved7.length, 18);
  const el7 = moved7.find((c) => c.headNo === 101 && c.elementNo === 7);
  assert.deepEqual(el7 ? [el7.x, el7.y] : null, [7, 2]);
  assert.ok(moved7.some((c) => c.headNo === 101 && c.elementNo === 6 && c.x === 6 && c.y === 1));
  assert.ok(moved7.some((c) => c.headNo === 101 && c.elementNo === 8 && c.x === 8 && c.y === 1));
});

test("pickHeads sends whole fixtures in head mode and exact elements in element mode", () => {
  const cells = [mkCell(1, 1, 7, 1), mkCell(2, 1, 7, 2), mkCell(3, 1, 9)];
  assert.deepEqual(pickHeads(cells, "head"), { headNos: [7, 9] });
  assert.deepEqual(pickHeads(cells, "cell"), { headNos: [7, 7, 9], headTokens: ["7.1", "7.2", "9"] });
  assert.deepEqual(pickHeads([mkCell(1, 1, 3)], "cell"), { headNos: [3] });
});

test("cellsOfTokens restores the saved order element by element", () => {
  const cells = [mkCell(1, 1, 7, 1), mkCell(2, 1, 7, 2), mkCell(3, 1, 7, 3), mkCell(4, 1, 9)];
  assert.deepEqual(cellsOfTokens(cells, [9, 7, 7], ["9", "7.3", "7.1"]).map(cellToken), ["9", "7.3", "7.1"]);
  assert.deepEqual(cellsOfTokens(cells, [7]).map(cellToken), ["7.1", "7.2", "7.3"]);
  assert.deepEqual(cellsOfTokens(cells, [7], ["7.8"]), []);
});
