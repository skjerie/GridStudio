import test from "node:test";
import assert from "node:assert/strict";
import type { GridCell, SegmentDef, SubgroupDef } from "../src/types.ts";
import {
  buildSegmentPreset,
  buildSubgroupFromSegment,
  computeCompositeSegmentOrder,
  computeSegmentArrows,
  detectGridSegments,
  flipSegmentDirection,
  getSegmentOrderedCells,
  orderSegmentCells,
  remapSegmentsForCells,
  toggleSegmentCenterMode,
  upsertSubgroupsFromSegments,
} from "../src/utils/segmentOrder.ts";

function cell(x: number, y: number, headNo: number): GridCell {
  return {
    x,
    y,
    headNo,
    elementNo: 0,
    dmx: `1-${String(headNo).padStart(3, "0")}`,
    label: `${headNo}`,
    role: "beam",
    duplicateHeadNo: false,
    missing: false,
  };
}

function buildFullStage60(): GridCell[] {
  const leftPortal = [
    cell(2, 3, 1), cell(2, 4, 2), cell(2, 5, 3), cell(2, 6, 4),
    cell(2, 7, 5), cell(2, 8, 6), cell(2, 9, 7), cell(2, 10, 8),
    cell(3, 2, 32), cell(4, 2, 33), cell(5, 2, 34), cell(6, 2, 35),
    cell(7, 2, 36), cell(8, 2, 37), cell(9, 2, 38), cell(10, 2, 39),
    cell(11, 3, 16), cell(11, 4, 9), cell(11, 5, 10), cell(11, 6, 11),
    cell(11, 7, 12), cell(11, 8, 13), cell(11, 9, 14), cell(11, 10, 15),
  ];
  const floorSharpy = Array.from({ length: 12 }, (_, i) => cell(13 + i, 10, 87 + i));
  const rightPortal = [
    cell(26, 3, 17), cell(26, 4, 18), cell(26, 5, 19), cell(26, 6, 20),
    cell(26, 7, 21), cell(26, 8, 22), cell(26, 9, 64), cell(26, 10, 23),
    cell(27, 2, 40), cell(28, 2, 41), cell(29, 2, 42), cell(30, 2, 43),
    cell(31, 2, 44), cell(32, 2, 45), cell(33, 2, 46), cell(34, 2, 47),
    cell(35, 3, 27), cell(35, 4, 24), cell(35, 5, 25), cell(35, 6, 26),
    cell(35, 7, 28), cell(35, 8, 29), cell(35, 9, 30), cell(35, 10, 31),
  ];
  return [...leftPortal, ...floorSharpy, ...rightPortal];
}

test("Segment order uses (x, y) geometry, ignores shuffled Head No", () => {
  // Shuffled head numbers along horizontal segment x=1..6, y=2
  const hSeg = [
    cell(3, 2, 99),
    cell(1, 2, 42),
    cell(6, 2, 5),
    cell(2, 2, 88),
    cell(5, 2, 12),
    cell(4, 2, 71),
  ];

  const lr = orderSegmentCells(hSeg, "lr");
  assert.deepEqual(lr.steps.map((s) => s.cell.headNo), [42, 88, 99, 71, 12, 5]);
  assert.deepEqual(orderSegmentCells(hSeg, "rl").steps.map((s) => s.cell.headNo), [5, 12, 71, 99, 88, 42]);

  const cOut = orderSegmentCells(hSeg, "center_out");
  assert.deepEqual(cOut.steps.map((s) => s.cell.headNo), [99, 71, 88, 12, 42, 5]);
  assert.deepEqual(cOut.steps.map((s) => s.waveRank), [1, 1, 2, 2, 3, 3]);
  const cOutArrows = computeSegmentArrows(cOut.steps, "center_out", cOut.bounds);
  // Zero arrows crossing center between x=3 (99) and x=4 (71)
  assert.ok(!cOutArrows.some((a) => a.from.headNo === 99 && a.to.headNo === 71));
  assert.ok(cOutArrows.some((a) => a.from.headNo === 99 && a.to.headNo === 88));
  assert.ok(cOutArrows.some((a) => a.from.headNo === 71 && a.to.headNo === 12));

  const cIn = orderSegmentCells(hSeg, "center_in");
  assert.deepEqual(cIn.steps.map((s) => s.cell.headNo), [42, 5, 88, 12, 99, 71]);

  // Vertical segment with shuffled Head Nos
  const vSeg = [cell(5, 4, 16), cell(5, 1, 900), cell(5, 3, 2), cell(5, 2, 50)];
  assert.deepEqual(orderSegmentCells(vSeg, "tb").steps.map((s) => s.cell.headNo), [900, 50, 2, 16]);
  assert.deepEqual(orderSegmentCells(vSeg, "bt").steps.map((s) => s.cell.headNo), [16, 2, 50, 900]);

  assert.equal(flipSegmentDirection("lr"), "rl");
  assert.equal(flipSegmentDirection("tb"), "bt");
  assert.equal(flipSegmentDirection("center_out"), "center_in");
  assert.equal(toggleSegmentCenterMode("lr"), "center_out");
  assert.equal(toggleSegmentCenterMode("center_out"), "center_in");
  assert.equal(toggleSegmentCenterMode("center_in"), "center_out");
});

test("detectGridSegments cleanly splits full 60-head 2-portal stage into 7 trusses L->R", () => {
  const stage = buildFullStage60();
  const segs = detectGridSegments(stage);
  assert.equal(segs.length, 7);
  assert.deepEqual(segs.map((s) => s.cellKeys.length), [8, 8, 8, 12, 8, 8, 8]);
});

test("contour_lr preset reproduces User Pic 3 exact 7-truss arrow path (bt -> lr -> tb -> lr -> bt -> lr -> tb)", () => {
  const stage = buildFullStage60();
  const presetSegs = buildSegmentPreset(stage, "contour_lr");
  assert.equal(presetSegs.length, 7);
  assert.deepEqual(
    presetSegs.map((s) => s.direction),
    ["bt", "lr", "tb", "lr", "bt", "lr", "tb"]
  );

  const comp = computeCompositeSegmentOrder(stage, presetSegs);
  assert.equal(comp.combined.length, 60);
  assert.equal(new Set(comp.combined.map((s) => s.cell.headNo)).size, 60);
  // Segment 1 (left outer leg bt): 8 -> 1
  assert.deepEqual(comp.resolved[0].steps.map((s) => s.cell.headNo), [8, 7, 6, 5, 4, 3, 2, 1]);
  // Segment 2 (left top lr): 32 -> 39
  assert.deepEqual(comp.resolved[1].steps.map((s) => s.cell.headNo), [32, 33, 34, 35, 36, 37, 38, 39]);
  // Segment 3 (left inner leg tb): 16, 9..15
  assert.deepEqual(comp.resolved[2].steps.map((s) => s.cell.headNo), [16, 9, 10, 11, 12, 13, 14, 15]);
  // Segment 4 (floor lr): 87 -> 98
  assert.deepEqual(comp.resolved[3].steps.map((s) => s.cell.headNo), [87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98]);
  // Segment 5 (right inner leg bt): 23 -> 17
  assert.deepEqual(comp.resolved[4].steps.map((s) => s.cell.headNo), [23, 64, 22, 21, 20, 19, 18, 17]);
  // Segment 6 (right top lr): 40 -> 47
  assert.deepEqual(comp.resolved[5].steps.map((s) => s.cell.headNo), [40, 41, 42, 43, 44, 45, 46, 47]);
  // Segment 7 (right outer leg tb): 27 -> 31
  assert.deepEqual(comp.resolved[6].steps.map((s) => s.cell.headNo), [27, 24, 25, 26, 28, 29, 30, 31]);

  // Transition arrows connect every truss corner cleanly along the contour
  assert.equal(comp.transitionArrows.length, 6);
});

test("Portal Center Out / In, Legs Alt, From Groups & Overlapping Segment Deduplication", () => {
  const stage = buildFullStage60();

  const pOut = buildSegmentPreset(stage, "portal_center_out");
  assert.deepEqual(
    pOut.map((s) => s.direction),
    ["tb", "rl", "tb", "center_out", "tb", "lr", "tb"]
  );

  const pIn = buildSegmentPreset(stage, "portal_center_in");
  assert.deepEqual(
    pIn.map((s) => s.direction),
    ["bt", "lr", "bt", "center_in", "bt", "rl", "bt"]
  );

  const alt = buildSegmentPreset(stage, "legs_alt");
  assert.deepEqual(
    alt.map((s) => s.direction),
    ["tb", "lr", "bt", "center_out", "tb", "lr", "bt"]
  );

  const groups = [
    { id: 1, name: "Left Top", headNos: [32, 33, 34, 35, 36, 37, 38, 39], dmxKeys: [] },
    { id: 2, name: "Floor", headNos: [87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98], dmxKeys: [] },
  ];
  const fromGroups = buildSegmentPreset(stage, "from_groups", groups);
  assert.equal(fromGroups.length, 2);
  assert.equal(fromGroups[0].groupId, 1);
  assert.equal(fromGroups[1].groupId, 2);

  // Overlapping custom segments deduplicate in global combined order (first win)
  const overlap: SegmentDef[] = [
    { id: "a", name: "Floor CenterOut", cellKeys: ["13,10", "14,10", "15,10", "16,10"], direction: "center_out" },
    { id: "b", name: "Left Outer + overlap", cellKeys: ["2,10", "2,9", "13,10"], direction: "bt" },
  ];
  const comp = computeCompositeSegmentOrder(stage, overlap);
  assert.equal(comp.combined.length, 6);
  const heads = comp.combined.map((s) => s.cell.headNo);
  assert.equal(new Set(heads).size, 6);
});

test("remapSegmentsForCells follows moved/transformed cells and drops deleted ones", () => {
  const prevCells = [
    cell(1, 1, 10),
    cell(2, 1, 20),
    cell(3, 1, 30),
    cell(4, 1, 40),
  ];
  const segments: SegmentDef[] = [
    { id: "s1", name: "Left", cellKeys: ["1,1", "2,1"], direction: "lr" },
    { id: "s2", name: "Right", cellKeys: ["3,1", "4,1"], direction: "rl" },
  ];

  // Move (1,1) -> (1,5), (2,1) -> (2,5); delete (3,1) and (4,1)
  const nextCells = [
    cell(1, 5, 10),
    cell(2, 5, 20),
  ];
  const remapped = remapSegmentsForCells(segments, prevCells, nextCells);
  assert.equal(remapped.length, 1);
  assert.equal(remapped[0].id, "s1");
  assert.deepEqual(remapped[0].cellKeys, ["1,5", "2,5"]);

  // Transpose vertical (10,20) to column x=10, y=2..3
  const transposed = [cell(10, 2, 10), cell(10, 3, 20)];
  const remapped2 = remapSegmentsForCells(remapped, nextCells, transposed);
  assert.deepEqual(remapped2[0].cellKeys, ["10,2", "10,3"]);
});

test("getSegmentOrderedCells and upsertSubgroupsFromSegments create/update subgroups without duplicates", () => {
  const stage = buildFullStage60();
  const contour = buildSegmentPreset(stage, "contour_lr");
  assert.equal(contour.length, 7);

  // Verify exact segment head order for bt, lr, tb, and center_out
  const leg1 = getSegmentOrderedCells(stage, contour[0]); // Стойка 1 (bt: y=10..3 => 8..1)
  assert.deepEqual(leg1.map((c) => c.headNo), [8, 7, 6, 5, 4, 3, 2, 1]);

  const top1 = getSegmentOrderedCells(stage, contour[1]); // Верх 1 (lr: 32..39)
  assert.deepEqual(top1.map((c) => c.headNo), [32, 33, 34, 35, 36, 37, 38, 39]);

  const floorCenterOut = getSegmentOrderedCells(stage, {
    ...contour[3],
    direction: "center_out",
  });
  assert.deepEqual(
    floorCenterOut.map((c) => c.headNo),
    [92, 93, 91, 94, 90, 95, 89, 96, 88, 97, 87, 98],
  );

  let seq = 1;
  const firstPass = upsertSubgroupsFromSegments(stage, contour, [], () => `sub-${seq++}`);
  assert.equal(firstPass.addedCount, 7);
  assert.equal(firstPass.updatedCount, 0);
  assert.equal(firstPass.nextSubgroups.length, 7);
  assert.deepEqual(firstPass.nextSubgroups[0].headNos, [8, 7, 6, 5, 4, 3, 2, 1]);
  assert.equal(firstPass.nextSubgroups[0].groupNo, 0);

  // Bind groupId 25 on segment 2 (Верх 1) and reverse its direction, then upsert again
  const updatedSegments: SegmentDef[] = contour.map((s, idx) =>
    idx === 1 ? { ...s, groupId: 25, direction: "rl" } : s
  );
  const secondPass = upsertSubgroupsFromSegments(
    stage,
    updatedSegments,
    firstPass.nextSubgroups as SubgroupDef[],
    () => `sub-${seq++}`,
  );
  assert.equal(secondPass.addedCount, 0);
  assert.equal(secondPass.updatedCount, 7);
  assert.equal(secondPass.nextSubgroups.length, 7);
  assert.equal(secondPass.nextSubgroups[1].groupNo, 25);
  assert.deepEqual(secondPass.nextSubgroups[1].headNos, [39, 38, 37, 36, 35, 34, 33, 32]);

  const single = buildSubgroupFromSegment(stage, updatedSegments[1], () => "custom-id");
  assert.ok(single);
  assert.equal(single.id, "custom-id");
  assert.equal(single.groupNo, 25);
});

test("a segment made of one bar follows every element of the bar", () => {
  const before = Array.from({ length: 6 }, (_, i) => elementCell(i + 1, 1, i + 1));
  const after = Array.from({ length: 6 }, (_, i) => elementCell(3, i + 2, i + 1));
  const seg: SegmentDef = {
    id: "s",
    name: "Bar",
    cellKeys: before.map((c) => `${c.x},${c.y}`),
    direction: "lr",
  };
  const [moved] = remapSegmentsForCells([seg], before, after);
  assert.deepEqual(moved.cellKeys, after.map((c) => `${c.x},${c.y}`));
  const { nextSubgroups } = upsertSubgroupsFromSegments(after, [{ ...moved, direction: "bt" }], []);
  assert.deepEqual(nextSubgroups[0].headTokens, ["40.6", "40.5", "40.4", "40.3", "40.2", "40.1"]);
});

function elementCell(x: number, y: number, elementNo: number): GridCell {
  return {
    x,
    y,
    headNo: 40,
    elementNo,
    dmx: "1-001",
    label: "Bar",
    role: "wash",
    duplicateHeadNo: false,
    missing: false,
  };
}
