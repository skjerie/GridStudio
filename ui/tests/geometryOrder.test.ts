import test from "node:test";
import assert from "node:assert/strict";
import type { GridCell } from "../src/types.ts";
import {
  computeGeometricOrder,
  computeGroupedGeometricOrders,
  computeSelectionGeometry,
  computeVisualFlowArrows,
  flipOrderMode,
} from "../src/utils/geometryOrder.ts";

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

function headsOf(steps: ReturnType<typeof computeGeometricOrder>): number[] {
  return steps.map((s) => s.cell.headNo);
}

test("Case 1: Horizontal row (x=1..6, y=1)", () => {
  const row = [
    cell(6, 1, 6),
    cell(2, 1, 2),
    cell(5, 1, 5),
    cell(1, 1, 1),
    cell(4, 1, 4),
    cell(3, 1, 3),
  ];

  const geom = computeSelectionGeometry(row);
  assert.equal(geom.bounds.minX, 1);
  assert.equal(geom.bounds.maxX, 6);
  assert.equal(geom.bounds.width, 6);
  assert.equal(geom.bounds.height, 1);
  assert.equal(geom.bounds.cx, 3.5);
  assert.equal(geom.bounds.cy, 1);

  assert.deepEqual(headsOf(computeGeometricOrder(row, "x_asc")), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(headsOf(computeGeometricOrder(row, "x_desc")), [6, 5, 4, 3, 2, 1]);

  const centerOutX = computeGeometricOrder(row, "center_out_x");
  assert.deepEqual(headsOf(centerOutX), [3, 4, 2, 5, 1, 6]);
  assert.deepEqual(
    centerOutX.map((s) => s.waveRank),
    [1, 1, 2, 2, 3, 3]
  );

  const centerInX = computeGeometricOrder(row, "center_in_x");
  assert.deepEqual(headsOf(centerInX), [1, 6, 2, 5, 3, 4]);
  assert.deepEqual(headsOf(computeGeometricOrder(row, "odd_even")), [1, 3, 5, 2, 4, 6]);
});

test("Case 2: Vertical column (x=2, y=1..5)", () => {
  const col = [
    cell(2, 5, 50),
    cell(2, 2, 20),
    cell(2, 4, 40),
    cell(2, 1, 10),
    cell(2, 3, 30),
  ];

  const geom = computeSelectionGeometry(col);
  assert.equal(geom.bounds.width, 1);
  assert.equal(geom.bounds.height, 5);
  assert.equal(geom.bounds.cx, 2);
  assert.equal(geom.bounds.cy, 3);

  assert.deepEqual(headsOf(computeGeometricOrder(col, "y_asc")), [10, 20, 30, 40, 50]);
  assert.deepEqual(headsOf(computeGeometricOrder(col, "y_desc")), [50, 40, 30, 20, 10]);

  const centerOutY = computeGeometricOrder(col, "center_out_y");
  assert.deepEqual(headsOf(centerOutY), [30, 20, 40, 10, 50]);
  assert.deepEqual(
    centerOutY.map((s) => s.waveRank),
    [1, 2, 2, 3, 3]
  );

  assert.deepEqual(headsOf(computeGeometricOrder(col, "center_in_y")), [10, 50, 20, 40, 30]);
  assert.deepEqual(headsOf(computeGeometricOrder(col, "odd_even")), [10, 30, 50, 20, 40]);
});

test("Case 3: L-shaped / U-portal contour geometry & Snake ZigZag", () => {
  // U-portal: left truss x=2 (y=2..4), top bar y=1 (x=3..5), right truss x=6 (y=2..4)
  const portal = [
    cell(2, 4, 1),
    cell(2, 3, 2),
    cell(2, 2, 3),
    cell(3, 1, 4),
    cell(4, 1, 5),
    cell(5, 1, 6),
    cell(6, 2, 7),
    cell(6, 3, 8),
    cell(6, 4, 9),
  ];

  const geom = computeSelectionGeometry(portal);
  assert.equal(geom.bounds.minX, 2);
  assert.equal(geom.bounds.maxX, 6);
  assert.equal(geom.bounds.minY, 1);
  assert.equal(geom.bounds.maxY, 4);
  assert.equal(geom.bounds.cx, 4);
  assert.equal(geom.bounds.cy, 2.5);

  // Closest radial to (4, 2.5): (4,1) dist=1.5; then (3,1) & (5,1) dist=sqrt(1+2.25)=1.803;
  // then (2,2),(2,3),(6,2),(6,3) dist=sqrt(4+0.25)=2.062;
  // farthest outer corners: (2,4),(6,4) dist=sqrt(4+2.25)=2.5.
  const radialOut = computeGeometricOrder(portal, "center_out");
  assert.equal(radialOut[0].cell.headNo, 5);
  assert.deepEqual(headsOf(radialOut.slice(-2)), [1, 9]);

  // Snake X by rows: y=1 (L->R: 4,5,6), y=2 (R->L: 7,3), y=3 (L->R: 2,8), y=4 (R->L: 9,1)
  assert.deepEqual(headsOf(computeGeometricOrder(portal, "snake_x")), [4, 5, 6, 7, 3, 2, 8, 9, 1]);

  // Snake Y by cols: x=2 (T->B: 3,2,1), x=3 (4), x=4 (5), x=5 (6), x=6 (T->B: 7,8,9 — colIdx=4 even!)
  assert.deepEqual(headsOf(computeGeometricOrder(portal, "snake_y")), [3, 2, 1, 4, 5, 6, 7, 8, 9]);
});

test("Case 4: Selection with empty gaps preserves real (x, y) distances", () => {
  // Left portal truss at x=1,2; 7 empty columns gap (x=3..9); right portal truss at x=10,11
  const gapped = [cell(1, 1, 101), cell(2, 1, 102), cell(10, 1, 201), cell(11, 1, 202)];
  const geom = computeSelectionGeometry(gapped);
  assert.equal(geom.bounds.width, 11);
  assert.equal(geom.bounds.cx, 6);

  // Asymmetric gap: x=1, 2 and x=10 => cx = 5.5
  // distX: x=1 -> 4.5, x=2 -> 3.5, x=10 -> 4.5 (x=2 is strictly closest to true center!)
  const asym = [cell(1, 1, 101), cell(2, 1, 102), cell(10, 1, 201)];
  assert.deepEqual(headsOf(computeGeometricOrder(asym, "center_out_x")), [102, 101, 201]);

  // Symmetric gapped trusses: inner edges (102, 201) distX=4, outer edges (101, 202) distX=5
  assert.deepEqual(headsOf(computeGeometricOrder(gapped, "center_out_x")), [102, 201, 101, 202]);
  assert.deepEqual(headsOf(computeGeometricOrder(gapped, "center_in_x")), [101, 202, 102, 201]);
});

function buildLeftPortal(): GridCell[] {
  return [
    // Left leg (x=2, y=3..10): 1..8
    cell(2, 3, 1),
    cell(2, 4, 2),
    cell(2, 5, 3),
    cell(2, 6, 4),
    cell(2, 7, 5),
    cell(2, 8, 6),
    cell(2, 9, 7),
    cell(2, 10, 8),
    // Top bar (y=2, x=3..10): 32..39
    cell(3, 2, 32),
    cell(4, 2, 33),
    cell(5, 2, 34),
    cell(6, 2, 35),
    cell(7, 2, 36),
    cell(8, 2, 37),
    cell(9, 2, 38),
    cell(10, 2, 39),
    // Right leg (x=11, y=3..10): 16, 9..15
    cell(11, 3, 16),
    cell(11, 4, 9),
    cell(11, 5, 10),
    cell(11, 6, 11),
    cell(11, 7, 12),
    cell(11, 8, 13),
    cell(11, 9, 14),
    cell(11, 10, 15),
  ];
}

test("Case 5: Single portal top-center wave & zero cross-gap arrows (User Pic 2)", () => {
  const portal = buildLeftPortal();
  const geom = computeSelectionGeometry(portal);
  assert.equal(geom.bounds.cx, 6.5);
  assert.equal(geom.bounds.minY, 2);

  const steps = computeGeometricOrder(portal, "center_out_portal");
  // Wave 1: top center 35, 36; Wave 2: 34, 37; Wave 3: 33, 38; Wave 4: 32, 39;
  // Wave 5: top of legs 1, 16 ... Wave 12: bottom of legs 8, 15
  assert.deepEqual(headsOf(steps.slice(0, 8)), [35, 36, 34, 37, 33, 38, 32, 39]);
  assert.deepEqual(headsOf(steps.slice(8, 12)), [1, 16, 2, 9]);
  assert.deepEqual(headsOf(steps.slice(-2)), [8, 15]);
  assert.equal(steps[0].waveRank, 1);
  assert.equal(steps[1].waveRank, 1);
  assert.equal(steps[steps.length - 1].waveRank, 12);

  const arrows = computeVisualFlowArrows(steps, "center_out_portal", geom.bounds);
  assert.ok(arrows.length > 0);
  // Zero spiderweb: every arrow is strictly local (<= 1.5 cells) and stays inside its own wing!
  for (const a of arrows) {
    assert.ok(Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y) <= 1.5);
    if (a.wing === "left") {
      assert.ok(a.from.x <= geom.bounds.cx && a.to.x <= geom.bounds.cx);
    } else {
      assert.ok(a.from.x > geom.bounds.cx && a.to.x > geom.bounds.cx);
    }
  }
  // Top bar flows 35->34 (left) and 36->37 (right)
  assert.ok(arrows.some((a) => a.from.headNo === 35 && a.to.headNo === 34));
  assert.ok(arrows.some((a) => a.from.headNo === 36 && a.to.headNo === 37));
  // Vertical legs flow top->bottom
  assert.ok(arrows.some((a) => a.from.headNo === 1 && a.to.headNo === 2));
  assert.ok(arrows.some((a) => a.from.headNo === 16 && a.to.headNo === 9));

  // Single portal under 2D center_out MUST also start from top center (35,36) & legs top->bottom!
  const steps2D = computeGeometricOrder(portal, "center_out");
  assert.deepEqual(headsOf(steps2D.slice(0, 2)), [35, 36]);
  assert.deepEqual(headsOf(steps2D.slice(-2)), [8, 15]);
  const pos2D = new Map(steps2D.map((s, idx) => [s.cell.headNo, idx]));
  for (const leg of [
    [1, 2, 3, 4, 5, 6, 7, 8],
    [16, 9, 10, 11, 12, 13, 14, 15],
  ]) {
    for (let i = 0; i < leg.length - 1; i++) {
      assert.ok(pos2D.get(leg[i])! < pos2D.get(leg[i + 1])!, `2D single portal leg order failed at ${leg[i]}->${leg[i + 1]}`);
    }
  }
  const arrows2D = computeVisualFlowArrows(steps2D, "center_out", geom.bounds);
  assert.ok(!arrows2D.some((a) => a.to.y < a.from.y), "2D single portal must have ZERO upward arrows");

  // Single portal edges_in converges to top center (35,36) from bottom outer (8,15)
  const edgesIn2D = computeGeometricOrder(portal, "edges_in");
  assert.deepEqual(headsOf(edgesIn2D.slice(0, 2)), [8, 15]);
  assert.deepEqual(headsOf(edgesIn2D.slice(-2)), [35, 36]);
});

test("Case 6: Full stage 2 portals + floor bar (User Pic 3)", () => {
  const rightPortal = [
    // Left inner leg (x=26, y=3..10): 17..22, 64, 23
    cell(26, 3, 17),
    cell(26, 4, 18),
    cell(26, 5, 19),
    cell(26, 6, 20),
    cell(26, 7, 21),
    cell(26, 8, 22),
    cell(26, 9, 64),
    cell(26, 10, 23),
    // Top bar (y=2, x=27..34): 40..47
    cell(27, 2, 40),
    cell(28, 2, 41),
    cell(29, 2, 42),
    cell(30, 2, 43),
    cell(31, 2, 44),
    cell(32, 2, 45),
    cell(33, 2, 46),
    cell(34, 2, 47),
    // Right outer leg (x=35, y=3..10): 27, 24..26, 28..31
    cell(35, 3, 27),
    cell(35, 4, 24),
    cell(35, 5, 25),
    cell(35, 6, 26),
    cell(35, 7, 28),
    cell(35, 8, 29),
    cell(35, 9, 30),
    cell(35, 10, 31),
  ];
  const floorSharpy = Array.from({ length: 12 }, (_, idx) => cell(13 + idx, 10, 87 + idx));
  const stage = [...buildLeftPortal(), ...floorSharpy, ...rightPortal];

  const geom = computeSelectionGeometry(stage);
  assert.equal(geom.bounds.cx, 18.5);
  assert.equal(geom.bounds.minY, 2);

  const steps = computeGeometricOrder(stage, "center_out_portal");
  // Closest to top-center (18.5, 2) are 39 (x=10) & 40 (x=27) -> wave 1!
  assert.deepEqual(headsOf(steps.slice(0, 2)), [39, 40]);

  const arrows = computeVisualFlowArrows(steps, "center_out_portal", geom.bounds);
  for (const a of arrows) {
    assert.ok(Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y) <= 1.5);
  }
  // Left top flows 39->38->...->32, right top flows 40->41->...->47
  assert.ok(arrows.some((a) => a.from.headNo === 39 && a.to.headNo === 38));
  assert.ok(arrows.some((a) => a.from.headNo === 40 && a.to.headNo === 41));
  // Floor bar flows center->out: 92->91 and 93->94
  assert.ok(arrows.some((a) => a.from.headNo === 92 && a.to.headNo === 91));
  assert.ok(arrows.some((a) => a.from.headNo === 93 && a.to.headNo === 94));
  // Inner vertical legs flow T->B: 16->9 and 17->18
  assert.ok(arrows.some((a) => a.from.headNo === 16 && a.to.headNo === 9));
  assert.ok(arrows.some((a) => a.from.headNo === 17 && a.to.headNo === 18));

  // Strict regression check for 2D ("center_out") across full stage:
  const steps2D = computeGeometricOrder(stage, "center_out");
  assert.deepEqual(headsOf(steps2D.slice(0, 2)), [39, 40]);
  assert.deepEqual(headsOf(steps2D.slice(-2)), [8, 31]);
  const pos2D = new Map(steps2D.map((s, idx) => [s.cell.headNo, idx]));
  const allLegs = [
    [1, 2, 3, 4, 5, 6, 7, 8],
    [16, 9, 10, 11, 12, 13, 14, 15],
    [17, 18, 19, 20, 21, 22, 64, 23],
    [27, 24, 25, 26, 28, 29, 30, 31],
  ];
  for (const leg of allLegs) {
    for (let i = 0; i < leg.length - 1; i++) {
      assert.ok(
        pos2D.get(leg[i])! < pos2D.get(leg[i + 1])!,
        `2D full stage leg order failed at ${leg[i]}->${leg[i + 1]}`
      );
    }
  }
  const arrows2D = computeVisualFlowArrows(steps2D, "center_out", geom.bounds);
  assert.ok(!arrows2D.some((a) => a.to.y < a.from.y), "2D full stage must have ZERO upward arrows on legs");
  assert.ok(arrows2D.some((a) => a.from.headNo === 92 && a.to.headNo === 91));
  assert.ok(arrows2D.some((a) => a.from.headNo === 93 && a.to.headNo === 94));
  assert.ok(arrows2D.some((a) => a.from.headNo === 1 && a.to.headNo === 2));
  assert.ok(arrows2D.some((a) => a.from.headNo === 16 && a.to.headNo === 9));
  assert.ok(arrows2D.some((a) => a.from.headNo === 17 && a.to.headNo === 18));
  assert.ok(arrows2D.some((a) => a.from.headNo === 27 && a.to.headNo === 24));

  // Full stage edges_in starts at bottom outer corners [8, 31] and ends at top inner [39, 40]
  const edgesIn2D = computeGeometricOrder(stage, "edges_in");
  assert.deepEqual(headsOf(edgesIn2D.slice(0, 2)), [8, 31]);
  assert.deepEqual(headsOf(edgesIn2D.slice(-2)), [39, 40]);
  const posIn2D = new Map(edgesIn2D.map((s, idx) => [s.cell.headNo, idx]));
  // Zero interleaving of outer legs inside floor bar: 8 < 7 < ... < 1 < 87 < ... < 92
  for (const h of [7, 6, 5, 4, 3, 2, 1]) {
    assert.ok(posIn2D.get(h)! < posIn2D.get(87)!, `Head ${h} must finish before floor bar (87)`);
  }
  assert.ok(posIn2D.get(8)! < posIn2D.get(7)!);
  assert.ok(posIn2D.get(87)! < posIn2D.get(88)!);
  assert.ok(posIn2D.get(88)! < posIn2D.get(92)!);

  // Full stage X-axis (center_out_x) must ALSO run vertical legs strictly top->bottom (no y=6 split!)
  const stepsX = computeGeometricOrder(stage, "center_out_x");
  const posX = new Map(stepsX.map((s, idx) => [s.cell.headNo, idx]));
  for (const leg of allLegs) {
    for (let i = 0; i < leg.length - 1; i++) {
      assert.ok(
        posX.get(leg[i])! < posX.get(leg[i + 1])!,
        `center_out_x leg split failed at ${leg[i]}->${leg[i + 1]}`
      );
    }
  }
});

test("Case 7: Groups mode runs geometry independently inside each group", () => {
  const portalA = buildLeftPortal();
  const portalB = buildLeftPortal().map((c) => cell(c.x + 24, c.y, c.headNo + 100));
  const combined = [...portalA, ...portalB];

  const groups = [
    { id: 10, name: "Portal A", headNos: portalA.map((c) => c.headNo), dmxKeys: [] },
    { id: 20, name: "Portal B", headNos: portalB.map((c) => c.headNo), dmxKeys: [] },
  ];

  const res = computeGroupedGeometricOrders(combined, "center_out_portal", groups);
  assert.equal(res.buckets.length, 2);
  // Each group uses its OWN top center (35,36 in Portal A; 135,136 in Portal B)
  assert.deepEqual(headsOf(res.buckets[0].steps.slice(0, 2)), [35, 36]);
  assert.deepEqual(headsOf(res.buckets[1].steps.slice(0, 2)), [135, 136]);
  assert.equal(res.buckets[0].steps[0].waveRank, 1);
  assert.equal(res.buckets[1].steps[0].waveRank, 1);
});

test("Case 8: Circle & clock_cw / clock_ccw chase starting at 12 o'clock", () => {
  // 8-point ring centered at (4, 4)
  const circle = [
    cell(4, 1, 1), // 12:00
    cell(6, 2, 2), // 1:30
    cell(7, 4, 3), // 3:00
    cell(6, 6, 4), // 4:30
    cell(4, 7, 5), // 6:00
    cell(2, 6, 6), // 7:30
    cell(1, 4, 7), // 9:00
    cell(2, 2, 8), // 10:30
  ];

  const cw = computeGeometricOrder(circle, "clock_cw");
  assert.deepEqual(headsOf(cw), [1, 2, 3, 4, 5, 6, 7, 8]);

  const ccw = computeGeometricOrder(circle, "clock_ccw");
  assert.deepEqual(headsOf(ccw), [1, 8, 7, 6, 5, 4, 3, 2]);

  const cwArrows = computeVisualFlowArrows(cw, "clock_cw", computeSelectionGeometry(circle).bounds);
  assert.equal(cwArrows.length, 8, "clock_cw should form a closed 8-arrow ring");
});

test("Case 9: 4x4 Square matrix -> spiral_in, spiral_out, box_out, box_in, checkerboard", () => {
  const mat: GridCell[] = [];
  let h = 1;
  for (let y = 1; y <= 4; y++) {
    for (let x = 1; x <= 4; x++) {
      mat.push(cell(x, y, h++));
    }
  }
  // Heads:
  // row 1:  1  2  3  4
  // row 2:  5  6  7  8
  // row 3:  9 10 11 12
  // row 4: 13 14 15 16

  const spiralIn = computeGeometricOrder(mat, "spiral_in");
  assert.deepEqual(headsOf(spiralIn), [1, 2, 3, 4, 8, 12, 16, 15, 14, 13, 9, 5, 6, 7, 11, 10]);

  const spiralOut = computeGeometricOrder(mat, "spiral_out");
  assert.deepEqual(headsOf(spiralOut), [10, 11, 7, 6, 5, 9, 13, 14, 15, 16, 12, 8, 4, 3, 2, 1]);

  const boxOut = computeGeometricOrder(mat, "box_out");
  // Inner 4 cells (6, 7, 11, 10) share waveRank 1; outer 12 cells share waveRank 2
  assert.deepEqual(
    boxOut.slice(0, 4).map((s) => s.waveRank),
    [1, 1, 1, 1]
  );
  assert.deepEqual(
    new Set(headsOf(boxOut.slice(0, 4))),
    new Set([6, 7, 10, 11])
  );
  assert.deepEqual(
    boxOut.slice(4).map((s) => s.waveRank),
    Array(12).fill(2)
  );

  const boxIn = computeGeometricOrder(mat, "box_in");
  assert.deepEqual(new Set(headsOf(boxIn.slice(-4))), new Set([6, 7, 10, 11]));

  const checker = computeGeometricOrder(mat, "checkerboard");
  assert.deepEqual(headsOf(checker.slice(0, 8)), [1, 3, 6, 8, 9, 11, 14, 16]);
  assert.deepEqual(checker.slice(0, 8).map((s) => s.waveRank), Array(8).fill(1));
  assert.deepEqual(checker.slice(8).map((s) => s.waveRank), Array(8).fill(2));
  assert.equal(computeVisualFlowArrows(checker, "checkerboard", computeSelectionGeometry(mat).bounds).length, 0);
});

test("Case 10: Triangle layout -> v_wave_down vs v_wave_up symmetric waves", () => {
  // Triangle pointing up:
  // row 1: (3,1)=1
  // row 2: (2,2)=2, (4,2)=3
  // row 3: (1,3)=4, (3,3)=5, (5,3)=6
  const tri = [
    cell(3, 1, 1),
    cell(2, 2, 2),
    cell(4, 2, 3),
    cell(1, 3, 4),
    cell(3, 3, 5),
    cell(5, 3, 6),
  ];

  const down = computeGeometricOrder(tri, "v_wave_down");
  assert.equal(down[0].cell.headNo, 1);
  assert.equal(down[0].waveRank, 1);
  // Symmetric left/right wing members (2,3) share waveRank 2
  assert.deepEqual(headsOf(down.slice(1, 3)), [2, 3]);
  assert.equal(down[1].waveRank, down[2].waveRank);
  // Wide base corners (4,6) have higher vWaveDown than center bottom (5)
  assert.equal(down[3].cell.headNo, 5);
  assert.deepEqual(headsOf(down.slice(4, 6)), [4, 6]);
  assert.equal(down[4].waveRank, down[5].waveRank);

  const up = computeGeometricOrder(tri, "v_wave_up");
  assert.equal(up[0].cell.headNo, 5);
  assert.equal(up[up.length - 1].cell.headNo, 1);
});

test("Case 11: Diamond & 4 Diagonal wavefront sweeps", () => {
  const mat3: GridCell[] = [
    cell(1, 1, 1), cell(2, 1, 2), cell(3, 1, 3),
    cell(1, 2, 4), cell(2, 2, 5), cell(3, 2, 6),
    cell(1, 3, 7), cell(2, 3, 8), cell(3, 3, 9),
  ];

  const diamOut = computeGeometricOrder(mat3, "diamond_out");
  // d=0: [5]; d=1: [2, 6, 8, 4]; d=2: [1, 3, 9, 7]
  assert.equal(diamOut[0].cell.headNo, 5);
  assert.equal(diamOut[0].waveRank, 1);
  assert.deepEqual(new Set(headsOf(diamOut.slice(1, 5))), new Set([2, 4, 6, 8]));
  assert.deepEqual(diamOut.slice(1, 5).map((s) => s.waveRank), [2, 2, 2, 2]);
  assert.deepEqual(new Set(headsOf(diamOut.slice(5, 9))), new Set([1, 3, 7, 9]));

  const diamIn = computeGeometricOrder(mat3, "diamond_in");
  assert.deepEqual(new Set(headsOf(diamIn.slice(0, 4))), new Set([1, 3, 7, 9]));
  assert.equal(diamIn[8].cell.headNo, 5);

  const tlBr = computeGeometricOrder(mat3, "diag_tl_br");
  assert.deepEqual(headsOf(tlBr), [1, 2, 4, 3, 5, 7, 6, 8, 9]);
  assert.deepEqual(tlBr.map((s) => s.waveRank), [1, 2, 2, 3, 3, 3, 4, 4, 5]);

  const trBl = computeGeometricOrder(mat3, "diag_tr_bl");
  assert.equal(trBl[0].cell.headNo, 3);
  assert.equal(trBl[8].cell.headNo, 7);

  const blTr = computeGeometricOrder(mat3, "diag_bl_tr");
  assert.equal(blTr[0].cell.headNo, 7);
  assert.equal(blTr[8].cell.headNo, 3);

  const brTl = computeGeometricOrder(mat3, "diag_br_tl");
  assert.equal(brTl[0].cell.headNo, 9);
  assert.equal(brTl[8].cell.headNo, 1);
});

test("Case 12: Cross-X waves & deterministic seeded random_geo", () => {
  const mat3: GridCell[] = [
    cell(1, 1, 1), cell(2, 1, 2), cell(3, 1, 3),
    cell(1, 2, 4), cell(2, 2, 5), cell(3, 2, 6),
    cell(1, 3, 7), cell(2, 3, 8), cell(3, 3, 9),
  ];

  const cross = computeGeometricOrder(mat3, "cross_x");
  // All 5 X-diagonal cells (5 center + corners 1, 3, 7, 9) lead wave 1
  assert.deepEqual(new Set(headsOf(cross.slice(0, 5))), new Set([1, 3, 5, 7, 9]));
  assert.equal(cross[0].cell.headNo, 5);
  assert.deepEqual(cross.slice(0, 5).map((s) => s.waveRank), [1, 1, 1, 1, 1]);
  assert.deepEqual(new Set(headsOf(cross.slice(5))), new Set([2, 4, 6, 8]));

  const r1a = headsOf(computeGeometricOrder(mat3, "random_geo", undefined, 42));
  const r1b = headsOf(computeGeometricOrder(mat3, "random_geo", undefined, 42));
  const r2 = headsOf(computeGeometricOrder(mat3, "random_geo", undefined, 99));
  assert.deepEqual(r1a, r1b, "Same seed must be deterministic");
  assert.notDeepEqual(r1a, r2, "Different seeds must produce different permutations");
  assert.equal(new Set(r1a).size, 9);
});

test("Case 13: radial_out & radial_in center (cx, cy) circular ripple", () => {
  const mat3: GridCell[] = [
    cell(1, 1, 1), cell(2, 1, 2), cell(3, 1, 3),
    cell(1, 2, 4), cell(2, 2, 5), cell(3, 2, 6),
    cell(1, 3, 7), cell(2, 3, 8), cell(3, 3, 9),
  ];

  const rOut = computeGeometricOrder(mat3, "radial_out");
  assert.equal(rOut[0].cell.headNo, 5);
  assert.equal(rOut[0].waveRank, 1);
  assert.deepEqual(new Set(headsOf(rOut.slice(1, 5))), new Set([2, 4, 6, 8]));
  assert.deepEqual(rOut.slice(1, 5).map((s) => s.waveRank), [2, 2, 2, 2]);
  assert.deepEqual(new Set(headsOf(rOut.slice(5, 9))), new Set([1, 3, 7, 9]));
  assert.deepEqual(rOut.slice(5, 9).map((s) => s.waveRank), [3, 3, 3, 3]);

  const rIn = computeGeometricOrder(mat3, "radial_in");
  assert.deepEqual(new Set(headsOf(rIn.slice(0, 4))), new Set([1, 3, 7, 9]));
  assert.equal(rIn[8].cell.headNo, 5);

  assert.equal(flipOrderMode("center_out"), "edges_in");
  assert.equal(flipOrderMode("edges_in"), "center_out");
  assert.equal(flipOrderMode("center_out_x"), "center_in_x");
  assert.equal(flipOrderMode("radial_out"), "radial_in");
  assert.equal(flipOrderMode("x_asc"), "x_desc");
  assert.equal(flipOrderMode("clock_cw"), "clock_ccw");
  assert.equal(flipOrderMode("selection"), "selection");
});

function fullGrid(w: number, h: number): GridCell[] {
  const out: GridCell[] = [];
  let hn = 1;
  for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) out.push(cell(x, y, hn++));
  return out;
}

test("Case 14: radial_out keeps tie-break order inside every wave (no float noise between equal radii)", () => {
  // Math.hypot(1,12) !== Math.hypot(8,9) although both radii are sqrt(145); 7x10 used to break.
  for (const [w, h] of [[7, 10], [9, 9], [12, 8], [25, 25]]) {
    const cx = (1 + w) / 2;
    const cy = (1 + h) / 2;
    const steps = computeGeometricOrder(fullGrid(w, h), "radial_out");
    const waves = new Map<number, GridCell[]>();
    for (const s of steps) waves.set(s.waveRank, [...(waves.get(s.waveRank) ?? []), s.cell]);
    for (const cells of waves.values()) {
      for (let i = 1; i < cells.length; i++) {
        const a = cells[i - 1];
        const b = cells[i];
        const ka = [Math.abs(a.x - cx), Math.abs(a.y - cy), a.x, a.y];
        const kb = [Math.abs(b.x - cx), Math.abs(b.y - cy), b.x, b.y];
        let cmp = 0;
        for (let k = 0; k < 4 && cmp === 0; k++) cmp = ka[k] - kb[k];
        assert.ok(cmp <= 0, `${w}x${h}: (${a.x},${a.y}) must not come after (${b.x},${b.y}) in one wave`);
      }
    }
  }
});

test("Case 15: odd_even on a 2D grid alternates columns, not list positions", () => {
  // 6x4: odd columns 1,3,5 (all 4 rows each) come first, then even columns 2,4,6.
  const steps = computeGeometricOrder(fullGrid(6, 4), "odd_even");
  const firstHalf = steps.slice(0, 12).map((s) => s.cell.x);
  const secondHalf = steps.slice(12).map((s) => s.cell.x);
  assert.ok(firstHalf.every((x) => x % 2 === 1), "first 12 steps are odd columns");
  assert.ok(secondHalf.every((x) => x % 2 === 0), "last 12 steps are even columns");
  // 5x5: the old result was a checkerboard; now odd columns 1,3,5 = 15 cells.
  const sq = computeGeometricOrder(fullGrid(5, 5), "odd_even");
  assert.ok(sq.slice(0, 15).every((s) => s.cell.x % 2 === 1));
  // Vertical column keeps old behaviour.
  const col = [cell(2, 1, 10), cell(2, 2, 20), cell(2, 3, 30), cell(2, 4, 40), cell(2, 5, 50)];
  assert.deepEqual(headsOf(computeGeometricOrder(col, "odd_even")), [10, 30, 50, 20, 40]);
});

test("left to right runs row after row, and a wave takes whole columns", () => {
  const block = [1, 2, 3, 4, 5, 6].map((n) => cell(((n - 1) % 3) + 1, n > 3 ? 2 : 1, n));
  assert.deepEqual(headsOf(computeGeometricOrder(block, "rows_lr")), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(headsOf(computeGeometricOrder(block, "rows_rl")), [3, 2, 1, 6, 5, 4]);
  assert.deepEqual(headsOf(computeGeometricOrder(block, "cols_tb")), [1, 4, 2, 5, 3, 6]);
  assert.deepEqual(headsOf(computeGeometricOrder(block, "cols_bt")), [4, 1, 5, 2, 6, 3]);
  assert.deepEqual(computeGeometricOrder(block, "x_asc").map((s) => s.waveRank), [1, 1, 2, 2, 3, 3]);
  const steps = computeGeometricOrder(block, "rows_lr");
  const arrows = computeVisualFlowArrows(steps, "rows_lr", computeSelectionGeometry(block).bounds);
  assert.ok(arrows.length === 4 && arrows.every((a) => a.from.y === a.to.y && a.to.x > a.from.x));
});
